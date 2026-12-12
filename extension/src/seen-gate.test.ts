/**
 * The seen gate (seen-gate.ts): in Cloud mode a post is asked for only after its element was near the screen for the dwell
 * without a break. A fake IntersectionObserver (the test says when an element comes and goes) and a fake clock.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { SEEN_DWELL_MS, SEEN_MARGIN, createSeenGate, startPlan, stillWanted } from "./seen-gate";

function setup() {
  let now = 0;
  const timers = new Map<number, { fn: () => void; at: number }>();
  let next = 0;
  const observed = new Set<Element>();
  const inits: (IntersectionObserverInit | undefined)[] = [];
  let report: IntersectionObserverCallback = () => {};
  let disconnected = 0;
  class FakeObserver {
    constructor(cb: IntersectionObserverCallback, init?: IntersectionObserverInit) {
      report = cb;
      inits.push(init);
    }
    observe(el: Element) { observed.add(el); }
    unobserve(el: Element) { observed.delete(el); }
    disconnect() { observed.clear(); disconnected++; }
  }
  const gate = createSeenGate({
    dwellMs: 350,
    rootMargin: SEEN_MARGIN,
    Observer: FakeObserver,
    setTimer: (fn, ms) => (timers.set(++next, { fn, at: now + ms }), next),
    clearTimer: (h) => void timers.delete(h as number),
  });
  /** the observer reports these elements as near the screen (true) or not (false), in one batch */
  const near = (...changes: [Element, boolean][]) =>
    report(changes.map(([target, isIntersecting]) => ({ target, isIntersecting }) as IntersectionObserverEntry), {} as IntersectionObserver);
  const advance = (ms: number) => {
    now += ms;
    for (const [id, t] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
      if (t.at > now || !timers.has(id)) continue;
      timers.delete(id);
      t.fn();
    }
  };
  return { gate, near, advance, observed, timers, inits, disconnects: () => disconnected };
}
const el = (name: string) => ({ name }) as unknown as Element;

test("the numbers: 350 ms near the screen, near = on screen or up to 300 px below it", () => {
  assert.equal(SEEN_DWELL_MS, 350);
  assert.equal(SEEN_MARGIN, "0px 0px 300px 0px");
  const { gate, inits } = setup();
  gate.wait("x:1", el("a"), () => {});
  assert.deepEqual(inits, [{ rootMargin: "0px 0px 300px 0px" }], "one observer, with the margin");
});

test("run() fires ONCE after dwellMs of continuous intersection; the element is let go then", () => {
  const { gate, near, advance, observed } = setup();
  const a = el("a");
  let runs = 0;
  gate.wait("x:1", a, () => runs++);
  assert.ok(observed.has(a));
  near([a, true]);
  advance(349);
  assert.equal(runs, 0, "not before the dwell");
  advance(1);
  assert.equal(runs, 1);
  assert.equal(observed.has(a), false, "unobserved after it ran");
  assert.equal(gate.size(), 0);
  near([a, true]);
  advance(1000);
  assert.equal(runs, 1, "never twice");
});

test("an element that leaves before the dwell and never comes back never runs; it stays observed", () => {
  const { gate, near, advance, observed } = setup();
  const a = el("a");
  let runs = 0;
  gate.wait("x:1", a, () => runs++);
  near([a, true]);
  advance(200);
  near([a, false]);
  advance(5000);
  assert.equal(runs, 0, "flicked past: no request");
  assert.ok(observed.has(a), "still watched: the reader may come back");
  assert.equal(gate.size(), 1);
});

test("leaving and coming back restarts the FULL dwell", () => {
  const { gate, near, advance } = setup();
  const a = el("a");
  let runs = 0;
  gate.wait("x:1", a, () => runs++);
  near([a, true]);
  advance(300);
  near([a, false]);
  advance(50);
  near([a, true]);
  advance(300);
  assert.equal(runs, 0, "300 ms after the return is not enough");
  advance(50);
  assert.equal(runs, 1);
});

test("came and went within one batch of reports: no timer", () => {
  const { gate, near, advance, timers } = setup();
  const a = el("a");
  let runs = 0;
  gate.wait("x:1", a, () => runs++);
  near([a, true], [a, false]);
  assert.equal(timers.size, 0);
  advance(1000);
  assert.equal(runs, 0);
});

test("drop() cancels: the callback never runs and the element is let go", () => {
  const { gate, near, advance, observed } = setup();
  const a = el("a");
  let runs = 0;
  gate.wait("x:1", a, () => runs++);
  near([a, true]);
  advance(100);
  gate.drop("x:1");
  advance(1000);
  assert.equal(runs, 0);
  assert.equal(observed.has(a), false);
  gate.drop("x:1"); // twice: nothing happens
  gate.drop("x:unknown");
});

