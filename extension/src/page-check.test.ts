/**
 * "Check this page" as a run (page-check.ts): the set fixed at the click, the posts it starts past the seen gate, the hard deadline,
 * the early end, the summary, and the page a run belongs to. A fake clock and fake timers; the page script's entries are a Map of
 * views. The last test guards the order of the few calls content.ts makes (content.ts itself cannot be imported in a test).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIXTURE_RESULTS, type AnalysisResult, type IntensityLevel, type SignalKey } from "@contracts";
import {
  PAGE_CHECK_CAP,
  PAGE_CHECK_DEADLINE_MS,
  PAGE_CHECK_JOIN_MS,
  PAGE_CHECK_SCREENS_BELOW,
  PAGE_CHECK_TOP,
  chooseSet,
  createPageCheck,
  isFinal,
  isNear,
  loudKeys,
  mainIdOf,
  needsStart,
  pageKeyOf,
  planRun,
  summarize,
  type MemberView,
  type PageCheckDeps,
  type PostOnPage,
} from "./page-check";

const T0 = 1_765_000_000_000;

function setup(o: Partial<PageCheckDeps> = {}) {
  let now = T0;
  const timers = new Map<number, { fn: () => void; at: number }>();
  let next = 0;
  const views = new Map<string, MemberView | undefined>();
  const started: string[] = [];
  const env = { minScore: 0.5 };
  const pc = createPageCheck({
    now: () => now,
    setTimer: (fn, ms) => (timers.set(++next, { fn, at: now + ms }), next),
    clearTimer: (h) => void timers.delete(h as number),
    read: (id) => views.get(id),
    // what content.ts start(entry, true) does: one request, the state turns "pending"
    start: (id) => {
      started.push(id);
      const v = views.get(id);
      if (v) views.set(id, { ...v, seq: v.seq + 1, status: "pending" });
    },
    minScore: () => env.minScore,
    ...o,
  });
  /** fires every timer that is due, in time order */
  const advance = (ms: number) => {
    now += ms;
    for (const [id, t] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
      if (t.at > now || !timers.has(id)) continue;
      timers.delete(id);
      t.fn();
    }
  };
  /** the clock moves, the timers do not fire (a throttled background tab) */
  const skip = (ms: number) => void (now += ms);
  const done = (id: string, result: AnalysisResult = res([])) => views.set(id, { ...(views.get(id) ?? { seq: 1 }), status: "done", result });
  return { pc, views, started, timers, advance, skip, done, env, now: () => now };
}

function res(signals: [SignalKey, number][], extra: Partial<AnalysisResult> = {}): AnalysisResult {
  return { itemId: "x", source: "mock", latencyMs: 0, signals: signals.map(([key, score]) => ({ key, score })), ...extra };
}
const level = (l: IntensityLevel) => ({ overall: { level: l, score: 0.8 } });
const post = (id: string, top: number, bottom = top + 200, more: Partial<PostOnPage["item"]> = {}): PostOnPage => ({ item: { id, ...more }, top, bottom });

test("the numbers: 15 s deadline, 12 posts at most, 2 s join window, 3 techniques, one screen below", () => {
  assert.equal(PAGE_CHECK_DEADLINE_MS, 15_000);
  assert.equal(PAGE_CHECK_CAP, 12);
  assert.equal(PAGE_CHECK_JOIN_MS, 2_000);
  assert.equal(PAGE_CHECK_TOP, 3);
  assert.equal(PAGE_CHECK_SCREENS_BELOW, 1);
});

test("isNear: on screen or starting up to one screen below it", () => {
  const v = 800;
  assert.equal(isNear({ top: 100, bottom: 400 }, v), true, "on screen");
  assert.equal(isNear({ top: -50, bottom: 20 }, v), true, "partly above");
  assert.equal(isNear({ top: -300, bottom: 0 }, v), false, "fully above");
  assert.equal(isNear({ top: -300, bottom: -1 }, v), false, "fully above");
  assert.equal(isNear({ top: 1599, bottom: 1800 }, v), true, "starts inside the screen below");
  assert.equal(isNear({ top: 1600, bottom: 1800 }, v), false, "starts after it");
  assert.equal(isNear({ top: 0, bottom: 0 }, v), false, "a 0x0 rect (not laid out)");
});

