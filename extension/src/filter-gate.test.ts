/**
 * The glue's part of the reader's content filter (filter-gate.ts): which gate a waiting post goes to, when a found post is
 * shown at once, when posts are asked for ahead of the screen. Recording fake gates for the facade, and once the real seen
 * gates with the fake IntersectionObserver and clock of seen-gate.test.ts. Only strings, numbers and booleans are compared.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTENT_FILTER, FILTER_CLOUD_KEYS, FILTER_KEYS_LIVE, filtersOf, type FeedItem, type FilterHit } from "@contracts";
import { localFilterHits } from "../../ai/content-filter";
import { AHEAD_DWELL_MS, AHEAD_MARGIN, AHEAD_ON, aheadWanted, coversEarly, createReaderGate, sameFilters } from "./filter-gate";
import { SEEN_DWELL_MS, SEEN_MARGIN, createSeenGate, startPlan, type SeenGate } from "./seen-gate";

const el = (name: string) => ({ name }) as unknown as Element;
const nameOf = (anchor: Element) => (anchor as unknown as { name: string }).name;

/** A gate that only writes down what it was asked, as one short line per call. */
function recorder() {
  const calls: string[] = [];
  const anchors = new Map<string, Element>();
  const runs = new Map<string, () => void>();
  let sizeIs = 0;
  const gate: SeenGate = {
    wait(id, anchor, run) {
      calls.push(`wait ${id} ${nameOf(anchor)}`);
      anchors.set(id, anchor);
      runs.set(id, run);
    },
    drop(id) {
      calls.push(`drop ${id}`);
    },
    stop() {
      calls.push("stop");
    },
    size() {
      calls.push("size");
      return sizeIs;
    },
  };
  return { gate, calls, anchors, runs, log: () => calls.join(" | "), setSize: (n: number) => void (sizeIs = n) };
}

test("the numbers: analysing ahead is on (kill switch), 150 ms within about two screens below", () => {
  assert.equal(AHEAD_ON, true);
  assert.equal(AHEAD_DWELL_MS, 150);
  assert.equal(AHEAD_MARGIN, "0px 0px 2000px 0px");
});

test("createReaderGate, no cloud filter on: every call reaches the normal gate as before; the ahead gate never gets a wait", () => {
  const normal = recorder();
  const ahead = recorder();
  const gate = createReaderGate(normal.gate, ahead.gate, () => false);
  const a = el("a");
  const run = () => {};
  gate.wait("x:1", a, run);
  gate.wait("x:2", el("b"), () => {});
  gate.drop("x:1");
  normal.setSize(3);
  ahead.setSize(0);
  assert.equal(gate.size(), 3);
  gate.stop();
  assert.equal(normal.log(), "wait x:1 a | wait x:2 b | drop x:1 | size | stop", "exactly the calls content.ts makes, in order");
  assert.ok(normal.anchors.get("x:1") === a, "the same anchor");
  assert.ok(normal.runs.get("x:1") === run, "the same callback");
  assert.equal(ahead.calls.filter((c) => c.startsWith("wait")).length, 0, "the ahead gate never waits");
  assert.ok(
    ahead.calls.every((c) => c === "stop" || c === "size" || c.startsWith("drop ")),
    `only drop, stop and size: ${ahead.log()}`,
  );
});

test("createReaderGate, a cloud filter on: the wait goes to the ahead gate, and the normal gate drops the id first", () => {
  const normal = recorder();
  const ahead = recorder();
  const gate = createReaderGate(normal.gate, ahead.gate, () => true);
  const a = el("a");
  const run = () => {};
  gate.wait("x:1", a, run);
  assert.equal(normal.log(), "drop x:1");
  assert.equal(ahead.log(), "wait x:1 a");
  assert.ok(ahead.anchors.get("x:1") === a && ahead.runs.get("x:1") === run, "same anchor and callback");
  gate.drop("x:1");
  gate.stop();
  assert.equal(normal.log(), "drop x:1 | drop x:1 | stop");
  assert.equal(ahead.log(), "wait x:1 a | drop x:1 | stop");
});

test("createReaderGate: a waiting post moves to the ahead gate when the switch goes on, and back when it goes off", () => {
  const normal = recorder();
  const ahead = recorder();
  let useAhead = false;
  const gate = createReaderGate(normal.gate, ahead.gate, () => useAhead);
  const a = el("a");
  gate.wait("x:1", a, () => {});
  useAhead = true;
  gate.wait("x:1", a, () => {});
  useAhead = false;
  gate.wait("x:1", a, () => {});
  // every wait leaves the other gate first, so the post waits in one gate only
  assert.equal(normal.log(), "wait x:1 a | drop x:1 | wait x:1 a");
  assert.equal(ahead.log(), "drop x:1 | wait x:1 a | drop x:1");
});

test("createReaderGate: size() is the sum of both gates", () => {
  const normal = recorder();
  const ahead = recorder();
  const gate = createReaderGate(normal.gate, ahead.gate, () => false);
  normal.setSize(2);
  ahead.setSize(5);
  assert.equal(gate.size(), 7);
  normal.setSize(0);
  ahead.setSize(0);
  assert.equal(gate.size(), 0);
});

