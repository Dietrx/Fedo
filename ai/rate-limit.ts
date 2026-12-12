/**
 * How the fact check lives with the provider's rate limit (measured 2026-12-10 on OpenAI's search model: one check costs
 * about 11,000 tokens of a 45,000 tokens-per-minute budget, so about four checks fit in a minute; a refused request is told
 * "Please try again in 396ms"). Pure: no timers, no network. Used by factcheck.ts; `safeLogText` also by llm.ts and vision.ts.
 *
 *   afterRefusal   THE retry rule: after a refused try, wait what the provider says and try again, or stop.
 *   createSlots    at most N checks on the wire, the rest wait in the order they came.
 *   safeLogText    provider error text as it may appear in a log line: no key, no organisation or project id, short.
 */

/** tries per check, the first one included */
export const MAX_TRIES = 4;
/**
 * no try starts with less than this left before the check's deadline. The search took 2.1 s on average in the measured run;
 * a slower one needs room, else the reader waits the whole 15 s and gets "no answer" instead of the limit answer at once.
 */
export const MIN_LEFT_MS = 4_000;
/** a 429 that names a longer wait is not the per-minute window (a daily limit, say): it gets the ordinary error text */
export const LONG_WAIT_MS = 60_000;
/** the wait when the provider names none */
export const DEFAULT_WAIT_MS = 800;
/** up to this much is added to every wait, so that checks refused together do not come back in the same millisecond */
export const SPREAD_MS = 250;

/** A try the provider refused (a ProviderError of provider.ts has exactly these fields). */
export interface Refusal {
  status: number;
  /** raw `Retry-After` header: seconds */
  retryAfter?: string | null;
  /** raw `retry-after-ms` header: milliseconds */
  retryAfterMs?: string | null;
  /** the provider's error text ("… Please try again in 396ms. …") */
  message?: string;
}

export interface TryState {
  /** tries made so far, the refused one included */
  tries: number;
  /** a 503 was already retried once in this check */
  retried503: boolean;
  /** milliseconds until the check's deadline, now */
  msLeft: number;
  /** 0 ≤ random < 1, for the spread */
  random: number;
}

/** Wait `retryInMs`, then try again; or stop: "limit" = the rate limit refused it, "error" = anything else. */
export type NextStep = { retryInMs: number } | { stop: "limit" | "error" };

/** A 429 that says the account's money or quota is used up: waiting does not help, and "try again in a minute" would be false. */
const QUOTA = /insufficient_quota|exceeded your current quota|billing_hard_limit_reached/i;

/**
 * THE rule. Retried: a 429 (the rate limit) and, once per check, a 503. Nothing else.
 * The wait: the `retry-after-ms` header, else the `Retry-After` header in seconds, else the "try again in 396ms" / "1.5s" of
 * the error text, else 800 ms; plus 0–250 ms of spread. At most MAX_TRIES tries. No try starts when less than MIN_LEFT_MS of
 * the deadline would be left after the wait. A 429 whose named wait is over LONG_WAIT_MS stops as "error", never as "limit".
 */
export function afterRefusal(r: Refusal, s: TryState): NextStep {
  const said = providerWaitMs(r);
  const quota = r.status === 429 && QUOTA.test(r.message ?? "");
  const long = said !== undefined && said > LONG_WAIT_MS;
  const stop: NextStep = { stop: r.status === 429 && !quota && !long ? "limit" : "error" };
  if (r.status !== 429 && r.status !== 503) return stop;
  if (quota || long) return stop;
  if (r.status === 503 && s.retried503) return stop;
  if (s.tries >= MAX_TRIES) return stop;
  const spread = Math.round(Math.min(1, Math.max(0, Number.isFinite(s.random) ? s.random : 0)) * SPREAD_MS);
  const wait = Math.round(said ?? DEFAULT_WAIT_MS) + spread;
  if (s.msLeft - wait < MIN_LEFT_MS) return stop;
  return { retryInMs: wait };
}

/** The wait the provider asked for, in ms: header in ms, header in seconds, the error text; undefined when none of them says. */
function providerWaitMs(r: Refusal): number | undefined {
  const ms = amount(r.retryAfterMs);
  if (ms !== undefined) return ms;
  const s = amount(r.retryAfter); // an HTTP date instead of seconds is not a number → the next source
  if (s !== undefined) return s * 1000;
  const said = /try again in\s+((?:\d+(?:\.\d+)?(?:ms|s|m|h))+)/i.exec(r.message ?? "")?.[1];
  if (!said) return undefined;
  const UNIT: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };
  let total = 0;
  for (const [, n, unit] of said.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/gi)) total += Number(n) * (UNIT[unit!.toLowerCase()] ?? 0);
  return Number.isFinite(total) ? total : undefined;
}

const amount = (v: string | null | undefined): number | undefined => {
  if (typeof v !== "string" || !v.trim()) return undefined;
  const n = Number(v.trim());
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

// ── at most N in flight ─────────────────────────────────────────────────────────────

export interface Slot {
  /** frees the slot (the next waiting check gets it); a second call does nothing */
  release(): void;
  /** this check had to wait for its turn */
  waited: boolean;
}

export interface Slots {
  /** a slot now, or once one is free (in the order asked); rejects with the signal's reason when it aborts first */
  take(signal: AbortSignal): Promise<Slot>;
  busy(): number;
  waiting(): number;
}

export function createSlots(max: number): Slots {
  const limit = Math.max(1, Math.floor(Number.isFinite(max) ? max : 1));
  let busy = 0;
  const queue: Array<() => void> = [];
  const slot = (waited: boolean): Slot => {
    let done = false;
    return {
      waited,
      release() {
        if (done) return;
        done = true;
        const next = queue.shift();
        if (next) next(); // the slot goes straight to the next one: `busy` stays
        else busy--;
      },
    };
  };
  return {
    take(signal) {
      if (signal.aborted) return Promise.reject(signal.reason);
      if (busy < limit) {
        busy++;
        return Promise.resolve(slot(false));
      }
      return new Promise<Slot>((resolve, reject) => {
        const go = () => {
          signal.removeEventListener("abort", quit);
          resolve(slot(true));
        };
        const quit = () => {
          const i = queue.indexOf(go);
          if (i >= 0) queue.splice(i, 1);
          reject(signal.reason);
        };
        queue.push(go);
        signal.addEventListener("abort", quit, { once: true });
      });
    },
    busy: () => busy,
    waiting: () => queue.length,
  };
}

// ── log lines ───────────────────────────────────────────────────────────────────────

/**
 * Provider error text as it may appear in a log line: the key (and anything shaped like a key) replaced, "in organization
 * org-…" and project ids removed, whitespace folded, at most `max` characters.
 */
export function safeLogText(text: unknown, key?: string, max = 200): string {
  let s = typeof text === "string" ? text : String(text);
  if (key && key.length >= 6) s = s.split(key).join("[key]");
  s = s
    .replace(/\s*\b(?:in|for|of)\s+organi[sz]ation\s+\S+/gi, "")
    .replace(/\borg-[A-Za-z0-9_-]+/g, "[org]")
    .replace(/\bproj_[A-Za-z0-9_-]+/g, "[project]")
    .replace(/\bsk-[A-Za-z0-9_*.-]{6,}/g, "[key]")
    .replace(/\bBearer\s+\S+/gi, "Bearer [key]")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}
