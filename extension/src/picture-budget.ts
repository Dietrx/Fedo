/**
 * GLUE: the ceiling for paid picture requests. Every automatic path (the look with a post, a single picture, video stills,
 * the detector) asks `take(n)` right before it sends `n` pictures (`AnalyzerConfig.pictureBudget`).
 *  - per minute: a token bucket (capacity `burst`, refilled at `perMinute / 60` per second);
 *  - per day: a count per local calendar day, kept in storage so a service-worker restart never forgets it.
 * A check the reader starts by hand (`takeByHand`) is limited by the bucket only and is not counted in the day.
 * Pure: the clock and the storage are passed in.
 */
import type { PictureBudget } from "@contracts";

export interface PictureBudgetOptions {
  perMinute: number;
  burst: number;
  perDay: number;
  /** ms, for tests */
  now?: () => number;
  /** the stored record (chrome.storage.local[PICTURE_BUDGET_KEY]); read once */
  load?: () => Promise<PictureBudget | undefined>;
  /** write the record; called at most once per second, and never before `load` has answered */
  save?: (b: PictureBudget) => void;
  /** for tests: how a later write is scheduled (default `setTimeout`) */
  defer?: (fn: () => void, ms: number) => void;
}

const SAVE_EVERY_MS = 1_000;
const DAY_NOTE_EVERY_MS = 60_000;

/** A later write. In Node (tests) the timer must not keep the process alive; in the browser it is a plain timeout. */
function later(fn: () => void, ms: number): void {
  const timer: unknown = setTimeout(fn, ms);
  (timer as { unref?: () => void } | null)?.unref?.();
}

/** Local calendar day, "2026-12-08". */
export function dayOf(ms: number): string {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

const positiveInt = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;

export function createPictureBudget(o: PictureBudgetOptions): {
  take(pictures: number): boolean;
  /** a check the reader started by hand (tools page): the per-minute bucket only; not counted in `used`, never refused by the day ceiling */
  takeByHand(pictures: number): boolean;
  snapshot(): PictureBudget;
  ready: Promise<void>;
} {
  const now = o.now ?? Date.now;
  const defer = o.defer ?? later;
  const perSecond = o.perMinute / 60;

  let tokens = o.burst;
  let filledAt = now();
  let day = dayOf(now());
  let used = 0;

  let loaded = !o.load;
  let dirty = false;
  let savedAt = -Infinity;
  let saveWaiting = false;
  let dayNoteAt = -Infinity;

  const refill = () => {
    const t = now();
    // a clock that jumped back refills nothing
    if (t > filledAt) tokens = Math.min(o.burst, tokens + ((t - filledAt) / 1000) * perSecond);
    filledAt = t;
  };
  /** a new local day starts at zero */
  const roll = () => {
    const today = dayOf(now());
    if (today !== day) {
      day = today;
      used = 0;
    }
  };
  // a tiny tolerance: three seconds at one token per three seconds must be one whole token
  const has = (n: number) => tokens + 1e-9 >= n;
  const snapshot = (): PictureBudget => {
    roll();
    return { day, used, limit: o.perDay };
  };

  const write = () => {
    saveWaiting = false;
    if (!dirty || !loaded) return;
    dirty = false;
    savedAt = now();
    try {
      o.save?.(snapshot());
    } catch (e) {
      console.debug("[fedo] picture budget not saved", e);
    }
  };
  const scheduleSave = () => {
    dirty = true;
    // before the stored count is known nothing is written: a smaller number must never overwrite today's count
    if (!loaded || saveWaiting) return;
    const wait = savedAt + SAVE_EVERY_MS - now();
    if (wait <= 0) return write();
    saveWaiting = true;
    defer(write, wait);
  };

  const ready: Promise<void> = o.load
    ? Promise.resolve()
        .then(o.load)
        .then((stored) => {
          roll();
          // what was taken before this answer is ADDED to the stored count of the same day; another day is ignored
          if (stored && typeof stored === "object" && stored.day === day && typeof stored.used === "number" && Number.isFinite(stored.used) && stored.used > 0) {
            used += Math.floor(stored.used);
          }
        })
        .catch((e) => console.debug("[fedo] picture budget not readable, counting from here", e))
        .then(() => {
          loaded = true;
          if (dirty) scheduleSave();
        })
    : Promise.resolve();

  return {
    take(pictures) {
      if (!positiveInt(pictures)) return false;
      roll();
      if (used + pictures > o.perDay) {
        const t = now();
        if (t - dayNoteAt >= DAY_NOTE_EVERY_MS) {
          dayNoteAt = t;
          console.debug("[fedo] picture budget used up for today");
        }
        return false;
      }
      refill();
      // all or nothing: a refused request takes nothing
      if (!has(pictures)) return false;
      tokens = Math.max(0, tokens - pictures);
      used += pictures;
      scheduleSave();
      return true;
    },
    takeByHand(pictures) {
      if (!positiveInt(pictures)) return false;
      refill();
      if (!has(pictures)) return false;
      tokens = Math.max(0, tokens - pictures);
      return true;
    },
    snapshot,
    ready,
  };
}
