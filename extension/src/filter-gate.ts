/**
 * GLUE: the glue's part of the reader's content filter (the dashboard card; the switches are `UiPrefs.filters`, read
 * through `filtersOf` from @contracts). The ui decides what is covered (ui/filter-cover.ts); here only the timing:
 *   - When a found post is shown at once (`coversEarly`): its own words already match a category the reader switched on
 *     (ai/content-filter.ts `localFilterHits`, instant). Like a scam link, the post on X is shown as "pending" at once, so its
 *     cover is there before it scrolls into view (seen-gate.ts `startPlan`, "wait-shown").
 *   - When posts are asked for ahead of the screen (`aheadWanted`, `createReaderGate`): a category whose full check is the
 *     cloud model's reading (FILTER_CLOUD_KEYS) is on, in Cloud mode, on X. Then waiting posts go through a second seen gate
 *     with a much larger margin, so their answer, and their cover, can be there before the reader gets to them.
 * What analysing ahead cannot do: a post that is already on screen when its answer arrives is not covered (ui/filter-cover.ts
 * spares it), the first posts after opening a page included.
 * Pure: no chrome.*, no DOM. seen-gate.ts is not changed: while no cloud category is on, the facade hands every call to the
 * normal gate exactly as before (filter-gate.test.ts).
 */
import { FILTER_CLOUD_KEYS, type FilterHit, type FilterPrefs, type Platform } from "@contracts";
import type { SeenGate } from "./seen-gate";

/** Kill switch for analysing ahead: false = only the normal gate, whatever the reader switched on. */
export const AHEAD_ON: boolean = true;
/** how long a post must stay within the ahead margin before it is asked for */
export const AHEAD_DWELL_MS = 150;
/**
 * "ahead": on screen, or up to 2000 px below it, about two screens (the normal gate: 300 px, seen-gate.ts SEEN_MARGIN).
 * UNVERIFIED that this is early enough: a request takes up to 3 s.
 */
export const AHEAD_MARGIN = "0px 0px 2000px 0px";

/**
 * A found post is shown at once: its own words match a category the reader switched on. X only: the only feed where a filter
 * cover may lie tonight; news pages start at once anyway.
 */
export const coversEarly = (hits: readonly FilterHit[] | undefined, f: FilterPrefs, platform: Platform): boolean =>
  platform === "x" && !!hits?.some((h) => f[h.key] === true);

/** Waiting posts are asked for ahead of the screen: Cloud mode, X, and a category whose full check is the cloud model's reading is on. */
export const aheadWanted = (f: FilterPrefs, cloud: boolean, platform: Platform | null): boolean =>
  AHEAD_ON && cloud && platform === "x" && FILTER_CLOUD_KEYS.some((k) => f[k] === true);

/** the keys that are exactly true, in a fixed order (a missing key and `false` are both off) */
const switchedOn = (f: FilterPrefs): string =>
  (Object.keys(f) as (keyof FilterPrefs)[])
    .filter((k) => f[k] === true)
    .sort()
    .join(" ");

/** The same switches: the same set of keys that are true. */
export const sameFilters = (a: FilterPrefs, b: FilterPrefs): boolean => switchedOn(a) === switchedOn(b);

/**
 * One seen gate for content.ts, made of two: `normal` (seen-gate.ts, near the screen) and `ahead` (far below it). Each wait
 * goes to the gate `useAhead()` names at that moment and is dropped from the other one, so a post waits in one gate only and
 * moves when the reader's switches or the mode changed. While `useAhead()` is false the normal gate gets exactly the calls
 * it got before; the ahead gate never waits (and so never creates its observer).
 */
export function createReaderGate(normal: SeenGate, ahead: SeenGate, useAhead: () => boolean): SeenGate {
  return {
    wait(id, anchor, run) {
      const [to, other] = useAhead() ? [ahead, normal] : [normal, ahead];
      other.drop(id);
      to.wait(id, anchor, run);
    },
    drop(id) {
      normal.drop(id);
      ahead.drop(id);
    },
    stop() {
      normal.stop();
      ahead.stop();
    },
    size: () => normal.size() + ahead.size(),
  };
}