test("pageKeyOf: an X post with a picture viewer over it is the same page; every other path is its own page", () => {
  assert.equal(pageKeyOf("/someone/status/123"), "status:123");
  assert.equal(pageKeyOf("/someone/status/123/photo/1"), "status:123");
  assert.equal(pageKeyOf("/i/web/status/123"), "status:123");
  assert.notEqual(pageKeyOf("/someone/status/124"), pageKeyOf("/someone/status/123"));
  assert.equal(pageKeyOf("/home/"), "/home");
  assert.equal(pageKeyOf("/"), "/");
  assert.equal(pageKeyOf(""), "/");
  assert.notEqual(pageKeyOf("/news/a-story"), pageKeyOf("/news/b-story"));
});

test("pageKeyOf: a query that picks the post is part of the page; tracking and a carousel's picture are not", () => {
  // Facebook routes a single post by its query (scraper/platforms/facebook.ts): two posts, two pages
  assert.notEqual(pageKeyOf("/permalink.php", "?story_fbid=1&id=9"), pageKeyOf("/permalink.php", "?story_fbid=2&id=9"));
  assert.notEqual(pageKeyOf("/photo/", "?fbid=1"), pageKeyOf("/photo/", "?fbid=2"));
  assert.notEqual(pageKeyOf("/watch/", "?v=1"), pageKeyOf("/watch", ""));
  assert.equal(pageKeyOf("/permalink.php", "?story_fbid=1&id=9"), pageKeyOf("/permalink.php", "?id=9&story_fbid=1"), "order does not matter");
  // the same page while the reader stays on it
  assert.equal(pageKeyOf("/p/abc/", "?img_index=2"), pageKeyOf("/p/abc", "?img_index=1"));
  assert.equal(pageKeyOf("/news/1", "?utm_source=x&fbclid=y&gclid=z"), "/news/1");
  assert.equal(pageKeyOf("/home", ""), "/home");
  assert.equal(pageKeyOf("/home"), "/home", "no query given: as before");
  // X: the status id alone names the page
  assert.equal(pageKeyOf("/someone/status/123", "?s=20&t=abc"), "status:123");
});

test("mainIdOf: an article wins; /status/<id> picks x:<id> or nothing; else the item whose own link is this page", () => {
  const items = [{ id: "x:1" }, { id: "x:123" }, { id: "web:a", kind: "article" as const }];
  assert.equal(mainIdOf(items, "/someone/status/1"), "web:a", "an article wins over everything");
  const posts = [{ id: "x:1" }, { id: "x:123" }];
  assert.equal(mainIdOf(posts, "/someone/status/123"), "x:123");
  assert.equal(mainIdOf(posts, "/someone/status/123/photo/1"), "x:123");
  assert.equal(mainIdOf(posts, "/someone/status/999"), undefined, "not known: nothing, no fall through");
  const linked = [{ id: "r:1", url: "https://www.reddit.com/r/a/comments/1/title/" }, { id: "r:2", url: "https://www.reddit.com/r/a/comments/2/other/" }];
  assert.equal(mainIdOf(linked, "/r/a/comments/2/other"), "r:2", "trailing slash ignored");
  assert.equal(mainIdOf(linked, "/"), undefined, "the start page");
  assert.equal(mainIdOf([{ id: "x:5", url: "https://x.com/home" }], "/home/"), "x:5");
  assert.equal(mainIdOf([{ id: "x:5" }, { id: "x:6" }], "/home"), undefined, "a feed");
  assert.doesNotThrow(() => mainIdOf([{ id: "b:1", url: "not a url" }], "/a"));
  assert.equal(mainIdOf([{ id: "b:1", url: "not a url" }], "/a"), undefined);
  // a page routed by its query: the item whose link carries the same query (the scraper keeps only story_fbid and id)
  const fb = [
    { id: "facebook:1", url: "https://www.facebook.com/permalink.php?story_fbid=1&id=9" },
    { id: "facebook:2", url: "https://www.facebook.com/permalink.php?story_fbid=2&id=9" },
  ];
  assert.equal(mainIdOf(fb, "/permalink.php", "?story_fbid=2&id=9"), "facebook:2");
  assert.equal(mainIdOf(fb, "/permalink.php", "?id=9&story_fbid=1&__tn__=x"), "facebook:1", "more on the page is fine");
  assert.equal(mainIdOf(fb, "/permalink.php", "?story_fbid=3&id=9"), undefined);
  assert.equal(mainIdOf([{ id: "ig:1", url: "https://www.instagram.com/p/abc/" }], "/p/abc/", "?img_index=2"), "ig:1");
});

