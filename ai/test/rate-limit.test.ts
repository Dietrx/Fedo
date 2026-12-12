/**
 * The fact check's retry rule (rate-limit.ts `afterRefusal`), its two-in-flight slots and the log-safe provider text.
 * Pure: no timers, no network. Only numbers, strings and booleans are compared.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { afterRefusal, createSlots, DEFAULT_WAIT_MS, MAX_TRIES, MIN_LEFT_MS, safeLogText, SPREAD_MS, type NextStep, type Refusal } from "../rate-limit";

const MEASURED = "fact-check 429: Rate limit reached for gpt-5-search-api in organization org-AbC123xyz on tokens per min (TPM): Limit 45000, Used 45000, Requested 297. Please try again in 396ms. Visit https://platform.openai.com/account/rate-limits to learn more.";
const fresh = { tries: 1, retried503: false, msLeft: 13_000, random: 0 };
/** the wait in ms, or "limit" / "error" when the rule stops */
const step = (r: Refusal, s: Partial<typeof fresh> = {}): number | string => {
  const next: NextStep = afterRefusal(r, { ...fresh, ...s });
  return "retryInMs" in next ? next.retryInMs : next.stop;
};

test("the wait: the retry-after-ms header first, then Retry-After in seconds, then the error text, else 800 ms", () => {
  assert.equal(step({ status: 429, retryAfterMs: "396" }), 396);
  assert.equal(step({ status: 429, retryAfter: "1" }), 1000);
  assert.equal(step({ status: 429, retryAfter: "1.5" }), 1500);
  assert.equal(step({ status: 429, retryAfterMs: "250", retryAfter: "3", message: "Please try again in 2s." }), 250, "ms header wins");
  assert.equal(step({ status: 429, retryAfter: "2", message: "Please try again in 396ms." }), 2000, "header beats text");
  assert.equal(step({ status: 429, message: MEASURED }), 396, "the measured OpenAI text");
  assert.equal(step({ status: 429, message: "Rate limit reached. Please try again in 1.2s." }), 1200);
  assert.equal(step({ status: 429, message: "Please try again in 1s200ms." }), 1200);
  assert.equal(step({ status: 429 }), DEFAULT_WAIT_MS);
  assert.equal(step({ status: 429, message: "rate limited" }), DEFAULT_WAIT_MS);
  // garbage headers are skipped, not trusted
  assert.equal(step({ status: 429, retryAfterMs: "soon", retryAfter: "-4", message: MEASURED }), 396);
  assert.equal(step({ status: 429, retryAfter: "Wed, 10 Dec 2026 07:28:00 GMT" }), DEFAULT_WAIT_MS, "an HTTP date is not seconds");
  assert.equal(step({ status: 429, retryAfterMs: "" }), DEFAULT_WAIT_MS);
});

test("the spread: 0 to 250 ms on top, from the random number", () => {
  assert.equal(step({ status: 429, retryAfterMs: "400" }, { random: 0 }), 400);
  assert.equal(step({ status: 429, retryAfterMs: "400" }, { random: 0.5 }), 400 + SPREAD_MS / 2);
  assert.equal(step({ status: 429, retryAfterMs: "400" }, { random: 0.9999 }), 400 + SPREAD_MS);
  assert.equal(step({ status: 429, retryAfterMs: "400" }, { random: 7 }), 400 + SPREAD_MS, "clamped");
  assert.equal(step({ status: 429, retryAfterMs: "400" }, { random: Number.NaN }), 400);
});

test("the cap: at most four tries in all", () => {
  assert.equal(MAX_TRIES, 4);
  assert.equal(step({ status: 429, message: MEASURED }, { tries: 3 }), 396);
  assert.equal(step({ status: 429, message: MEASURED }, { tries: 4 }), "limit");
  assert.equal(step({ status: 429, message: MEASURED }, { tries: 9 }), "limit");
});

test("the deadline: no try starts with less than 4 s left after the wait", () => {
  assert.equal(MIN_LEFT_MS, 4_000);
  // the provider's 11 s with 13.8 s left: a try would get 2.8 s, a slow search runs into the deadline → the limit answer at once
  assert.equal(step({ status: 429, message: "Please try again in 11s." }, { msLeft: 13_800 }), "limit");
  assert.equal(step({ status: 429, message: "Please try again in 9.5s." }, { msLeft: 13_800 }), 9_500);
  assert.equal(step({ status: 429, message: MEASURED }, { msLeft: 1_000 }), "limit", "1 s left: not retried");
  assert.equal(step({ status: 429, message: MEASURED }, { msLeft: MIN_LEFT_MS + 396 }), 396, "exactly enough");
  assert.equal(step({ status: 429, message: MEASURED }, { msLeft: MIN_LEFT_MS + 395 }), "limit", "one ms short");
  assert.equal(step({ status: 429, retryAfter: "20" }, { msLeft: 14_000 }), "limit", "a wait longer than the deadline is not waited out");
  assert.equal(step({ status: 429, message: "Please try again in 0m30s." }, { msLeft: 14_000 }), "limit");
  assert.equal(step({ status: 429, retryAfterMs: "400" }, { msLeft: MIN_LEFT_MS + 400 + 124, random: 0.5 }), "limit", "the spread counts against the deadline");
});

