/**
 * The ui side of the reader's own content filter (contracts/types.ts `CONTENT_FILTER`): which post is COVERED because it matches
 * a category the reader switched on in the dashboard, and the words on that cover. What a post MATCHES is decided elsewhere
 * (ai/content-filter.ts: the glue's early hits on the pending state, `result.filter` once done); this file never derives a match
 * from topics itself, and it reads the reader's switches only as the caller hands them over (`filtersOf(prefs)` in ui/index.ts).
 *
 * The rule in words (`decideFilter`): a post that matches a switched-on category, in a place where a cover may lie (an X post or a
 * news teaser card, never a whole page), that the reader has not opened and that is not under the cover of a possible scam link,
 * is covered on its first render, within FILTER_GRACE_MS of it, while it is off screen, or after the reader changed the switches.
 * A cover stays while the switches stay. A match that arrives later for a post the reader is looking at is never covered
 * afterwards ("spared"): a bar dropping onto a post being read is worse than a miss.
 *
 * The cover itself is the EXISTING cover box of ui/index.ts `syncBlock` (the same `fedo-block` host, layer key `cover:<id>`,
 * marker attribute, `hiddenIds` / `shownIds` and trusted-click Show button): this file decides when and gives it its words; it
 * makes no element and has no CSS.
 *
 * Known limit (keyboard and screen reader): the box lives in Contra's page layer, a child of <html>, so its Show button comes at
 * the END of the page's tab order; the post is not changed, so its own links and text stay reachable and a screen reader still
 * reads it. The cover is for the eye.
 */
import { FILTER_KEYS, validFilterHits, type FilterHit, type FilterKey, type FilterPrefs, type OverlayState } from "@contracts";
import { esc } from "./html";
import { t, type Lang, type StrKey } from "./i18n";
import { GLYPH } from "./theme";

// ── the rule (pure) ─────────────────────────────────────────────────────────────────────────────
/** A match that arrives this long after a post's first render, while the reader is looking at it, is not covered. */
export const FILTER_GRACE_MS = 400;
/** Where a filter cover may lie: an X post or a news teaser card. */
export const filterPlace = (itemId: string): boolean => itemId.startsWith("x:") || itemId.startsWith("web:c");

/** What the last decision for a post knew: the switches it was made with, whether they matched, whether a late match was spared, the first render. */
export interface FilterMemo { sig: string; matched: boolean; spared: boolean; first: number }
export interface FilterInput {
  hits: readonly FilterHit[];
  /** the reader's switches; undefined = not known yet (the saved prefs are still loading) */
  on: FilterPrefs | undefined;
  /** a place where a cover may lie, and no other cover is on the post */
  eligible: boolean;
  /** the reader chose to see this post (Show) */
  opened: boolean;
  /** the last decision covered the post */
  covered: boolean;
  onScreen: boolean;
  now: number;
  prev?: FilterMemo;
}
export interface FilterOutcome { keys: FilterKey[]; model: boolean; cover: boolean; memo: FilterMemo }

/** Covered or not, and which switched-on categories the post matches (in FILTER_KEYS order). See the header for the rule in words. */
export function decideFilter(i: FilterInput): FilterOutcome {
  const sig = i.on ? FILTER_KEYS.filter((k) => i.on![k] === true).join(",") : "?";
  const keys: FilterKey[] = i.on ? FILTER_KEYS.filter((k) => i.on![k] === true && i.hits.some((h) => h.key === k)) : [];
  const model = keys.some((k) => i.hits.find((h) => h.key === k)?.provider === "model");
  const first = i.prev?.first ?? i.now;
  const same = i.prev?.sig === sig;
  let spared = same ? i.prev!.spared : false;
  let cover = false;
  if (keys.length && i.eligible && !i.opened) {
    // it stays covered
    if (i.covered && same) cover = true;
    else if (spared) cover = false;
    // a match that arrives late for a post the reader is looking at: never covered afterwards
    else if (same && i.prev!.matched === false && i.onScreen && i.now - first > FILTER_GRACE_MS) spared = true;
    // first render, inside the grace time, off screen, or the reader changed the switches
    else cover = true;
  }
  return { keys, model, cover, memo: { sig, matched: keys.length > 0, spared, first } };
}

// ── page-session memory: module level, outside any overlay (like `hiddenIds` in ui/index.ts) ──────────────────────────────
/** hits of the last finished result per id · hits of the last pending state per id · the last decision per id · covered right now (id -> keys) */
const decided = new Map<string, FilterHit[]>();
const early = new Map<string, FilterHit[]>();
const memos = new Map<string, FilterMemo>();
const covered = new Map<string, FilterKey[]>();
const MEMORY = 3000;
/** Set a value; above MEMORY entries the oldest key goes (a long feed must not grow the page's memory without end). */
function remember<V>(map: Map<string, V>, id: string, value: V): void {
  map.delete(id);
  map.set(id, value);
  if (map.size > MEMORY) { const oldest = map.keys().next().value; if (oldest !== undefined) map.delete(oldest); }
}