test("chooseSet: main first (also above the screen), then near posts in reading order, capped; never a draft or a selection", () => {
  const v = 800;
  const cands = [
    { id: "below", top: 1200, bottom: 1400 },
    { id: "main", top: -900, bottom: -100 },
    { id: "far", top: 1700, bottom: 1900 },
    { id: "above", top: -500, bottom: -10 },
    { id: "on", top: 50, bottom: 300 },
    { id: "draft", top: 10, bottom: 40, kind: "draft" as const },
    { id: "sel", top: 20, bottom: 30, kind: "selection" as const },
  ];
  assert.deepEqual(chooseSet(cands, { viewport: v, mainId: "main" }), ["main", "on", "below"]);
  assert.deepEqual(chooseSet(cands, { viewport: v }), ["on", "below"], "no main: only near ones");
  assert.deepEqual(chooseSet(cands, { viewport: v, mainId: "draft" }), ["on", "below"], "a draft is never the main item");
  const many = Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, top: 1500 - i * 70, bottom: 1560 - i * 70 }));
  const twelve = chooseSet([...many, { id: "m", top: 3000, bottom: 3100 }], { viewport: v, mainId: "m" });
  assert.equal(twelve.length, 12);
  assert.equal(twelve[0], "m");
  assert.deepEqual(twelve.slice(1), ["p19", "p18", "p17", "p16", "p15", "p14", "p13", "p12", "p11", "p10", "p9"], "nearest first");
  assert.deepEqual(chooseSet(cands, { viewport: v, mainId: "main", cap: 2 }), ["main", "on"]);
});

test("planRun: an X post page; the page key; a draft never counts; only a click that started the reading waits for items", () => {
  const page = { pathname: "/someone/status/123", viewport: 800 };
  const posts = [post("x:200", 900), post("x:123", -600, -50), post("x:201", 300), post("d", 20, 60, { kind: "draft" }), post("x:9", 2000)];
  assert.deepEqual(planRun(posts, { ...page, startedNow: false }), { ids: ["x:123", "x:201", "x:200"], mainId: "x:123", open: false, key: "status:123" });
  assert.equal(planRun(posts, { ...page, startedNow: true }).open, true);
  // nothing on or near the screen on a page whose reading already ran: an empty, closed run (it ends at once: "nothing found")
  assert.deepEqual(planRun([post("x:9", 2000)], { pathname: "/home", viewport: 800, startedNow: false }), { ids: [], open: false, key: "/home" });
  // a draft whose link is this page is not the main item
  const own = planRun([post("d", 0, 50, { kind: "draft", url: "https://a.example/news/1" }), post("w:1", 100, 300, { url: "https://a.example/news/1" })], { pathname: "/news/1", viewport: 800, startedNow: false });
  assert.deepEqual([own.ids, own.mainId], [["w:1"], "w:1"]);
  // an article page
  const art = planRun([post("web:c1", 400), post("web:a", -2000, 3000, { kind: "article" })], { pathname: "/news/1", viewport: 800, startedNow: false });
  assert.deepEqual([art.ids, art.mainId], [["web:a", "web:c1"], "web:a"]);
  // a page routed by its query: the key and the main item follow the query
  const fb = planRun([post("facebook:1", 2500, 2600, { url: "https://www.facebook.com/permalink.php?story_fbid=1&id=9" }), post("facebook:2", 100, 300, { url: "https://www.facebook.com/permalink.php?story_fbid=2&id=9" })],
    { pathname: "/permalink.php", search: "?story_fbid=1&id=9", viewport: 800, startedNow: false });
  assert.deepEqual(fb, { ids: ["facebook:1", "facebook:2"], mainId: "facebook:1", open: false, key: "/permalink.php?id=9&story_fbid=1" });
});