test("a second wait() for the same id replaces anchor and callback; the old element is let go", () => {
  const { gate, near, advance, observed } = setup();
  const a = el("a"), b = el("b");
  const runs: string[] = [];
  gate.wait("x:1", a, () => runs.push("first"));
  near([a, true]);
  advance(200);
  gate.wait("x:1", b, () => runs.push("second")); // X mounted the post again in a new row
  assert.equal(observed.has(a), false);
  assert.ok(observed.has(b));
  near([a, true]); // a late report for the old element changes nothing
  advance(400);
  assert.deepEqual(runs, [], "the old element's timer is gone");
  near([b, true]);
  advance(350);
  assert.deepEqual(runs, ["second"]);
  assert.equal(gate.size(), 0);
});

test("a second wait() for the same id on the SAME element keeps the running dwell and takes the new callback", () => {
  const { gate, near, advance, observed } = setup();
  const a = el("a");
  const runs: string[] = [];
  gate.wait("x:1", a, () => runs.push("first"));
  near([a, true]);
  advance(300);
  // the page reports the post again, or a settings change starts it again: a page that does this often never resets the wait
  gate.wait("x:1", a, () => runs.push("second"));
  assert.ok(observed.has(a));
  advance(50);
  assert.deepEqual(runs, ["second"], "350 ms after the element came near, with the newer callback");
  // not yet near: it keeps waiting for the observer's report
  const b = el("b");
  gate.wait("x:2", b, () => runs.push("x:2 first"));
  gate.wait("x:2", b, () => runs.push("x:2 second"));
  advance(1000);
  assert.equal(runs.length, 1);
  near([b, true]);
  advance(350);
  assert.deepEqual(runs, ["second", "x:2 second"]);
});

test("a second id on an element that is already observed and near: its dwell starts at once (no new report would come)", () => {
  const { gate, near, advance, observed } = setup();
  const a = el("a");
  const runs: string[] = [];
  gate.wait("tiktok:hash", a, () => runs.push("hash"));
  near([a, true]);
  gate.wait("tiktok:real", a, () => runs.push("real"));
  advance(350);
  assert.deepEqual(runs, ["hash", "real"]);
  assert.equal(observed.has(a), false, "let go once no id waits on it");
  // the element left the screen before the second id came: that one waits for the next report
  const b = el("b");
  gate.wait("x:1", b, () => runs.push("x:1"));
  near([b, false]);
  gate.wait("x:2", b, () => runs.push("x:2"));
  advance(1000);
  assert.equal(runs.length, 2);
  near([b, true]);
  advance(350);
  assert.deepEqual(runs.slice(2), ["x:1", "x:2"]);
});

test("two posts: each has its own dwell", () => {
  const { gate, near, advance } = setup();
  const a = el("a"), b = el("b");
  const runs: string[] = [];
  gate.wait("x:1", a, () => runs.push("x:1"));
  gate.wait("x:2", b, () => runs.push("x:2"));
  near([a, true]);
  advance(200);
  near([b, true]);
  advance(150);
  assert.deepEqual(runs, ["x:1"]);
  advance(200);
  assert.deepEqual(runs, ["x:1", "x:2"]);
});

test("stop() drops every waiting post and lets the observer go; a later wait() works with a new one", () => {
  const { gate, near, advance, inits, disconnects } = setup();
  const a = el("a");
  let runs = 0;
  gate.wait("x:1", a, () => runs++);
  near([a, true]);
  gate.stop();
  advance(1000);
  assert.equal(runs, 0);
  assert.equal(gate.size(), 0);
  assert.equal(disconnects(), 1);
  gate.wait("x:1", a, () => runs++);
  assert.equal(inits.length, 2, "a new observer");
  near([a, true]);
  advance(350);
  assert.equal(runs, 1);
});

test("no IntersectionObserver: run() at once, as before the gate", () => {
  const gate = createSeenGate({ dwellMs: 350, Observer: undefined });
  let runs = 0;
  gate.wait("x:1", el("a"), () => runs++);
  assert.equal(runs, 1);
  assert.equal(gate.size(), 0);
});

test("startPlan: Local mode and web pages at once; Cloud feeds wait; a link pattern is shown at once and asked after the wait", () => {
  assert.equal(startPlan({ cloud: false, platform: "x", link: false }), "now");
  assert.equal(startPlan({ cloud: false, platform: "x", link: true }), "now");
  assert.equal(startPlan({ cloud: true, platform: "web", link: false }), "now", "web cards already wait in the scraper");
  for (const platform of ["x", "tiktok", "reddit", "facebook", "instagram"] as const) {
    assert.equal(startPlan({ cloud: true, platform, link: false }), "wait", platform);
    assert.equal(startPlan({ cloud: true, platform, link: true }), "wait-shown", platform);
  }
});

test("stillWanted: only while switched on, for the entry the page shows, and when nothing analysed it meanwhile", () => {
  assert.equal(stillWanted({ enabled: true, current: true, seqAt: 0, seqNow: 0 }), true);
  assert.equal(stillWanted({ enabled: false, current: true, seqAt: 0, seqNow: 0 }), false, "switched off");
  assert.equal(stillWanted({ enabled: true, current: false, seqAt: 0, seqNow: 0 }), false, "another entry for the id, or none");
  assert.equal(stillWanted({ enabled: true, current: true, seqAt: 0, seqNow: 1 }), false, "already asked (a transcript, a settings change)");
});