test("only a 429 and, once, a 503 are tried again; a used-up quota is not waited out", () => {
  for (const status of [400, 401, 403, 404, 408, 500, 502, 504]) assert.equal(step({ status, retryAfter: "1" }), "error", `HTTP ${status}`);
  assert.equal(step({ status: 503 }), DEFAULT_WAIT_MS);
  assert.equal(step({ status: 503 }, { retried503: true }), "error", "a 503 only once");
  assert.equal(step({ status: 429 }, { retried503: true }), DEFAULT_WAIT_MS, "a retried 503 does not stop a 429");
  assert.equal(step({ status: 429, message: "You exceeded your current quota, please check your plan and billing details." }), "error");
  assert.equal(step({ status: 429, message: '{"error":{"code":"insufficient_quota"}}' }), "error");
  assert.equal(step({ status: 429, message: '{"error":{"code":"billing_hard_limit_reached"}}' }), "error");
});

test("a long limit (a daily one) is not the limit answer: 'too many checks in a short time' would be false", () => {
  const RPD = "Rate limit reached for gpt-5-search-api in organization org-AbC123xyz on requests per day (RPD): Limit 200, Used 200, Requested 1. Please try again in 7m12s.";
  assert.equal(step({ status: 429, message: RPD }), "error");
  assert.equal(step({ status: 429, message: RPD }, { tries: MAX_TRIES }), "error", "not even on the last try");
  assert.equal(step({ status: 429, retryAfter: "3600" }), "error");
  assert.equal(step({ status: 429, retryAfter: "61" }), "error");
  // up to a minute is the per-minute window: too long for this check's deadline, but "in a short time" is true
  assert.equal(step({ status: 429, retryAfter: "60" }), "limit");
  assert.equal(step({ status: 429, message: "Please try again in 15s." }), "limit");
});

test("slots: two at once, the rest in the order they came; a release hands the turn on; an abort leaves the line", async () => {
  const slots = createSlots(2);
  const never = new AbortController().signal;
  const order: string[] = [];
  const a = await slots.take(never);
  const b = await slots.take(never);
  assert.equal(a.waited, false);
  assert.equal(slots.busy(), 2);
  const gone = new AbortController();
  const c = slots.take(never).then((s) => (order.push("c"), s));
  const d = slots.take(gone.signal).then((s) => (order.push("d"), s), () => (order.push("d gave up"), undefined));
  const e = slots.take(never).then((s) => (order.push("e"), s));
  assert.equal(slots.waiting(), 3);
  gone.abort();
  await new Promise((r) => setImmediate(r));
  assert.equal(slots.waiting(), 2);
  a.release();
  a.release(); // a second release does nothing
  const cs = await c;
  assert.equal(cs.waited, true);
  assert.equal(slots.busy(), 2);
  assert.equal(slots.waiting(), 1);
  b.release();
  const es = await e;
  await d;
  assert.equal(order.join(","), "d gave up,c,e");
  cs.release();
  es.release();
  assert.equal(slots.busy(), 0);
  // an aborted signal never gets a slot
  const late = new AbortController();
  late.abort();
  await assert.rejects(slots.take(late.signal));
  assert.equal(slots.busy(), 0);
});

test("log text: no key, no organisation or project id, short", () => {
  const key = "sk-proj-SECRETsecret1234567890";
  const s = safeLogText(`${MEASURED} key ${key} Bearer ${key} proj_AbCdEf123`, key);
  assert.ok(!s.includes("in organization"), s);
  assert.ok(!/org-[A-Za-z0-9]/.test(s), s);
  assert.ok(!s.includes(key), s);
  assert.ok(!s.includes("SECRET"), s);
  assert.ok(!/proj_[A-Za-z0-9]/.test(s), s);
  assert.ok(s.includes("try again in 396ms"), s);
  assert.ok(s.length <= 200, String(s.length));
  assert.ok(safeLogText("x".repeat(500), undefined, 50).length <= 50);
  // a key that is not shaped like "sk-" is still removed when it is known
  assert.ok(!safeLogText("bad key abcdef123456 refused", "abcdef123456").includes("abcdef123456"));
});