test("needsStart / isFinal", () => {
  const rows: [MemberView | undefined, boolean, boolean][] = [
    [{ seq: 0 }, true, false],
    [{ seq: 0, status: "pending" }, true, false],
    [{ seq: 1, status: "pending" }, false, false],
    [{ seq: 1, status: "done", result: res([]) }, false, true],
    [{ seq: 1, status: "error" }, false, true],
    [undefined, false, true],
  ];
  for (const [v, start, final] of rows) {
    assert.equal(needsStart(v), start, JSON.stringify(v));
    assert.equal(isFinal(v), final, JSON.stringify(v));
  }
});

test("loudKeys: the reader's threshold, never the topic or the picture estimate, strongest first, ties in contract order", () => {
  assert.deepEqual(loudKeys(res([["fear_framing", 0.49]]), 0.5), []);
  assert.deepEqual(loudKeys(res([["fear_framing", 0.49]]), 0.45), ["fear_framing"]);
  assert.deepEqual(loudKeys(res([["political_content", 0.99], ["synthetic_media", 0.99], ["urgency_language", 0.6]]), 0.5), ["urgency_language"]);
  assert.deepEqual(loudKeys(res([["urgency_language", 0.7], ["fear_framing", 0.7], ["us_vs_them", 0.9]]), 0.5), ["us_vs_them", "fear_framing", "urgency_language"]);
  assert.deepEqual(loudKeys(FIXTURE_RESULTS[0]!, 0.5), ["fear_framing", "us_vs_them", "factual_claim", "urgency_language", "conspiracy_framing"]);
});

test("summarize: checked, with signals, still running, failed or gone, the top list, the main item", () => {
  const members: { id: string; view: MemberView | undefined }[] = [
    { id: "a", view: { seq: 1, status: "done", result: res([["fear_framing", 0.8]]) } },
    { id: "b", view: { seq: 1, status: "done", result: res([["fear_framing", 0.7], ["urgency_language", 0.9], ["urgency_language", 0.6]]) } },
    { id: "c", view: { seq: 1, status: "done", result: res([["us_vs_them", 0.4], ["political_content", 0.9]]) } },
    { id: "d", view: { seq: 1, status: "done", result: res([["urgency_language", 0.55]]) } },
    { id: "e", view: { seq: 1, status: "pending" } },
    { id: "f", view: { seq: 1, status: "error" } },
    { id: "g", view: undefined },
  ];
  const s = summarize(members, { minScore: 0.5 });
  assert.deepEqual(s, {
    checked: 4,
    withSignals: 3,
    unfinished: 1,
    failed: 2,
    // fear in a and b, urgency in b and d (twice in b, counted once per post): a tie, contract order; no us_vs_them (0.4), never the topic
    top: [{ key: "fear_framing", n: 2 }, { key: "urgency_language", n: 2 }],
  });
  assert.equal(s.checked + s.unfinished + (s.failed ?? 0), members.length);
  // a tie: contract order (fear_framing before urgency_language), three at most
  const tie = summarize([
    { id: "1", view: { seq: 1, status: "done", result: res([["urgency_language", 0.9], ["fear_framing", 0.6], ["us_vs_them", 0.6], ["sensationalism", 0.6]]) } },
  ], { minScore: 0.5 });
  assert.deepEqual(tie.top, [{ key: "fear_framing", n: 1 }, { key: "us_vs_them", n: 1 }, { key: "urgency_language", n: 1 }]);
  assert.equal("failed" in tie, false, "nothing failed: no key");
  // more posts beat contract order
  const more = summarize([
    { id: "1", view: { seq: 1, status: "done", result: res([["fear_framing", 0.9], ["urgency_language", 0.6]]) } },
    { id: "2", view: { seq: 1, status: "done", result: res([["urgency_language", 0.6]]) } },
  ], { minScore: 0.5 });
  assert.deepEqual(more.top, [{ key: "urgency_language", n: 2 }, { key: "fear_framing", n: 1 }]);
  assert.equal("main" in tie, false, "no main id: no key");

  const one = (view: MemberView | undefined) => summarize([{ id: "m", view }], { mainId: "m", minScore: 0.5 }).main;
  assert.deepEqual(one({ seq: 1, status: "done", result: res([["fear_framing", 0.9], ["us_vs_them", 0.8], ["factual_claim", 0.7], ["urgency_language", 0.6]], { ...level("high"), claims: [{ text: "a" }, { text: "b" }] as AnalysisResult["claims"] }) }),
    { kind: "post", finished: true, level: "high", techniques: ["fear_framing", "us_vs_them", "factual_claim"], claims: 2 });
  assert.deepEqual(one({ seq: 1, status: "done", result: res([], { coverage: "insufficient" }) }), { kind: "post", finished: true, level: "none", techniques: [], claims: 0, insufficient: true });
  assert.deepEqual(one({ seq: 1, status: "pending" }), { kind: "post", finished: false });
  assert.deepEqual(one({ seq: 1, status: "error" }), { kind: "post", finished: false, failed: true });
  assert.deepEqual(one(undefined), { kind: "post", finished: false, failed: true });
  assert.equal(one({ seq: 1, status: "done", kind: "article", result: res([]) })!.kind, "article");
});

