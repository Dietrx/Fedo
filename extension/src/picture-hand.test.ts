/**
 * "Check for AI" on a picture, the glue's controller (picture-hand.ts): which picture gets the pill, when a run starts, its
 * deadline, the page's memory of answers, the ceiling, Local mode. A recording fake view, fake page reads, a fake clock and a
 * fake document that records its listeners; plain objects stand in for pictures (no DOM library).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DOM_MARKS, FIXTURE_PICTURE_ANSWERS, type FeedItem, type MediaRef, type PictureAnswer, type PictureCheck, type PictureCheckRequest } from "@contracts";
import { HAND_DEADLINE_MS } from "../../ai/picture-answer";
import { HOVER_MIN } from "../../scraper/lightbox";
import type { PictureCheckView, PictureViewState } from "../../ui/picture-check";
import { PICTURE_SECONDS } from "../../ui/picture-lines";
import { MAX_RUNS_PER_PAGE, PICTURE_DEADLINE_MS, PICTURE_DWELL_MS, secondsLeft, startPictureHand, type PictureHandDeps } from "./picture-hand";

// `pictureAddress` (scraper/pictures.ts) resolves an address against `document.baseURI`; Node has no document.
(globalThis as { document?: unknown }).document ??= { baseURI: "https://x.com/" };

// ── fakes ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A fake clock: `later` schedules, `advance` runs what is due in time order and lets promises settle after each timer. */
function fakeClock() {
  let t = 0;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const flush = () => new Promise<void>((r) => setImmediate(r));
  return {
    now: () => t,
    later: (fn: () => void, ms: number) => {
      const id = ++seq;
      timers.set(id, { at: t + ms, fn });
      return () => void timers.delete(id);
    },
    pending: () => timers.size,
    flush,
    async advance(ms: number) {
      const end = t + ms;
      await flush();
      for (;;) {
        let next: [number, { at: number; fn: () => void }] | undefined;
        for (const e of timers) if (e[1].at <= end && (!next || e[1].at < next[1].at)) next = e;
        if (!next) break;
        timers.delete(next[0]);
        t = next[1].at;
        next[1].fn();
        await flush();
      }
      t = end;
      await flush();
    },
  };
}

type Call = { op: "show"; img: unknown; state: PictureViewState; at: number } | { op: "hide" | "place" | "closeCard" | "destroy"; at: number };

/** A view that records every call. `inside` = nodes the view calls its own. */
function fakeView(clock: { now(): number }) {
  const calls: Call[] = [];
  const inside = new Set<unknown>();
  let opts: { onCheck(): void; onDismiss(): void } | undefined;
  let target: HTMLElement | undefined;
  let open = false;
  let made = 0;
  const view: PictureCheckView = {
    show(img, state) {
      calls.push({ op: "show", img, state, at: clock.now() });
      target = img;
    },
    place() {
      calls.push({ op: "place", at: clock.now() });
    },
    hide() {
      calls.push({ op: "hide", at: clock.now() });
      target = undefined;
      open = false;
    },
    get target() {
      return target;
    },
    get open() {
      return open;
    },
    closeCard() {
      calls.push({ op: "closeCard", at: clock.now() });
      open = false;
    },
    contains: (node) => inside.has(node),
    destroy() {
      calls.push({ op: "destroy", at: clock.now() });
    },
  };
  return {
    factory: (o: { onCheck(): void; onDismiss(): void }) => {
      made++;
      opts = o;
      return view;
    },
    calls,
    inside,
    made: () => made,
    setOpen: (v: boolean) => void (open = v),
    /** the reader's (trusted) click on "Check for AI" / "Try again" */
    check: () => opts!.onCheck(),
    /** × on the pill */
    dismiss: () => opts!.onDismiss(),
    shows: () => calls.filter((c): c is Extract<Call, { op: "show" }> => c.op === "show"),
    last: () => calls.filter((c): c is Extract<Call, { op: "show" }> => c.op === "show").at(-1),
    ops: () => calls.filter((c) => c.op !== "place").map((c) => (c.op === "show" ? `show:${c.state.phase}` : c.op)),
  };
}

type Box = { left: number; top: number; width: number; height: number };
/** A picture: a plain object with what the controller and scraper/lightbox.ts read. */
function picture(src: string, box: Box = { left: 190, top: 50, width: 900, height: 600 }, attrs: Record<string, string> = {}): HTMLImageElement {
  const pic = {
    currentSrc: src,
    src,
    isConnected: true,
    getAttribute: (name: string) => (name === "src" ? src : attrs[name] ?? null),
    getBoundingClientRect: () => ({ ...box, right: box.left + box.width, bottom: box.top + box.height, x: box.left, y: box.top }),
  };
  return pic as unknown as HTMLImageElement;
}

type Listener = { target: "doc" | "win"; type: string; fn: (ev: Event) => void; opts: unknown };
/** A document (and its window) that record their listeners; `pictures` answer `querySelectorAll("img")`. */
function fakeDoc(pictures: HTMLImageElement[] = [], path = "/") {
  const listeners: Listener[] = [];
  const removed: Listener[] = [];
  const target = (name: "doc" | "win") => ({
    addEventListener: (type: string, fn: (ev: Event) => void, opts: unknown) => void listeners.push({ target: name, type, fn, opts }),
    removeEventListener: (type: string, fn: (ev: Event) => void, opts: unknown) => void removed.push({ target: name, type, fn, opts }),
  });
  const win = { innerWidth: 1280, innerHeight: 800, ...target("win") };
  const location = { pathname: path };
  const doc = {
    baseURI: "https://x.com/",
    location,
    defaultView: win,
    querySelectorAll: (selector: string) => (selector === "img" ? pictures : []),
    ...target("doc"),
  };
  return { doc: doc as unknown as Document, listeners, removed, location, pictures };
}