/**
 * The hits that count now for this post. A finished result always wins over the early hits; an error state and a pending state
 * without the field keep what was known.
 */
export function filterHits(itemId: string, state: OverlayState): FilterHit[] {
  if (state.status === "done") {
    const hits = validFilterHits(state.result.filter);
    remember(decided, itemId, hits);
    return hits;
  }
  if (state.status === "pending" && state.filter !== undefined) remember(early, itemId, validFilterHits(state.filter));
  return decided.get(itemId) ?? early.get(itemId) ?? [];
}

// ── REVIEW 4 · timing counters for the morning report ──────────────────────────────────────────────────────
/** ahead = a cover was added while the post was not reported on screen · onScreen = a cover was added while it was · spared = a late match was not covered */
const aheadIds = new Set<string>();
const seenIds = new Set<string>();
const sparedIds = new Set<string>();
export const filterTiming = (): { ahead: number; onScreen: number; spared: number } => ({ ahead: aheadIds.size, onScreen: seenIds.size, spared: sparedIds.size });
/** Each id is counted at most once per Set; after every change one console line. */
function count(set: Set<string>, id: string): void {
  if (set.has(id)) return;
  set.add(id);
  try { console.debug("[fedo:ui] content filter timing", filterTiming()); } catch { /* no console */ }
}

/** The decision for one render of a post (ui/index.ts `syncBlock`): it reads and keeps the page-session memory. */
export function filterFor(
  itemId: string,
  state: OverlayState,
  ctx: { on: FilterPrefs | undefined; eligible: boolean; opened: boolean; scamCovers: boolean; onScreen: boolean; now?: number },
): { keys: FilterKey[]; model: boolean; cover: boolean } {
  const was = covered.has(itemId);
  const prev = memos.get(itemId);
  const out = decideFilter({
    hits: filterHits(itemId, state), on: ctx.on, eligible: ctx.eligible && !ctx.scamCovers, opened: ctx.opened,
    covered: was, onScreen: ctx.onScreen, now: ctx.now ?? Date.now(), prev,
  });
  remember(memos, itemId, out.memo);
  if (out.cover) {
    remember(covered, itemId, out.keys);
    if (!was) count(ctx.onScreen ? seenIds : aheadIds, itemId);
  } else covered.delete(itemId);
  if (out.memo.spared && !prev?.spared) count(sparedIds, itemId);
  return { keys: out.keys, model: out.model, cover: out.cover };
}
/** The post left the page: it no longer counts as covered (the memory of its matches and of the reader's Show stays for the page session). */
export const filterGone = (itemId: string): void => { covered.delete(itemId); };
/** Posts covered by the reader's filter right now (PageCounts.filtered). */
export const filterCoveredCount = (): number => covered.size;
export const isFilterCovered = (itemId: string): boolean => covered.has(itemId);
/** Forget everything (tests only). */
export function resetFilterMemory(): void {
  decided.clear(); early.clear(); memos.clear(); covered.clear();
  aheadIds.clear(); seenIds.clear(); sparedIds.clear();
}

// ── the words ─────────────────────────────────────────────────────────────────────────────────────
const names = (keys: readonly FilterKey[], lang: Lang) => keys.map((k) => t(lang, `filter.cat.${k}` as StrKey)).join(", ");
/** "Covered by your filter: Politics" as plain text: the cover's title, and all that Contra's fixed cards and the pill say about a covered post. */
export const filterCoverLine = (keys: readonly FilterKey[], lang: Lang): string => t(lang, "filter.cover", { what: names(keys, lang) });
/**
 * The filter cover's content: a neutral dot, "Covered by your filter: Politics", the button "Show" (a real <button>, no tabindex)
 * and one note that names who decided. The same classes as `blockHtml` in ui/index.ts, so the existing `.block` styles apply.
 */
export function filterCoverHtml(f: { keys: readonly FilterKey[]; model: boolean }, lang: Lang, cb: boolean): string {
  return `<span class="mk" data-group="other" aria-hidden="true">${cb ? GLYPH.other : ""}</span><span class="bt">${esc(filterCoverLine(f.keys, lang))}</span><button class="btn small" data-show>${esc(t(lang, "block.show"))}</button><p class="bn">${esc(t(lang, f.model ? "filter.note.model" : "filter.note.rules"))}</p>`;
}
/** The one extra line on a scam cover when the post also matches the reader's filter; "" without a match. */
export const filterAlsoHtml = (keys: readonly FilterKey[], lang: Lang): string => (keys.length ? `<p class="bn">${esc(t(lang, "filter.also", { what: names(keys, lang) }))}</p>` : "");