test("begin starts the gated posts of the set and only those; done, in-flight and failed members are left alone", () => {
  const { pc, views, started } = setup();
  views.set("a", { seq: 1, status: "done", result: res([]) });
  views.set("b", { seq: 0 });
  views.set("c", { seq: 1, status: "pending" });
  views.set("d", { seq: 0, status: "pending" }); // a scam cover shown early, still waiting for the reader
  views.set("e", { seq: 1, status: "error" });
  views.set("z", { seq: 0 }); // known, not in the set
  assert.equal(pc.begin({ ids: ["a", "b", "c", "d", "e", "b"], key: "/home" }), true);
  assert.deepEqual(started, ["b", "d"]);
  pc.poke();
  pc.status("/home");
  assert.deepEqual(started, ["b", "d"], "z is never started");
});

test("a second click during a run of the same page starts nothing; a click on another page replaces the old run", () => {
  const { pc, views, started, timers, advance } = setup();
  for (const id of ["a", "b", "c"]) views.set(id, { seq: 0 });
  views.set("z", { seq: 0 });
  pc.begin({ ids: ["a", "b", "c"], key: "status:1" });
  const first = pc.status("status:1")!;
  advance(4_000);
  assert.equal(pc.begin({ ids: ["z"], key: "status:1" }), false);
  assert.deepEqual(started, ["a", "b", "c"]);
  assert.equal(pc.status("status:1")!.total, 3);
  assert.equal(pc.status("status:1")!.startedAt, first.startedAt);
  assert.equal(timers.size, 1, "exactly one deadline timer");

  // the reader moved on to another post (X keeps the content script) and clicks there
  assert.equal(pc.status("status:2"), undefined, "another page shows no run");
  assert.equal(pc.begin({ ids: ["z"], key: "status:2" }), true);
  assert.deepEqual(started, ["a", "b", "c", "z"]);
  const now = pc.status("status:2")!;
  assert.equal(now.total, 1);
  assert.equal(now.startedAt, first.startedAt + 4_000, "a fresh 15 s");
  assert.equal(pc.status("status:1"), undefined, "the old run is gone");
  assert.equal(timers.size, 1, "the old run's timer was cleared");
});

test("progress and the early end: the result comes the moment the last member is final", () => {
  const { pc, views, timers, advance, done } = setup();
  views.set("a", { seq: 1, status: "done", result: res([]) });
  for (const id of ["b", "d"]) views.set(id, { seq: 0 });
  views.set("c", { seq: 1, status: "pending" });
  views.set("e", { seq: 1, status: "error" });
  pc.begin({ ids: ["a", "b", "c", "d", "e"] });
  const s0 = pc.status()!;
  assert.deepEqual([s0.finished, s0.total, s0.done, s0.deadlineAt - s0.startedAt, s0.summary, s0.collecting], [false, 5, 2, 15_000, undefined, undefined]);
  done("b");
  done("c");
  pc.poke();
  assert.deepEqual([pc.status()!.finished, pc.status()!.done], [false, 4]);
  done("d", res([["fear_framing", 0.9]]));
  pc.poke();
  const end = pc.status()!;
  assert.equal(end.finished, true);
  assert.deepEqual(end.summary, { checked: 4, withSignals: 1, unfinished: 0, failed: 1, top: [{ key: "fear_framing", n: 1 }] });
  assert.equal(timers.size, 0, "no timer left");
  advance(20_000);
  assert.deepEqual(pc.status(), end, "the clock changes nothing any more");
});