/** An event with spies on everything that would take it from the page. */
function event(type: string, over: Record<string, unknown> = {}) {
  const spied: string[] = [];
  const ev = {
    type,
    isTrusted: true,
    clientX: 0,
    clientY: 0,
    target: undefined as unknown,
    composedPath(): unknown[] {
      return [ev.target];
    },
    preventDefault: () => void spied.push("preventDefault"),
    stopPropagation: () => void spied.push("stopPropagation"),
    stopImmediatePropagation: () => void spied.push("stopImmediatePropagation"),
    ...over,
  };
  return { ev: ev as unknown as Event, spied };
}

const answerCheck = (answer: PictureAnswer): PictureCheck => ({
  estimate: "cannot_tell",
  verdict: { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision" },
  answer,
});
const DATA = "data:image/jpeg;base64,AAAA";
const A = "https://pbs.twimg.com/media/AAA?format=jpg&name=large";
const B = "https://pbs.twimg.com/media/BBB?format=jpg&name=large";

interface Setup {
  cloud?: boolean;
  hover?: boolean;
  active?: boolean;
  pictures?: HTMLImageElement[];
  path?: string;
  post?: PictureHandDeps["post"];
  copy?: PictureHandDeps["copy"];
  send?: (req: PictureCheckRequest, clock: ReturnType<typeof fakeClock>) => Promise<PictureCheck>;
  reachable?: boolean;
}

/** Everything wired with fakes. `found` / `under` / `isFree` are what the page reads return now. */
function setup(o: Setup = {}) {
  const clock = fakeClock();
  const view = fakeView(clock);
  const page = fakeDoc(o.pictures ?? [], o.path ?? "/");
  const state = { cloud: o.cloud ?? true, hover: o.hover ?? false, active: o.active ?? true, reachable: o.reachable ?? true };
  const reads = { found: undefined as HTMLImageElement | undefined, under: undefined as HTMLImageElement | undefined, isFree: true };
  const findCalls: unknown[][] = [];
  const atCalls: unknown[][] = [];
  const sent: PictureCheckRequest[] = [];
  let copies = 0;
  const pending: Array<(c: PictureCheck) => void> = [];
  const deps: PictureHandDeps = {
    active: () => state.active,
    cloud: () => state.cloud,
    hover: () => state.hover,
    post: o.post ?? (() => undefined),
    send: (req) => {
      sent.push(req);
      if (o.send) return o.send(req, clock);
      // default: waits until the test answers it
      return new Promise<PictureCheck>((resolve) => pending.push(resolve));
    },
    view: view.factory,
    find: ((...args: unknown[]) => {
      findCalls.push(args);
      return reads.found;
    }) as PictureHandDeps["find"],
    at: ((...args: unknown[]) => {
      atCalls.push(args);
      return reads.under;
    }) as PictureHandDeps["at"],
    free: () => reads.isFree,
    reachable: () => state.reachable,
    copy: (img) => {
      copies++;
      return o.copy ? o.copy(img) : Promise.resolve(DATA);
    },
    now: clock.now,
    later: clock.later,
    doc: page.doc,
  };
  const hand = startPictureHand(deps);
  const fire = (type: string, over: Record<string, unknown> = {}) => {
    const e = event(type, over);
    for (const l of page.listeners.filter((x) => x.type === type)) l.fn(e.ev);
    return e.spied;
  };
  return { clock, view, page, state, reads, findCalls, atCalls, sent, copies: () => copies, pending, hand, fire };
}

// ── listeners ────────────────────────────────────────────────────────────────────────────────────────────────────

test("every listener is passive and in the capture phase; no handler takes an event from the page; stop() removes them all", async () => {
  const s = setup({ hover: true });
  const types = s.page.listeners.map((l) => `${l.target}:${l.type}`).sort();
  assert.deepEqual(types, ["doc:click", "doc:keydown", "doc:pointermove", "doc:scroll", "win:popstate", "win:resize"]);
  for (const l of s.page.listeners) assert.deepEqual(l.opts, { capture: true, passive: true }, `${l.target}:${l.type}`);

  // a whole session: viewer, run, card, hover, keys, scroll, history
  s.reads.found = picture(A);
  const spied: string[] = [];
  spied.push(...s.fire("click", { clientX: 600, clientY: 300 }));
  await s.clock.advance(250);
  s.view.check();
  await s.clock.advance(1_000);
  s.pending[0]!(answerCheck(FIXTURE_PICTURE_ANSWERS.probably));
  await s.clock.flush();
  s.view.setOpen(true);
  for (const key of ["Escape", "ArrowRight", "ArrowLeft", "Enter", "a"]) spied.push(...s.fire("keydown", { key }));
  spied.push(...s.fire("scroll"));
  spied.push(...s.fire("pointermove", { clientX: 10, clientY: 10 }));
  spied.push(...s.fire("popstate"));
  spied.push(...s.fire("resize"));
  await s.clock.advance(2_000);
  assert.deepEqual(spied, [], "no preventDefault, stopPropagation or stopImmediatePropagation");

  s.hand.stop();
  assert.equal(s.page.removed.length, s.page.listeners.length);
  for (const l of s.page.listeners) assert.ok(s.page.removed.some((r) => r.type === l.type && r.fn === l.fn && r.target === l.target && JSON.stringify(r.opts) === JSON.stringify(l.opts)), l.type);
  assert.equal(s.clock.pending(), 0, "every timer is cancelled");
  assert.equal(s.view.calls.at(-1)?.op, "destroy");
});

test("the view is created on first use only: a page where nothing is offered gets none", async () => {
  const s = setup();
  s.fire("click", { clientX: 5, clientY: 5 });
  await s.clock.advance(5_000);
  assert.equal(s.view.made(), 0);
});

// ── the viewer rule ──────────────────────────────────────────────────────────────────────────────────────────────

test("viewer: a picture after a click → ready at +250 ms; ArrowRight to another picture → ready on it; Escape and the viewer gone → hidden", async () => {
  const s = setup();
  await s.clock.advance(300); // the scan at start finds nothing
  assert.equal(s.view.calls.length, 0);
  const a = picture(A);
  const b = picture(B, { left: 200, top: 60, width: 880, height: 580 });
  s.reads.found = a;
  s.fire("click", { clientX: 640, clientY: 400 });
  await s.clock.advance(249);
  assert.equal(s.view.shows().length, 0);
  await s.clock.advance(1);
  assert.deepEqual(s.view.last(), { op: "show", img: a, state: { phase: "ready" }, at: 550 });

  s.reads.found = b;
  s.fire("keydown", { key: "ArrowRight" });
  await s.clock.advance(250);
  assert.equal(s.view.last()?.img, b);
  assert.deepEqual(s.view.last()?.state, { phase: "ready" });

  s.reads.found = undefined;
  s.fire("keydown", { key: "Escape" });
  assert.notEqual(s.view.calls.at(-1)?.op, "hide", "a viewer pill goes with the viewer, not with the key");
  await s.clock.advance(250);
  assert.equal(s.view.calls.at(-1)?.op, "hide");
});

test("viewer: a page opened on a /photo/ address gets the pill from the scan at start", async () => {
  const s = setup();
  s.reads.found = picture(A);
  await s.clock.advance(250);
  assert.deepEqual(s.view.last()?.state, { phase: "ready" });
});

test("viewer: a page opened on a /photo/ address whose viewer is drawn late (after 1 s) still gets the pill from the scans at start", async () => {
  const s = setup({ path: "/harbour_news/status/5001/photo/1" });
  await s.clock.advance(1_000);
  assert.equal(s.view.shows().length, 0, "nothing drawn yet");
  s.reads.found = picture(A);
  await s.clock.advance(500);
  assert.equal(s.view.last()?.state.phase, "ready");
  assert.equal(s.view.last()?.at, 1_500);
  assert.equal(s.findCalls.length, 3, "three reads at start (250, 700, 1500 ms), no listener added for it");
});

test("a run under way: the viewer closed and the same picture opened again before the answer → its countdown goes on, no second request; the answer then shows", async () => {
  const s = setup();
  s.reads.found = picture(A);
  await s.clock.advance(250);
  const t0 = s.clock.now();
  s.view.check();
  await s.clock.advance(3_000);
  // the reader closes X's viewer: the pill goes with it, the request keeps running
  s.reads.found = undefined;
  await s.clock.advance(400);
  assert.equal(s.view.calls.at(-1)?.op, "hide");
  // ... and opens the same picture again (another element of the same file) before the answer came
  await s.clock.advance(1_600);
  const again = picture("https://pbs.twimg.com/media/AAA?format=jpg&name=small");
  s.reads.found = again;
  s.fire("click", { clientX: 600, clientY: 300 });
  await s.clock.advance(250);
  assert.ok(s.view.last()?.img === again, "the pill sits on the picture again");
  assert.deepEqual(s.view.last()?.state, { phase: "running", seconds: secondsLeft(t0 + PICTURE_DEADLINE_MS, s.clock.now()) });
  s.view.check(); // a press (or the menu) while it runs starts nothing new
  await s.clock.advance(1_000);
  assert.equal((s.view.last()?.state as { seconds?: number }).seconds, secondsLeft(t0 + PICTURE_DEADLINE_MS, s.clock.now()), "the countdown goes on");
  assert.equal(s.sent.length, 1, "no second request");
  s.pending[0]!(answerCheck(FIXTURE_PICTURE_ANSWERS.cannotTell));
  await s.clock.flush();
  assert.equal(s.view.last()?.state.phase, "done", "the first answer shows on the picture");
  assert.equal(s.sent.length, 1);
});

test("a run under way: another photo in between and back after the deadline → the timeout line, nothing sent by itself; Try again then sends", async () => {
  const s = setup();
  const a = picture(A);
  const b = picture(B);
  s.reads.found = a;
  await s.clock.advance(250);
  s.view.check();
  await s.clock.advance(2_000);
  s.reads.found = b;
  s.fire("keydown", { key: "ArrowRight" });
  await s.clock.advance(250);
  assert.ok(s.view.last()?.img === b, "the pill moved to the next photo");
  assert.deepEqual(s.view.last()?.state, { phase: "ready" });
  await s.clock.advance(9_000);
  s.reads.found = a;
  s.fire("keydown", { key: "ArrowLeft" });
  await s.clock.advance(250);
  assert.ok(s.view.last()?.img === a, "back on the first photo");
  assert.deepEqual(s.view.last()?.state, { phase: "failed", why: "timeout", seconds: 10 });
  assert.equal(s.sent.length, 1, "coming back sends nothing");
  s.view.check(); // "Try again" after the deadline: the reader's own new request, as when the pill had stayed
  await s.clock.flush();
  assert.equal(s.sent.length, 2);
});

test("Escape while a run is under way keeps the pill and its countdown; after the answer it hides the pill", async () => {
  const s = setup({ pictures: [picture(A)] });
  assert.equal(s.hand.checkAt(A), true);
  await s.clock.advance(4_000);
  s.fire("keydown", { key: "Escape" });
  assert.notEqual(s.view.calls.at(-1)?.op, "hide", "a paid run is not hidden by a key meant for the page");
  await s.clock.advance(1_000);
  assert.equal(s.view.last()?.state.phase, "running");
  s.pending[0]!(answerCheck(FIXTURE_PICTURE_ANSWERS.probably));
  await s.clock.flush();
  assert.equal(s.view.last()?.state.phase, "done");
  s.fire("keydown", { key: "Escape" });
  assert.equal(s.view.calls.at(-1)?.op, "hide");
});

test("viewer: the same picture drawn anew (another element, same picture) keeps a run under way", async () => {
  const s = setup();
  s.reads.found = picture(A);
  await s.clock.advance(250);
  s.view.check();
  await s.clock.flush();
  const again = picture("https://pbs.twimg.com/media/AAA?format=jpg&name=4096x4096");
  s.reads.found = again;
  await s.clock.advance(400); // the poll sees the new element
  assert.equal(s.view.last()?.img, again);
  assert.equal(s.view.last()?.state.phase, "running");
  s.pending[0]!(answerCheck(FIXTURE_PICTURE_ANSWERS.cannotTell));
  await s.clock.flush();
  assert.equal(s.view.last()?.img, again);
  assert.equal(s.view.last()?.state.phase, "done");
  assert.equal(s.sent.length, 1);
});

// ── the menu rule ────────────────────────────────────────────────────────────────────────────────────────────────

test("menu: a matching picture → ready then running in the same call, true; no match, unreachable or inactive → false and nothing shown", async () => {
  const small = picture(A, { left: 0, top: 0, width: 100, height: 80 });
  const large = picture(A, { left: 0, top: 100, width: 600, height: 400 });
  const s = setup({ pictures: [small, large] });
  assert.equal(s.hand.checkAt(A), true);
  assert.deepEqual(s.view.ops(), ["show:ready", "show:running"]);
  assert.equal(s.view.last()?.img, large, "the largest picture showing that address");

  const none = setup({ pictures: [picture(B)] });
  assert.equal(none.hand.checkAt(A), false);
  assert.equal(none.view.calls.length, 0);

  const hidden = setup({ pictures: [picture(A)], reachable: false });
  assert.equal(hidden.hand.checkAt(A), false, "a picture in the browser's top layer");
  assert.equal(hidden.view.calls.length, 0);

  const off = setup({ pictures: [picture(A)], active: false });
  assert.equal(off.hand.checkAt(A), false);
  assert.equal(off.view.calls.length, 0);
});

test("menu: the same picture under another address of the same file is found by its key", () => {
  const shown = picture("https://pbs.twimg.com/media/AAA?format=jpg&name=small");
  const s = setup({ pictures: [shown] });
  assert.equal(s.hand.checkAt("https://pbs.twimg.com/media/AAA.jpg"), true);
  assert.equal(s.view.last()?.img, shown);
});

test("menu: checkAt clears a dismissal; on a picture with a kept answer it shows done and sends nothing", async () => {
  const a = picture(A);
  const s = setup({ pictures: [a], send: () => Promise.resolve(answerCheck(FIXTURE_PICTURE_ANSWERS.probably)) });
  s.reads.found = a;
  await s.clock.advance(250);
  s.view.dismiss();
  assert.equal(s.view.calls.at(-1)?.op, "hide");
  s.fire("click", { clientX: 600, clientY: 300 });
  await s.clock.advance(2_000);
  assert.equal(s.view.calls.at(-1)?.op, "hide", "dismissed: the viewer rule offers nothing");

  assert.equal(s.hand.checkAt(A), true, "the menu asks again");
  assert.deepEqual(s.view.ops().slice(-2), ["show:ready", "show:running"]);
  await s.clock.flush();
  assert.equal(s.view.last()?.state.phase, "done");
  assert.equal(s.sent.length, 1);

  // Escape takes a menu pill away; the menu is chosen once more: the kept answer at once, no request
  s.reads.found = undefined;
  s.fire("keydown", { key: "Escape" });
  assert.equal(s.view.calls.at(-1)?.op, "hide");
  assert.equal(s.hand.checkAt(A), true);
  assert.deepEqual(s.view.last()?.state, { phase: "done", answer: FIXTURE_PICTURE_ANSWERS.probably, byAddress: false, postRead: false });
  await s.clock.advance(1_000);
  assert.equal(s.sent.length, 1);
});

// ── a run in Cloud mode ──────────────────────────────────────────────────────────────────────────────────────────

test("cloud: running 10, at +1 s 9, an answer at +2.4 s → done and the countdown stops; the request carries explain, the deadline, a preview and evidence, no itemId", async () => {
  const s = setup({ send: (_req, clock) => new Promise((resolve) => clock.later(() => resolve(answerCheck(FIXTURE_PICTURE_ANSWERS.probably)), 2_400)) });
  s.reads.found = picture(A);
  await s.clock.advance(250);
  const t0 = s.clock.now();
  s.view.check();
  assert.deepEqual(s.view.last()?.state, { phase: "running", seconds: 10 });
  await s.clock.advance(999);
  assert.equal((s.view.last()?.state as { seconds?: number }).seconds, 10);
  await s.clock.advance(1);
  assert.deepEqual(s.view.last()?.state, { phase: "running", seconds: 9 });
  assert.equal(s.view.last()?.at, t0 + 1_000);
  await s.clock.advance(1_400);
  assert.deepEqual(s.view.last()?.state, { phase: "done", answer: FIXTURE_PICTURE_ANSWERS.probably, byAddress: false, postRead: false });
  assert.equal(s.view.last()?.at, t0 + 2_400);
  const count = s.view.shows().length;
  await s.clock.advance(10_000);
  assert.equal(s.view.shows().length, count, "the countdown stopped");

  assert.equal(s.sent.length, 1);
  const req = s.sent[0]!;
  assert.equal(req.explain, true);
  assert.equal(req.deadlineAt, t0 + PICTURE_DEADLINE_MS);
  assert.equal(req.preview, DATA);
  assert.deepEqual(req.evidence, []);
  assert.equal("itemId" in req, false);
  assert.equal("mediaIndex" in req, false);
});

test("cloud: a rejected send or a check without an answer → the reason line", async () => {
  const rejected = setup({ send: () => Promise.reject(new Error("worker gone")) });
  rejected.reads.found = picture(A);
  await rejected.clock.advance(250);
  rejected.view.check();
  await rejected.clock.flush();
  assert.deepEqual(rejected.view.last()?.state, { phase: "failed", why: "no-answer", seconds: 10 });

  const older = setup({ send: () => Promise.resolve({ estimate: "not_checked", why: "setup", verdict: { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision" } }) });
  older.reads.found = picture(A);
  await older.clock.advance(250);
  older.view.check();
  await older.clock.flush();
  assert.deepEqual(older.view.last()?.state, { phase: "failed", why: "setup", seconds: 10 });
});

test("deadline: no answer → 10 … 1, then the timeout line exactly at +10 s; a late answer changes nothing on screen; Try again shows it at once without a request", async () => {
  const s = setup();
  s.reads.found = picture(A);
  await s.clock.advance(250);
  const t0 = s.clock.now();
  s.view.check();
  await s.clock.advance(9_999);
  assert.deepEqual(
    s.view.shows().filter((c) => c.state.phase === "running").map((c) => (c.state as { seconds: number }).seconds),
    [10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
  );
  assert.equal(s.view.last()?.state.phase, "running");
  await s.clock.advance(1);
  assert.deepEqual(s.view.last()?.state, { phase: "failed", why: "timeout", seconds: 10 });
  assert.equal(s.view.last()?.at, t0 + 10_000);

  const count = s.view.shows().length;
  await s.clock.advance(400);
  s.pending[0]!(answerCheck(FIXTURE_PICTURE_ANSWERS.cannotTell));
  await s.clock.advance(2_000);
  assert.equal(s.view.shows().length, count, "the late answer does not replace the timeout line by itself");

  s.view.check(); // "Noch einmal"
  assert.deepEqual(s.view.last()?.state, { phase: "done", answer: FIXTURE_PICTURE_ANSWERS.cannotTell, byAddress: false, postRead: false });
  await s.clock.advance(1_000);
  assert.equal(s.sent.length, 1, "no second request");
});

test("deadline: a late answer that is not_checked is not kept → Try again sends a new request", async () => {
  const s = setup();
  s.reads.found = picture(A);
  await s.clock.advance(250);
  s.view.check();
  await s.clock.advance(10_000);
  assert.deepEqual(s.view.last()?.state, { phase: "failed", why: "timeout", seconds: 10 });
  s.pending[0]!(answerCheck(FIXTURE_PICTURE_ANSWERS.timeout));
  await s.clock.flush();
  s.view.check();
  await s.clock.flush();
  assert.deepEqual(s.view.last()?.state, { phase: "running", seconds: 10 });
  assert.equal(s.sent.length, 2);
});

test("deadline: with the post's own evidence the deadline answers from it instead of the timeout line", async () => {
  const labelled: FeedItem = { id: "x:7", platform: "x", author: { handle: "@a" }, text: "", hashtags: [], media: [{ type: "image", url: A }], scrapedAt: 0, labels: { aiGenerated: true } };
  const s = setup({ post: (id) => (id === "x:7" ? { item: labelled } : undefined) });
  s.reads.found = picture(A, undefined, { [DOM_MARKS.media]: "x:7#0" });
  await s.clock.advance(250);
  s.view.check();
  await s.clock.advance(10_000);
  assert.deepEqual(s.view.last()?.state, { phase: "done", answer: { outcome: "yes", evidence: [{ by: "platform" }], looks: [] }, byAddress: false, postRead: true });
});

test("postRead: true only when the post that owns the picture was read (the card may then say 'no label'); also on the kept answer", async () => {
  const quiet: FeedItem = { id: "x:9", platform: "x", author: { handle: "@a" }, text: "A sunset at the harbour.", hashtags: [], media: [{ type: "image", url: A }], scrapedAt: 0 };
  const read = setup({ post: (id) => (id === "x:9" ? { item: quiet } : undefined), send: () => Promise.resolve(answerCheck(FIXTURE_PICTURE_ANSWERS.cannotTell)) });
  const a = picture(A, undefined, { [DOM_MARKS.media]: "x:9#0" });
  read.reads.found = a;
  await read.clock.advance(250);
  read.view.check();
  await read.clock.flush();
  assert.deepEqual(read.sent[0]?.evidence, [], "a post without a label or a statement");
  assert.equal((read.view.last()?.state as { postRead?: boolean }).postRead, true);
  read.reads.found = undefined;
  await read.clock.advance(400);
  read.reads.found = a;
  read.fire("click", { clientX: 600, clientY: 300 });
  await read.clock.advance(250);
  assert.equal((read.view.last()?.state as { postRead?: boolean }).postRead, true, "the kept answer keeps it");

  // a post Contra does not know (the menu on another site, a viewer whose post is not in memory): false
  const unknown = setup({ path: "/harbour_news/status/5001/photo/1", send: () => Promise.resolve(answerCheck(FIXTURE_PICTURE_ANSWERS.cannotTell)) });
  unknown.reads.found = picture(A);
  await unknown.clock.advance(250);
  unknown.view.check();
  await unknown.clock.flush();
  assert.equal((unknown.view.last()?.state as { postRead?: boolean }).postRead, false);
});

test("one deadline everywhere: the glue's countdown, the answerer's cap and the seconds the ui names", () => {
  assert.equal(PICTURE_DEADLINE_MS, HAND_DEADLINE_MS);
  assert.equal(PICTURE_SECONDS * 1000, PICTURE_DEADLINE_MS);
});

// ── Local mode ───────────────────────────────────────────────────────────────────────────────────────────────────

test("local: nothing is copied or sent and no countdown runs; a labelled post → yes at once, else needs-cloud", async () => {
  const labelled: FeedItem = { id: "x:1", platform: "x", author: { handle: "@a" }, text: "", hashtags: [], media: [{ type: "image", url: A }], scrapedAt: 0, labels: { aiGenerated: true } };
  const s = setup({ cloud: false, post: (id) => (id === "x:1" ? { item: labelled } : undefined) });
  s.reads.found = picture(A, undefined, { [DOM_MARKS.media]: "x:1#0" });
  await s.clock.advance(250);
  s.view.check();
  assert.equal(s.view.last()?.state.phase, "done");
  assert.equal((s.view.last()?.state as { answer: PictureAnswer }).answer.outcome, "yes");

  s.reads.found = picture(B);
  await s.clock.advance(400); // the poll moves to the other picture
  s.view.check();
  assert.deepEqual(s.view.last()?.state, { phase: "failed", why: "needs-cloud", seconds: 10 });
  const count = s.view.shows().length;
  await s.clock.advance(12_000);
  assert.equal(s.view.shows().length, count, "no tick");
  assert.equal(s.view.shows().some((c) => c.state.phase === "running"), false);
  assert.equal(s.copies(), 0);
  assert.equal(s.sent.length, 0);
});

// ── evidence and owner ───────────────────────────────────────────────────────────────────────────────────────────

test("evidence: the caption of picture 1 of a web page; X's photo route with a labelled post; no post → []", async () => {
  const webPicture = (altText: string): MediaRef => ({ type: "image", url: "https://news.example.org/a.jpg", altText });
  const article: FeedItem = { id: "web:a1", platform: "web", kind: "article", author: { handle: "" }, text: "", hashtags: [], media: [webPicture("A street after the storm"), webPicture("AI-generated image: a flooded street")], scrapedAt: 0 };
  const web = setup({ post: (id) => (id === "web:a1" ? { item: article } : undefined) });
  web.reads.found = picture("https://news.example.org/b.jpg", undefined, { [DOM_MARKS.media]: "web:a1#1" });
  await web.clock.advance(250);
  web.view.check();
  await web.clock.flush();
  assert.deepEqual(web.sent[0]?.evidence, [{ by: "caption", quote: "AI-generated image: a flooded street" }]);

  const asked: string[] = [];
  const post: FeedItem = { id: "x:5001", platform: "x", author: { handle: "@harbour_news" }, text: "", hashtags: [], media: [{ type: "image", url: A }], scrapedAt: 0, labels: { aiGenerated: true } };
  const x = setup({ path: "/harbour_news/status/5001/photo/1", post: (id) => (asked.push(id), id === "x:5001" ? { item: post } : undefined) });
  x.reads.found = picture(A);
  await x.clock.advance(250);
  x.view.check();
  await x.clock.flush();
  assert.deepEqual(asked, ["x:5001"]);
  assert.deepEqual(x.sent[0]?.evidence, [{ by: "platform" }]);

  const nobody = setup({ path: "/harbour_news/status/5001/photo/1" });
  nobody.reads.found = picture(A);
  await nobody.clock.advance(250);
  nobody.view.check();
  await nobody.clock.flush();
  assert.deepEqual(nobody.sent[0]?.evidence, []);
});

// ── the copy ─────────────────────────────────────────────────────────────────────────────────────────────────────

test("copy: none and no evidence → bad-file, nothing sent; slower than 3 s → the same; an https address → sent and the answer says byAddress", async () => {
  const none = setup({ copy: () => Promise.resolve(undefined) });
  none.reads.found = picture(A);
  await none.clock.advance(250);
  none.view.check();
  await none.clock.flush();
  assert.deepEqual(none.view.last()?.state, { phase: "failed", why: "bad-file", seconds: 10 });
  assert.equal(none.sent.length, 0);

  const slow = setup({ copy: () => new Promise((resolve) => slowClock.later(() => resolve(DATA), 5_000)) });
  const slowClock = slow.clock;
  slow.reads.found = picture(A);
  await slow.clock.advance(250);
  const t0 = slow.clock.now();
  slow.view.check();
  await slow.clock.advance(2_999);
  assert.equal(slow.view.last()?.state.phase, "running");
  await slow.clock.advance(1);
  assert.deepEqual(slow.view.last()?.state, { phase: "failed", why: "bad-file", seconds: 10 });
  assert.equal(slow.view.last()?.at, t0 + 3_000);
  await slow.clock.advance(5_000);
  assert.equal(slow.sent.length, 0, "the copy that came later is not sent");

  const byAddress = setup({ copy: () => Promise.resolve(A), send: () => Promise.resolve(answerCheck(FIXTURE_PICTURE_ANSWERS.cannotTell)) });
  byAddress.reads.found = picture(A);
  await byAddress.clock.advance(250);
  byAddress.view.check();
  await byAddress.clock.flush();
  assert.equal(byAddress.sent[0]?.preview, A);
  assert.deepEqual(byAddress.view.last()?.state, { phase: "done", answer: FIXTURE_PICTURE_ANSWERS.cannotTell, byAddress: true, postRead: false });
});

// ── the ceiling ──────────────────────────────────────────────────────────────────────────────────────────────────

test(`ceiling: Local runs do not count; after ${MAX_RUNS_PER_PAGE} sent runs the next shows page-limit and sends nothing; a kept answer still shows`, async () => {
  const pics = Array.from({ length: MAX_RUNS_PER_PAGE + 6 }, (_, i) => picture(`https://pbs.twimg.com/media/P${i}?name=large`));
  const s = setup({ cloud: false, pictures: pics, send: () => Promise.resolve(answerCheck(FIXTURE_PICTURE_ANSWERS.cannotTell)) });
  for (const p of pics.slice(0, 5)) {
    assert.equal(s.hand.checkAt(p.src), true);
    await s.clock.flush();
  }
  assert.equal(s.sent.length, 0);
  s.state.cloud = true;
  for (const p of pics.slice(5, 5 + MAX_RUNS_PER_PAGE)) {
    s.hand.checkAt(p.src);
    await s.clock.flush();
    assert.equal(s.view.last()?.state.phase, "done");
  }
  assert.equal(s.sent.length, MAX_RUNS_PER_PAGE);
  s.hand.checkAt(pics[5 + MAX_RUNS_PER_PAGE]!.src);
  await s.clock.flush();
  assert.deepEqual(s.view.last()?.state, { phase: "failed", why: "page-limit", seconds: 10 });
  assert.equal(s.sent.length, MAX_RUNS_PER_PAGE);
  // a picture checked before: its kept answer, no request
  s.hand.checkAt(pics[5 + MAX_RUNS_PER_PAGE - 1]!.src);
  assert.equal(s.view.last()?.state.phase, "done");
  assert.equal(s.sent.length, MAX_RUNS_PER_PAGE);
});

// ── the page's memory ────────────────────────────────────────────────────────────────────────────────────────────

test("memory: a done answer shows again at once after the picture went and came back; not_checked is not kept; × hides and the picture gets no pill again", async () => {
  let answer: PictureCheck = answerCheck(FIXTURE_PICTURE_ANSWERS.yesMark);
  const s = setup({ send: () => Promise.resolve(answer) });
  const a = picture(A);
  s.reads.found = a;
  await s.clock.advance(250);
  s.view.check();
  await s.clock.flush();
  assert.equal(s.view.last()?.state.phase, "done");
  s.reads.found = undefined;
  await s.clock.advance(400);
  assert.equal(s.view.calls.at(-1)?.op, "hide");
  s.reads.found = a;
  s.fire("click", { clientX: 600, clientY: 300 });
  await s.clock.advance(250);
  assert.deepEqual(s.view.last()?.state, { phase: "done", answer: FIXTURE_PICTURE_ANSWERS.yesMark, byAddress: false, postRead: false });
  assert.equal(s.sent.length, 1);

  // not_checked is not kept
  answer = { estimate: "not_checked", why: "no-answer", verdict: { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision" } };
  const b = picture(B);
  s.reads.found = b;
  await s.clock.advance(400);
  s.view.check();
  await s.clock.flush();
  assert.deepEqual(s.view.last()?.state, { phase: "failed", why: "no-answer", seconds: 10 });
  s.reads.found = undefined;
  await s.clock.advance(400);
  s.reads.found = b;
  s.fire("click", { clientX: 600, clientY: 300 });
  await s.clock.advance(250);
  assert.deepEqual(s.view.last()?.state, { phase: "ready" });

  // ×
  s.view.dismiss();
  assert.equal(s.view.calls.at(-1)?.op, "hide");
  const before = s.view.calls.length;
  s.fire("click", { clientX: 600, clientY: 300 });
  await s.clock.advance(2_000);
  assert.equal(s.view.calls.length, before, "a later scan of the same picture shows nothing");
});

test("memory: at most 50 answers are kept, the oldest goes first", async () => {
  const pics = Array.from({ length: 51 }, (_, i) => picture(`https://pbs.twimg.com/media/K${i}?name=large`));
  const s = setup({ pictures: pics, send: () => Promise.resolve(answerCheck(FIXTURE_PICTURE_ANSWERS.cannotTell)) });
  for (const p of pics) {
    s.hand.checkAt(p.src);
    await s.clock.flush();
  }
  assert.equal(s.sent.length, 51);
  s.hand.checkAt(pics[50]!.src);
  s.hand.checkAt(pics[1]!.src);
  assert.equal(s.sent.length, 51, "the newer ones are still kept");
  s.hand.checkAt(pics[0]!.src);
  await s.clock.flush();
  assert.equal(s.sent.length, 52, "the oldest was dropped");
});

// ── the hover rule ───────────────────────────────────────────────────────────────────────────────────────────────

test("hover: off → a move starts no timer; on → 600 ms rest on a picture → ready, a move outside it → hidden; while running it stays", async () => {
  const off = setup({ hover: false });
  off.reads.under = picture(A);
  off.fire("pointermove", { clientX: 400, clientY: 300 });
  const pendingOff = off.clock.pending();
  await off.clock.advance(2_000);
  assert.equal(off.atCalls.length, 0);
  assert.equal(off.view.calls.length, 0);
  assert.equal(pendingOff, 3, "only the three scans at start are scheduled");

  const s = setup({ hover: true });
  await s.clock.advance(300);
  const a = picture(A, { left: 100, top: 100, width: 620, height: 400 });
  s.reads.under = a;
  s.fire("pointermove", { clientX: 400, clientY: 300 });
  await s.clock.advance(PICTURE_DWELL_MS - 1);
  assert.equal(s.atCalls.length, 0);
  await s.clock.advance(1);
  assert.deepEqual(s.atCalls[0], [400, 300, s.page.doc, HOVER_MIN]);
  assert.deepEqual(s.view.last(), { op: "show", img: a, state: { phase: "ready" }, at: 300 + PICTURE_DWELL_MS });

  s.fire("pointermove", { clientX: 410, clientY: 310 }); // still on the picture
  assert.notEqual(s.view.calls.at(-1)?.op, "hide");
  s.reads.under = undefined;
  s.fire("pointermove", { clientX: 900, clientY: 700 }); // outside its rectangle
  assert.equal(s.view.calls.at(-1)?.op, "hide");

  // a run under way: the pointer may leave
  s.reads.under = a;
  s.fire("pointermove", { clientX: 400, clientY: 300 });
  await s.clock.advance(PICTURE_DWELL_MS);
  assert.deepEqual(s.view.last()?.state, { phase: "ready" });
  s.view.check();
  s.reads.under = undefined;
  s.fire("pointermove", { clientX: 900, clientY: 700 });
  await s.clock.advance(PICTURE_DWELL_MS);
  assert.notEqual(s.view.calls.at(-1)?.op, "hide");
  assert.equal(s.view.last()?.state.phase, "running");
});

test("hover: a move with the same coordinates (the browser repeats it after a scroll) does not restart the rest", async () => {
  const s = setup({ hover: true });
  await s.clock.advance(300);
  s.reads.under = picture(A, { left: 100, top: 100, width: 620, height: 400 });
  s.fire("pointermove", { clientX: 400, clientY: 300 });
  await s.clock.advance(400);
  s.fire("scroll");
  s.fire("pointermove", { clientX: 400, clientY: 300 });
  await s.clock.advance(200);
  assert.equal(s.atCalls.length, 1, "the rest ended 600 ms after the first move");
  assert.equal(s.view.last()?.at, 300 + PICTURE_DWELL_MS);
});

// ── the click rule ───────────────────────────────────────────────────────────────────────────────────────────────

test("click rule: no viewer at 250 and 700 ms, a free picture under the click point → ready at 700 ms; covered → nothing; a click on our own pill is ignored", async () => {
  const s = setup();
  await s.clock.advance(300);
  const a = picture(A, { left: 100, top: 100, width: 620, height: 400 });
  s.reads.under = a;
  s.fire("click", { clientX: 400, clientY: 300 });
  await s.clock.advance(699);
  assert.equal(s.view.shows().length, 0);
  assert.equal(s.atCalls.length, 0, "the click point is read only from 700 ms on");
  await s.clock.advance(1);
  assert.deepEqual(s.view.last(), { op: "show", img: a, state: { phase: "ready" }, at: 1_000 });
  assert.deepEqual(s.atCalls[0], [400, 300, s.page.doc]);

  await s.clock.advance(800); // the first click's last scan (1500 ms) has run

  // our own pill: the first element of the event's path is inside the view
  const ours = {};
  s.view.inside.add(ours);
  const finds = s.findCalls.length;
  s.fire("click", { clientX: 400, clientY: 120, target: ours });
  await s.clock.advance(2_000);
  assert.equal(s.findCalls.length, finds, "no scan after a click on our own pill");

  const covered = setup();
  await covered.clock.advance(300);
  covered.reads.under = picture(A);
  covered.reads.isFree = false;
  covered.fire("click", { clientX: 400, clientY: 300 });
  await covered.clock.advance(2_000);
  assert.equal(covered.view.calls.length, 0);
});

// ── switched off, and the seconds ────────────────────────────────────────────────────────────────────────────────

test("active() turning false → the next poll hides; secondsLeft", async () => {
  const s = setup();
  s.reads.found = picture(A);
  await s.clock.advance(250);
  assert.equal(s.view.last()?.state.phase, "ready");
  s.state.active = false;
  await s.clock.advance(400);
  assert.equal(s.view.calls.at(-1)?.op, "hide");

  assert.equal(secondsLeft(10_000, 0), 10);
  assert.equal(secondsLeft(10_000, 1), 10);
  assert.equal(secondsLeft(10_000, 1_001), 9);
  assert.equal(secondsLeft(10_000, 10_000), 0);
  assert.equal(secondsLeft(10_000, 12_000), 0);
});

test("the poll: a picture that left the page or lies wholly outside the window takes the pill with it", async () => {
  const a = picture(A);
  const gone = setup({ pictures: [a] });
  assert.equal(gone.hand.checkAt(A), true);
  await gone.clock.advance(400);
  assert.equal(gone.view.last()?.state.phase, "running", "still there");
  (a as unknown as { isConnected: boolean }).isConnected = false;
  await gone.clock.advance(400);
  assert.equal(gone.view.calls.at(-1)?.op, "hide");

  const below = setup({ pictures: [picture(B, { left: 0, top: 900, width: 600, height: 400 })] });
  assert.equal(below.hand.checkAt(B), true);
  await below.clock.advance(400);
  assert.equal(below.view.calls.at(-1)?.op, "hide", "its rectangle lies below the 800 px window");
});
