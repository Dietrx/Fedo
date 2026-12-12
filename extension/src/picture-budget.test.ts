/**
 * The picture budget (picture-budget.ts): 20 a minute (burst 10), 600 a day, the day count survives a restart.
 * A fake clock and a fake store: no chrome.*, no timers, no network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PictureBudget } from "@contracts";
import { createPictureBudget, dayOf, type PictureBudgetOptions } from "./picture-budget";

/** 8 o'clock in the morning, local time: far from midnight */
const MORNING = new Date(2026, 11, 8, 8, 0, 0, 0).getTime();
const TODAY = "2026-12-08";

function setup(over: Partial<PictureBudgetOptions> = {}, start = MORNING) {
  const clock = { t: start };
  const saved: PictureBudget[] = [];
  const later: Array<() => void> = [];
  const budget = createPictureBudget({
    perMinute: 20,
    burst: 10,
    perDay: 600,
    now: () => clock.t,
    save: (b) => saved.push({ ...b }),
    defer: (fn) => later.push(fn),
    ...over,
  });
  const wait = (ms: number) => (clock.t += ms);
  /** run what was scheduled for later */
  const flush = () => {
    for (const fn of later.splice(0)) fn();
  };
  /** take `n` single pictures, waiting for the bucket whenever it is empty; returns how many passed */
  const drain = (n: number) => {
    let passed = 0;
    for (let i = 0; i < n; i++) {
      if (!budget.take(1)) {
        wait(3_000);
        if (!budget.take(1)) break;
      }
      passed++;
    }
    return passed;
  };
  return { budget, clock, saved, later, wait, flush, drain };
}

test("ten at once pass, the eleventh does not", () => {
  const { budget } = setup();
  for (let i = 0; i < 10; i++) assert.equal(budget.take(1), true, `take ${i + 1}`);
  assert.equal(budget.take(1), false);
  assert.equal(budget.snapshot().used, 10);
});

test("20 a minute = one more every three seconds, never more than the burst", () => {
  const { budget, wait } = setup();
  for (let i = 0; i < 10; i++) budget.take(1);
  wait(2_999);
  assert.equal(budget.take(1), false);
  wait(1);
  assert.equal(budget.take(1), true);
  assert.equal(budget.take(1), false);
  // a long pause fills the bucket to the burst, not beyond
  wait(10 * 60_000);
  for (let i = 0; i < 10; i++) assert.equal(budget.take(1), true);
  assert.equal(budget.take(1), false);
});

test("all or nothing: a refused request takes no token and counts nothing", () => {
  const { budget, wait } = setup();
  assert.equal(budget.take(9), true);
  assert.equal(budget.take(2), false, "one token left, two asked");
  assert.equal(budget.snapshot().used, 9);
  assert.equal(budget.take(1), true, "the token is still there");
  assert.equal(budget.take(1), false);
  wait(6_000);
  assert.equal(budget.take(2), true);
  assert.equal(budget.snapshot().used, 12);
});

test("600 in a day, then nothing; the next local day counts from zero", () => {
  const { budget, clock, drain, wait } = setup();
  assert.equal(drain(600), 600);
  assert.deepEqual(budget.snapshot(), { day: TODAY, used: 600, limit: 600 });
  wait(60_000);
  assert.equal(budget.take(1), false, "the bucket is full again, the day is not");
  assert.equal(budget.snapshot().used, 600, "a refused request takes nothing");
  clock.t = new Date(2026, 11, 9, 8, 0, 0, 0).getTime();
  assert.equal(budget.take(1), true);
  assert.deepEqual(budget.snapshot(), { day: "2026-12-09", used: 1, limit: 600 });
});

test("a request that would pass the day ceiling is refused whole", () => {
  const { budget, drain, wait } = setup();
  assert.equal(drain(599), 599);
  wait(60_000);
  assert.equal(budget.take(2), false);
  assert.equal(budget.take(1), true);
  assert.equal(budget.snapshot().used, 600);
});

test("not a positive whole number: refused", () => {
  const { budget } = setup();
  assert.equal(budget.take(0), false);
  assert.equal(budget.take(-1), false);
  assert.equal(budget.take(1.5), false);
  assert.equal(budget.take(Number.NaN), false);
  assert.equal(budget.take("2" as unknown as number), false);
  assert.equal(budget.takeByHand(0), false);
  assert.equal(budget.takeByHand(1.5), false);
  assert.equal(budget.snapshot().used, 0);
  // nothing was taken from the bucket either
  assert.equal(budget.take(10), true);
});