test("the deadline ends the run with 'not finished'; a late result does not change it and nothing is asked again", () => {
  const { pc, views, started, advance, done } = setup();
  for (const id of ["a", "b", "c"]) views.set(id, { seq: 0 });
  pc.begin({ ids: ["a", "b", "c"] });
  done("a", res([["urgency_language", 0.8]]));
  pc.poke();
  advance(14_999);
  assert.equal(pc.status()!.finished, false);
  advance(1);
  const end = pc.status()!;
  assert.equal(end.finished, true);
  assert.deepEqual([end.done, end.summary!.checked, end.summary!.unfinished, end.summary!.failed], [1, 1, 2, undefined]);
  done("b");
  pc.poke();
  assert.deepEqual(pc.status()!.summary, end.summary, "frozen");
  assert.deepEqual(started, ["a", "b", "c"], "no retry");
});

test("a throttled timer cannot keep a run alive: status() ends it after the deadline", () => {
  const { pc, views, skip } = setup();
  views.set("a", { seq: 0 });
  pc.begin({ ids: ["a"] });
  skip(16_000);
  const s = pc.status()!;
  assert.equal(s.finished, true);
  assert.equal(s.summary!.unfinished, 1);
});

test("Local mode: every member already done at the click: finished at once, nothing started, no timer", () => {
  const { pc, views, started, timers, done } = setup();
  done("a");
  done("a2", res([["fear_framing", 0.7]]));
  pc.begin({ ids: ["a", "a2"], key: "/" });
  const s = pc.status("/")!;
  assert.equal(s.finished, true);
  assert.deepEqual(started, []);
  assert.equal(timers.size, 0);
  assert.deepEqual([s.summary!.checked, s.summary!.withSignals], [2, 1]);
});

test("Local mode, an article whose reading the click started: the result comes with the article's answer, not after the 2 s window", () => {
  const { pc, views, started, timers, advance, done } = setup();
  // the scraper reported the article during the click (start() already asked for it); the run still takes items
  views.set("web:a", { seq: 1, status: "pending", kind: "article" });
  const plan = planRun([post("web:a", -100, 2000, { kind: "article" })], { pathname: "/news/1", viewport: 800, startedNow: true });
  assert.equal(plan.open, true);
  assert.equal(pc.begin(plan), true);
  assert.equal(pc.collecting(), true);
  advance(80); // the local answer
  done("web:a", res([["fear_framing", 0.8]], level("medium")));
  pc.poke(); // content.ts show()
  const s = pc.status("/news/1")!;
  assert.equal(s.finished, true, "80 ms after the click, not 2 s");
  assert.equal(pc.collecting(), false);
  assert.equal(timers.size, 0);
  assert.deepEqual(started, [], "nothing asked a second time");
  assert.deepEqual(s.summary!.main, { kind: "article", finished: true, level: "medium", techniques: ["fear_framing"], claims: 0 });
});

test("a page whose reading already ran, nothing near the screen: the run ends at once with nothing found (no countdown)", () => {
  const { pc, timers } = setup();
  pc.begin({ ...planRun([post("x:9", 5000)], { pathname: "/home", viewport: 800, startedNow: false }) });
  const s = pc.status("/home")!;
  assert.deepEqual([s.finished, s.total, s.collecting], [true, 0, undefined]);
  assert.deepEqual(s.summary, { checked: 0, withSignals: 0, unfinished: 0, top: [] });
  assert.equal(timers.size, 0);
});