test("aheadWanted: only a cloud-model category, in Cloud mode, on X", () => {
  assert.equal(aheadWanted({ sexual: true }, true, "x"), true);
  assert.equal(aheadWanted({ violence: true }, true, "x"), true);
  assert.equal(aheadWanted({ politics: true, violence: true }, true, "x"), true);
  assert.equal(aheadWanted({ sexual: true }, false, "x"), false, "Local mode");
  for (const platform of ["web", "tiktok", "reddit", "facebook", "instagram", null] as const) {
    assert.equal(aheadWanted({ sexual: true, violence: true }, true, platform), false, String(platform));
  }
  assert.equal(aheadWanted({ politics: true }, true, "x"), false, "politics has its full local check");
  assert.equal(aheadWanted({ conflict: true }, true, "x"), false);
  assert.equal(aheadWanted({ politics: true, conflict: true }, true, "x"), false);
  assert.equal(aheadWanted({}, true, "x"), false, "nothing on");
  assert.equal(aheadWanted({ sexual: false, violence: false }, true, "x"), false, "switched off");
});

test("coversEarly: an early hit for a switched-on category shows the post at once, on X only", () => {
  const politics: FilterHit[] = [{ key: "politics", provider: "rules" }];
  assert.equal(coversEarly(politics, { politics: true }, "x"), true);
  assert.equal(coversEarly(politics, { politics: true }, "reddit"), false);
  assert.equal(coversEarly(politics, { politics: true }, "web"), false, "news pages start at once anyway");
  assert.equal(coversEarly(politics, { conflict: true }, "x"), false, "another category is on");
  assert.equal(coversEarly(politics, { politics: false }, "x"), false);
  assert.equal(coversEarly(politics, {}, "x"), false);
  assert.equal(coversEarly(undefined, { politics: true }, "x"), false, "no early hits");
  assert.equal(coversEarly([], { politics: true }, "x"), false);
  assert.equal(coversEarly([{ key: "conflict", provider: "rules" }, ...politics], { politics: true }, "x"), true, "any of the hits");
});

test("sameFilters: the same set of keys that are true; false and missing are the same; order does not matter", () => {
  assert.equal(sameFilters({}, {}), true);
  assert.equal(sameFilters({}, { politics: false }), true);
  assert.equal(sameFilters({ politics: true }, { politics: true, conflict: true }), false);
  assert.equal(sameFilters({ politics: true, conflict: true }, { conflict: true, politics: true }), true, "key order");
  assert.equal(sameFilters({ politics: true }, {}), false);
  assert.equal(sameFilters({ politics: true }, { conflict: true }), false);
  assert.equal(sameFilters({ sexual: true, politics: false }, { sexual: true }), true);
});

test("through filtersOf (as content.ts reads the switches): stored cloud switches start analysing ahead only while their category is live", () => {
  const stored = { filters: { sexual: true, violence: true } };
  const cloudLive = FILTER_CLOUD_KEYS.some((k) => FILTER_KEYS_LIVE.includes(k));
  // the built tree: tier 2 dark (FILTER_KEYS_LIVE = politics, conflict) -> false; after its gate -> true; CONTENT_FILTER false -> false
  assert.equal(aheadWanted(filtersOf(stored), true, "x"), CONTENT_FILTER && cloudLive);
  assert.equal(aheadWanted(filtersOf(stored, ["politics", "conflict"]), true, "x"), false, "tier 2 dark: never ahead");
  assert.equal(aheadWanted(filtersOf(stored, ["sexual"]), true, "x"), CONTENT_FILTER);
  assert.equal(aheadWanted(filtersOf(undefined), true, "x"), false, "nothing stored");
  assert.equal(aheadWanted(filtersOf({ filters: { sexual: "yes" } }, ["sexual"]), true, "x"), false, "only exactly true counts");
});

test("an early hit from the item's own words shows a post on X at once in Cloud mode (startPlan 'wait-shown'), only with its switch on", () => {
  const item = (text: string, platform: FeedItem["platform"] = "x"): FeedItem => ({ id: `${platform}:1`, platform, author: { handle: "someone" }, text, hashtags: [], media: [], scrapedAt: 0 });
  const plan = (it: FeedItem, stored: unknown) =>
    startPlan({ cloud: true, platform: it.platform, link: coversEarly(localFilterHits({ kind: "post", item: it }), filtersOf(stored, ["politics", "conflict"]), it.platform) });
  const bundestag = item("The Bundestag debates the budget tomorrow.");
  assert.equal(plan(bundestag, { filters: { politics: true } }), CONTENT_FILTER ? "wait-shown" : "wait", "CONTENT_FILTER false: no switch counts");
  assert.equal(plan(bundestag, { filters: { conflict: true } }), "wait", "another category");
  assert.equal(plan(bundestag, {}), "wait", "switch off: exactly as before");
  assert.equal(plan(item("Voting is open for the best burger in town."), { filters: { politics: true } }), "wait", "one everyday word does not cover");
  assert.equal(plan(item("The Bundestag debates the budget tomorrow.", "reddit"), { filters: { politics: true } }), "wait", "not on other feeds");
});

