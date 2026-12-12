/**
 * The batcher (batch.ts): one flush per burst, flushNow, clear, a failing flush, never two flushes at once.
 * A fake timer: no real clock, no chrome.*.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createBatcher } from "./batch";

function setup(flush?: (items: number[]) => Promise<void>) {
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let next = 0;
  const flushed: number[][] = [];
  const batch = createBatcher<number>({
    delayMs: 5000,
    flush: flush ?? (async (items) => void flushed.push(items)),
    setTimer: (fn, ms) => (timers.set(++next, { fn, ms }), next),
    clearTimer: (h) => void timers.delete(h as number),
  });
  /** fires every timer that is set now */
  const fire = () => {
    for (const [id, t] of [...timers]) {
      timers.delete(id);
      t.fn();
    }
  };
  return { batch, timers, flushed, fire };
}
const settle = () => new Promise((r) => setImmediate(r));

test("20 adds give ONE timer and ONE flush with all 20 items after delayMs; a second burst gives a second flush", async () => {
  const { batch, timers, flushed, fire } = setup();
  for (let i = 0; i < 20; i++) batch.add(i);
  assert.equal(timers.size, 1, "one timer, not restarted by later adds");
  assert.equal([...timers.values()][0]!.ms, 5000);
  assert.equal(batch.size(), 20);
  assert.deepEqual(flushed, [], "nothing before the timer fires");
  fire();
  await settle();
  assert.deepEqual(flushed, [Array.from({ length: 20 }, (_, i) => i)]);
  assert.equal(batch.size(), 0);
  for (let i = 20; i < 25; i++) batch.add(i);
  assert.equal(timers.size, 1, "a new timer for the new burst");
  fire();
  await settle();
  assert.deepEqual(flushed[1], [20, 21, 22, 23, 24]);
  assert.equal(flushed.length, 2);
});

test("flushNow flushes at once and cancels the timer; it resolves after the flush; nothing waiting = nothing flushed", async () => {
  const { batch, timers, flushed } = setup();
  batch.add(1);
  batch.add(2);
  assert.equal(timers.size, 1);
  await batch.flushNow();
  assert.deepEqual(flushed, [[1, 2]]);
  assert.equal(timers.size, 0, "the timer is cancelled");
  await batch.flushNow();
  assert.equal(flushed.length, 1, "an empty flushNow sends nothing");
});

test("clear drops what waits and the timer; later items flush as usual", async () => {
  const { batch, timers, flushed, fire } = setup();
  batch.add(1);
  batch.add(2);
  batch.clear();
  assert.equal(batch.size(), 0);
  assert.equal(timers.size, 0);
  fire();
  await batch.flushNow();
  assert.deepEqual(flushed, []);
  batch.add(3);
  fire();
  await settle();
  assert.deepEqual(flushed, [[3]]);
});

test("a flush that throws drops its items and does not block the next one", async (t) => {
  const debug = t.mock.method(console, "debug", () => {});
  const seen: number[][] = [];
  let fail = true;
  const { batch } = setup(async (items) => {
    seen.push(items);
    if (fail) throw new Error("storage full");
  });
  batch.add(1);
  await batch.flushNow();
  assert.equal(debug.mock.callCount(), 1, "logged once");
  fail = false;
  batch.add(2);
  await batch.flushNow();
  assert.deepEqual(seen, [[1], [2]], "no retry of [1], the next flush runs");
});

test("queue(task): a failing task rejects its own promise (a failed clear is not reported as done); flushNow never rejects; the chain goes on", async (t) => {
  t.mock.method(console, "debug", () => {});
  let fail = true;
  const seen: number[][] = [];
  const { batch } = setup(async (items) => {
    seen.push(items);
    if (fail) throw new Error("storage full");
  });
  await assert.rejects(batch.queue(async () => { throw new Error("quota"); }), /quota/);
  batch.add(1);
  await batch.flushNow(); // a failing flush: logged, not thrown
  fail = false;
  batch.add(2);
  await batch.flushNow();
  await batch.queue(async () => {});
  assert.deepEqual(seen, [[1], [2]]);
});

test("two flushes never overlap; queue(task) runs after the flushes started before it", async () => {
  const log: string[] = [];
  let release: () => void = () => {};
  const { batch } = setup(async (items) => {
    log.push(`start ${items.join(",")}`);
    if (items[0] === 1) await new Promise<void>((r) => (release = r));
    log.push(`end ${items.join(",")}`);
  });
  batch.add(1);
  const first = batch.flushNow();
  batch.add(2);
  const second = batch.flushNow();
  const task = batch.queue(async () => void log.push("task"));
  await settle();
  assert.deepEqual(log, ["start 1"], "the second flush waits for the first");
  release();
  await Promise.all([first, second, task]);
  assert.deepEqual(log, ["start 1", "end 1", "start 2", "end 2", "task"]);
});