test("a run that the click itself started takes the page's first items for 2 s, and ends the moment its members are final", () => {
  const { pc, views, started, timers, advance, done } = setup();
  const page = { pathname: "/news/1", viewport: 800 };
  assert.equal(pc.begin({ ids: [], open: true, key: pageKeyOf(page.pathname) }), true);
  assert.equal(pc.collecting(), true);
  assert.deepEqual(pc.status("/news/1"), { startedAt: T0, deadlineAt: T0 + 15_000, total: 0, done: 0, finished: false, collecting: true });
  pc.poke();
  assert.equal(pc.status("/news/1")!.finished, false, "it does not end although nothing is pending");

  views.set("web:a1", { seq: 1, status: "pending", kind: "article" });
  assert.equal(pc.offer(post("web:a1", 9000, 9500, { kind: "article" }), page), true, "the page's own item, wherever it is");
  assert.equal(pc.offer(post("web:far", 5000), page), false, "far and not the main item");
  views.set("web:c1", { seq: 0 });
  assert.equal(pc.offer(post("web:c1", 100), page), true);
  assert.deepEqual(started, ["web:c1"], "a near gated card is started");
  assert.equal(pc.offer(post("web:c1", 100), page), false, "the same id twice");
  assert.equal(pc.offer(post("web:d", 100, 200, { kind: "draft" }), page), false, "a draft never");
  assert.equal(pc.offer(post("web:o", 100), { ...page, pathname: "/news/2" }), false, "another page");
  assert.equal(pc.offer(post("web:q", 100), { ...page, search: "?id=2" }), false, "another page by its query");
  for (let i = 0; i < 10; i++) assert.equal(pc.offer(post(`web:n${i}`, 200 + i), page), true);
  assert.equal(pc.status("/news/1")!.total, 12);
  assert.equal(pc.offer(post("web:n13", 300), page), false, "the 13th: the cap");
  // every member final before the window closed: the result at once, the window is not waited for
  for (let i = 0; i < 10; i++) done(`web:n${i}`);
  done("web:a1", res([["fear_framing", 0.8]]));
  advance(500);
  pc.poke();
  assert.equal(pc.status("/news/1")!.finished, false, "web:c1 is still running");
  done("web:c1");
  pc.poke();
  assert.equal(pc.collecting(), false);
  const s = pc.status("/news/1")!;
  assert.equal(s.finished, true, "ends with its last member, 1.5 s before the window would close");
  assert.equal(timers.size, 0, "the window's timer and the deadline are cleared");
  assert.deepEqual(s.summary!.main, { kind: "article", finished: true, level: "none", techniques: ["fear_framing"], claims: 0 });
  assert.equal(pc.offer(post("web:late", 100), page), false, "a finished run takes nothing");

  // nothing was ever reported: the run ends with total 0 after the window
  const empty = setup();
  empty.pc.begin({ ids: [], open: true });
  empty.advance(1_999);
  assert.equal(empty.pc.status()!.finished, false);
  empty.advance(1);
  assert.equal(empty.pc.offer(post("web:x", 100), page), false, "after the window");
  assert.deepEqual(empty.pc.status()!.summary, { checked: 0, withSignals: 0, unfinished: 0, top: [] });
});

test("re-entrancy: a start that pokes at once (content.ts show()) does not end the run while members are still being taken", () => {
  let pc!: ReturnType<typeof createPageCheck>;
  const views = new Map<string, MemberView>([["a", { seq: 1, status: "done", result: res([]) }], ["b", { seq: 0 }], ["c", { seq: 0 }]]);
  pc = createPageCheck({
    now: () => T0,
    setTimer: () => 1,
    clearTimer: () => {},
    read: (id) => views.get(id),
    start: (id) => {
      // the post shows "pending", then its local answer comes back at once, and show() pokes in both moments
      views.set(id, { seq: 1, status: "pending" });
      pc.poke();
      views.set(id, { seq: 1, status: "done", result: res([]) });
      pc.poke();
    },
    minScore: () => 0.5,
  });
  pc.begin({ ids: ["a", "b", "c"] });
  const s = pc.status()!;
  assert.equal(s.total, 3, "c was taken although a and b were final before it");
  assert.equal(s.finished, true, "and the run ended after the last one");
});