/** Two real seen gates behind the facade, each with its own fake IntersectionObserver, on one fake clock (as in seen-gate.test.ts). */
function realGates(useAhead: () => boolean) {
  let now = 0;
  const timers = new Map<number, { fn: () => void; at: number }>();
  let next = 0;
  const setTimer = (fn: () => void, ms: number) => (timers.set(++next, { fn, at: now + ms }), next);
  const clearTimer = (h: unknown) => void timers.delete(h as number);
  const fakeObserver = () => {
    const seen = { observed: new Set<Element>(), inits: [] as (IntersectionObserverInit | undefined)[], report: (() => {}) as IntersectionObserverCallback };
    class FakeObserver {
      constructor(cb: IntersectionObserverCallback, init?: IntersectionObserverInit) {
        seen.report = cb;
        seen.inits.push(init);
      }
      observe(target: Element) { seen.observed.add(target); }
      unobserve(target: Element) { seen.observed.delete(target); }
      disconnect() { seen.observed.clear(); }
    }
    /** the observer reports these elements as near (true) or not (false), in one batch */
    const near = (...changes: [Element, boolean][]) =>
      seen.report(changes.map(([target, isIntersecting]) => ({ target, isIntersecting }) as IntersectionObserverEntry), {} as IntersectionObserver);
    return { seen, FakeObserver, near };
  };
  const n = fakeObserver();
  const a = fakeObserver();
  const gate = createReaderGate(
    createSeenGate({ dwellMs: SEEN_DWELL_MS, rootMargin: SEEN_MARGIN, Observer: n.FakeObserver, setTimer, clearTimer }),
    createSeenGate({ dwellMs: AHEAD_DWELL_MS, rootMargin: AHEAD_MARGIN, Observer: a.FakeObserver, setTimer, clearTimer }),
    useAhead,
  );
  const advance = (ms: number) => {
    now += ms;
    for (const [id, t] of [...timers].sort((x, y) => x[1].at - y[1].at)) {
      if (t.at > now || !timers.has(id)) continue;
      timers.delete(id);
      t.fn();
    }
  };
  return { gate, normal: n, ahead: a, advance };
}

test("real gates, a cloud filter on: the post runs AHEAD_DWELL_MS after the ahead observer reports it; the normal observer never saw it", () => {
  const { gate, normal, ahead, advance } = realGates(() => true);
  const post = el("post");
  let runs = 0;
  gate.wait("x:1", post, () => runs++);
  assert.equal(ahead.seen.inits.length, 1, "one ahead observer");
  assert.equal(ahead.seen.inits[0]?.rootMargin, AHEAD_MARGIN, "created with the ahead margin");
  assert.ok(ahead.seen.observed.has(post), "the ahead observer watches the post");
  assert.equal(normal.seen.inits.length, 0, "no normal observer was created");
  assert.ok(!normal.seen.observed.has(post), "the normal observer never saw the post");
  ahead.near([post, true]);
  advance(AHEAD_DWELL_MS - 1);
  assert.equal(runs, 0, "not before the dwell");
  advance(1);
  assert.equal(runs, 1);
  assert.equal(gate.size(), 0);
  assert.ok(!ahead.seen.observed.has(post), "let go after it ran");
  advance(5000);
  assert.equal(runs, 1, "never twice");
});

test("real gates, no cloud filter on: the normal gate as before, and the ahead gate never creates an observer", () => {
  const { gate, normal, ahead, advance } = realGates(() => false);
  const post = el("post");
  let runs = 0;
  gate.wait("x:1", post, () => runs++);
  assert.equal(normal.seen.inits.length, 1);
  assert.equal(normal.seen.inits[0]?.rootMargin, SEEN_MARGIN);
  assert.equal(ahead.seen.inits.length, 0, "no ahead observer: it costs nothing while unused");
  normal.near([post, true]);
  advance(SEEN_DWELL_MS - 1);
  assert.equal(runs, 0);
  advance(1);
  assert.equal(runs, 1);
});

test("real gates: a post waiting near the screen moves to the ahead gate when the switch goes on; a stale report of the old gate does nothing", () => {
  let useAhead = false;
  const { gate, normal, ahead, advance } = realGates(() => useAhead);
  const post = el("post");
  const runs: string[] = [];
  gate.wait("x:1", post, () => runs.push("near"));
  normal.near([post, true]);
  advance(100);
  useAhead = true; // the reader switched a cloud category on: content.ts starts the waiting post again
  gate.wait("x:1", post, () => runs.push("ahead"));
  assert.ok(!normal.seen.observed.has(post), "the normal gate let it go");
  assert.ok(ahead.seen.observed.has(post), "the ahead gate watches it");
  assert.equal(gate.size(), 1, "it waits in one gate only");
  normal.near([post, true]);
  advance(SEEN_DWELL_MS);
  assert.equal(runs.join(","), "", "the normal gate's timer is gone");
  ahead.near([post, true]);
  advance(AHEAD_DWELL_MS);
  assert.equal(runs.join(","), "ahead");
  gate.stop();
  assert.equal(gate.size(), 0);
});