test("the stored count of today is loaded once; what was taken before is added to it", async () => {
  let answer!: (b: PictureBudget | undefined) => void;
  const { budget, saved } = setup({ load: () => new Promise((resolve) => (answer = resolve)) });
  for (let i = 0; i < 5; i++) assert.equal(budget.take(1), true);
  assert.equal(budget.snapshot().used, 5);
  assert.deepEqual(saved, [], "nothing is written before the stored count is known");
  // the load starts in a microtask
  await Promise.resolve();
  answer({ day: TODAY, used: 590, limit: 600 });
  await budget.ready;
  assert.equal(budget.snapshot().used, 595);
  assert.deepEqual(saved, [{ day: TODAY, used: 595, limit: 600 }]);
  // five more fit, the sixth does not
  assert.equal(budget.take(5), true);
  assert.equal(budget.take(1), false);
  assert.equal(budget.snapshot().used, 600);
});

test("a stored count of another day, or a broken record, is ignored", async () => {
  for (const stored of [{ day: "2026-12-07", used: 590, limit: 600 }, { day: TODAY, used: "many" }, { day: TODAY, used: -4 }, "nonsense", null, undefined]) {
    const { budget } = setup({ load: async () => stored as PictureBudget | undefined });
    budget.take(1);
    await budget.ready;
    assert.equal(budget.snapshot().used, 1, JSON.stringify(stored));
  }
});

test("a store that cannot be read: counting goes on from here", async () => {
  const { budget, saved } = setup({ load: () => Promise.reject(new Error("no storage")) });
  budget.take(2);
  await budget.ready;
  assert.equal(budget.snapshot().used, 2);
  assert.deepEqual(saved, [{ day: TODAY, used: 2, limit: 600 }]);
});

test("save gets { day, used, limit }, at most once a second", async () => {
  const { budget, saved, later, wait, flush } = setup();
  await budget.ready;
  assert.equal(budget.take(1), true);
  assert.deepEqual(saved, [{ day: TODAY, used: 1, limit: 600 }], "the first take is written at once");
  budget.take(1);
  budget.take(1);
  assert.equal(saved.length, 1);
  assert.equal(later.length, 1, "one later write is scheduled, not one per take");
  wait(1_000);
  flush();
  assert.deepEqual(saved.at(-1), { day: TODAY, used: 3, limit: 600 });
  assert.equal(saved.length, 2);
  // nothing new: nothing is written
  flush();
  assert.equal(saved.length, 2);
  // a refused request writes nothing
  wait(5_000);
  budget.take(0);
  assert.equal(saved.length, 2);
});

test("dayOf: the local calendar day, around midnight", () => {
  assert.equal(dayOf(new Date(2026, 11, 8, 23, 59, 59, 999).getTime()), "2026-12-08");
  assert.equal(dayOf(new Date(2026, 11, 9, 0, 0, 0, 0).getTime()), "2026-12-09");
  assert.equal(dayOf(new Date(2026, 0, 5, 12).getTime()), "2026-01-05");
  assert.equal(dayOf(MORNING), TODAY);
});

test("the day turns at local midnight, also between two takes", () => {
  const { budget, clock } = setup({}, new Date(2026, 11, 8, 23, 59, 59, 0).getTime());
  assert.equal(budget.take(3), true);
  assert.deepEqual(budget.snapshot(), { day: TODAY, used: 3, limit: 600 });
  clock.t = new Date(2026, 11, 9, 0, 0, 1, 0).getTime();
  assert.deepEqual(budget.snapshot(), { day: "2026-12-09", used: 0, limit: 600 });
  assert.equal(budget.take(1), true);
  assert.equal(budget.snapshot().used, 1);
});

test("by hand: still allowed when the day is used up, and never counted", () => {
  const { budget, drain, wait } = setup();
  assert.equal(drain(600), 600);
  wait(60_000);
  assert.equal(budget.take(1), false);
  assert.equal(budget.takeByHand(1), true);
  assert.equal(budget.snapshot().used, 600);
});

test("by hand: shares the per-minute bucket", () => {
  const { budget, wait } = setup();
  for (let i = 0; i < 10; i++) assert.equal(budget.takeByHand(1), true);
  assert.equal(budget.takeByHand(1), false);
  assert.equal(budget.take(1), false, "the bucket is empty for the automatic paths too");
  assert.equal(budget.snapshot().used, 0);
  wait(3_000);
  assert.equal(budget.take(1), true);
  assert.equal(budget.snapshot().used, 1);
});

test("a refused day is said in the debug log at most once a minute", () => {
  const { budget, drain, wait } = setup();
  drain(600);
  const lines: unknown[][] = [];
  const debug = console.debug;
  console.debug = (...args: unknown[]) => void lines.push(args);
  try {
    wait(60_000);
    for (let i = 0; i < 5; i++) budget.take(1);
    assert.equal(lines.length, 1);
    assert.deepEqual(lines[0], ["[fedo] picture budget used up for today"]);
    wait(59_000);
    budget.take(1);
    assert.equal(lines.length, 1);
    wait(1_000);
    budget.take(1);
    assert.equal(lines.length, 2);
    // a refusal by the bucket alone is not a line
    budget.takeByHand(11);
    assert.equal(lines.length, 2);
  } finally {
    console.debug = debug;
  }
});