test("cancel: no run, no result, no timer; a stale timer does nothing; begin works again and a new run replaces a finished one", () => {
  const { pc, views, timers, advance, done } = setup();
  views.set("a", { seq: 0 });
  pc.begin({ ids: ["a"], open: true });
  const stale = [...timers.values()].map((t) => t.fn);
  pc.cancel();
  assert.equal(pc.status(), undefined);
  assert.equal(pc.collecting(), false);
  assert.equal(timers.size, 0);
  for (const fn of stale) fn();
  assert.equal(pc.status(), undefined, "a stale timer callback does nothing");
  done("a");
  assert.equal(pc.begin({ ids: ["a"] }), true);
  const first = pc.status()!;
  assert.equal(first.finished, true);
  advance(1_000);
  views.set("b", { seq: 0 });
  assert.equal(pc.begin({ ids: ["b"] }), true, "after a finished run a click starts a new one");
  assert.equal(pc.status()!.startedAt, first.startedAt + 1_000);
  assert.equal(pc.status()!.finished, false);
});

test("'listening' is read live at every answer; the rest of the summary stays as it was", () => {
  const { pc, views, done } = setup();
  done("v", res([["fear_framing", 0.8]]));
  done("w");
  pc.begin({ ids: ["v", "w"] });
  const quiet = pc.status()!;
  assert.equal("listening" in quiet.summary!, false);
  views.set("v", { ...views.get("v")!, listening: true });
  const busy = pc.status()!;
  assert.equal(busy.summary!.listening, 1);
  const { listening: _l, ...rest } = busy.summary!;
  assert.deepEqual(rest, quiet.summary);
  views.set("v", { ...views.get("v")!, listening: false });
  assert.deepEqual(pc.status(), quiet);
});

test("content.ts wiring: the run is offered AFTER the normal start, cancelled with the page's posts, begun only when the page check started", () => {
  const src = readFileSync("extension/src/content.ts", "utf8");
  // onItem: the normal start first (it may put the post into the seen gate), then the offer (it may start it past the gate).
  // The other order would analyse the post and then let the seen gate ask for it a second time.
  const onItem = src.slice(src.indexOf("    onItem(item, anchor) {"), src.indexOf("    onTranscript(chunk) {"));
  assert.ok(onItem.length > 100, "onItem found");
  assert.match(onItem, /\n      start\(entry\);\n      offerToCheck\(entry\);/);
  assert.equal(onItem.split("offerToCheck(").length, 2, "offered once");
  // sync(): the run goes with the posts it was about
  const syncAt = src.indexOf("  function sync() {");
  const sync = src.slice(syncAt, src.indexOf("\n  }\n", syncAt));
  assert.match(sync, /items\.clear\(\);\n\s+pageCheck\.cancel\(\);/);
  // web(): a run only where a scraper runs, and a failure there never turns the answer into "not started"
  const web = src.slice(src.indexOf("    web() {"), src.indexOf("  });\n}", src.indexOf("    web() {")));
  assert.match(web, /const ran = platform;[\s\S]*sync\(\);[\s\S]*if \(platform !== null\) \{\s*try \{\s*beginCheck\(ran === null\);\s*\} catch/);
  assert.match(web, /return platform !== null;/);
  // show(): every state change may end the run; pageStatus(): only this page's run
  const show = src.slice(src.indexOf("  function show(entry: Entry, state: OverlayState) {"), src.indexOf("  /** Re-render the current state"));
  assert.match(show, /ui\(\)\.render\(entry\.item\.id, entry\.anchor, entry\.state\);\n\s+pageCheck\.poke\(\);/);
  assert.match(src, /pageCheck\.status\(pageKeyOf\(location\.pathname, location\.search\)\)/);
  assert.match(src, /const pageView = \(\) => \(\{ pathname: location\.pathname, search: location\.search, viewport: window\.innerHeight \}\);/);
  // one controller, one name: never shadowed by the picture check's own `check`
  assert.equal(src.match(/createPageCheck\(/g)?.length, 1);
  // start(): `force` takes the existing "now" branch, nothing else
  assert.match(src, /function start\(entry: Entry, force = false\) \{[\s\S]{0,300}const plan = force \? "now" : startPlan\(/);
});
