/**
 * UI-owned preferences and counters, kept in chrome.storage.local under our own keys.
 * No contract change needed: the popup and the overlay share them without going through the background.
 * Everything is guarded so the playground (no `chrome`) still works.
 */
import type { AnyGroup } from "./theme";
import type { ThemePref } from "./theme";
import { ESTIMATE_BADGE_DEFAULT, type FilterPrefs, type LangPref } from "@contracts";

export { ESTIMATE_BADGE_DEFAULT } from "@contracts";

export type Layout = "hud" | "strip" | "buddy" | "focus";
export interface UiPrefs {
  theme: ThemePref;
  colorBlind: boolean;
  /** round 1's switch, kept because saved prefs carry it: `false` still means "off" while no `slopMode` is stored (see `slopModeOf`) */
  slopCover: boolean;
  /**
   * "strip": a line under each post (plus the pill at the top, see `topPill`) · "buddy": a quiet companion bottom-right · "focus": a full-height
   * panel on the right · "hud": the card alone, one fixed panel top-right that follows the post in view: only forced by the playground and
   * tests, and read from old saved prefs as strip + pinned (see `withDefaults`)
   */
  layout: Layout;
  /** "auto" = the browser's language if Fedo speaks it (else English), or a fixed language from contracts/locales.ts */
  lang: LangPref;
  /** collapse posts with a possible scam link behind one bar (one click shows the post again). Off = the same bar as a hint, nothing hidden. */
  hideScam: boolean;
  /** The reader's content filter: which categories cover a matching post (dashboard card). Not stored = all off. Read it through `filtersOf()` from @contracts, never directly. */
  filters?: FilterPrefs;
  /** marks in the post's own text: "always" = on every analysed post · "open" = only while its result is open · "off" */
  marks: "always" | "open" | "off";
  /**
   * posts that follow a mass-content pattern: "off" = nothing · "label" = a chip on the post · "collapse" = the chip, and a cover on a
   * post whose pattern comes with a link push. Not stored = see `slopModeOf`.
   */
  slopMode?: "off" | "label" | "collapse";
  /**
   * the experimental "AI?" badge on pictures (an estimate, two looks). 2026-12-09: the reader's switch is gone; `withDefaults` makes
   * it false whatever is stored, and the next save writes false. The field stays so the unreachable badge code and its tests compile.
   */
  aiEstimateBadge: boolean;
  /**
   * "Always show the full result line" (layout "strip"). Off (default): a post's result rests as a small chip and the full line
   * shows while the pointer is on the chip or on the unfolded line (never merely on the post), while the chip has the keyboard
   * focus, after a press on the chip, and while its details are open.
   * On: the full line always (for a demo that shows everything at once). Not stored = off.
   */
  fullLine?: boolean;
  /**
   * The reader's last choice on the top-right card, also the card under the pill at the top (layout "hud"; "strip" with that card
   * pinned, or on a page with a whole-page item such as a news article while the pill is switched off): true = folded to its header
   * and one summary line. Written by the card's fold button, no popup switch. Not stored = folded.
   */
  hudFolded?: boolean;
  /** The reader's last choice on the "focus" panel: true = collapsed into the buddy's orb. Written by its collapse button and the orb. Not stored = open. */
  focusFolded?: boolean;
  /** Contra at the top right (layout strip): a small fixed pill that shows the post in view. Popup switch. Not stored = on. */
  topPill?: boolean;
  /** the Contra card under that pill is pinned and follows the post in view; written by the pill, its × and Esc. Not stored = not pinned. */
  topPinned?: boolean;
  /** the one-time line inside that card was dismissed. Not stored = shown when the card is pinned. */
  topTipSeen?: boolean;
  /** the panda buddy (ui/panda.ts) that peeks over that card: the dashboard's "Panda-Buddy" switch. Not stored = off. */
  pandaBuddy?: boolean;
}
export interface Stats { analyzed: number; withSignals: number; byGroup: Record<AnyGroup, number> }

/** "strip" is the default: the only layout where every post shows that it was analysed. Saved prefs still win (loadPrefs). */
export const DEFAULT_PREFS: UiPrefs = {
  theme: "system", colorBlind: false, slopCover: true, layout: "strip", lang: "auto", hideScam: true, marks: "always", aiEstimateBadge: ESTIMATE_BADGE_DEFAULT,
  fullLine: false,
};
/** The slop mode that counts: the stored one; without it round 1's switch (off stays off), else "collapse" (label, and a cover for link pushers). */
export const slopModeOf = (p: Pick<UiPrefs, "slopMode" | "slopCover">): "off" | "label" | "collapse" => p.slopMode ?? (p.slopCover === false ? "off" : "collapse");
/** Stored prefs over the defaults; a stored "AI?" switch is ignored (always false). */
const withDefaults = (raw: Partial<UiPrefs> | undefined): UiPrefs => {
  const p = { ...DEFAULT_PREFS, ...raw };
  p.aiEstimateBadge = false; // 2026-12-09: the reader's switch is gone. A stored value is ignored; the next save writes false. The field stays so the unreachable badge code and its tests compile.
  // the old "Top right" layout is the strip with the card under the pill pinned (2026-12-09); savePrefs writes the new form back
  if (p.layout === "hud") { p.layout = "strip"; if (p.topPinned === undefined) p.topPinned = true; }
  return p;
};
export const EMPTY_STATS: Stats = { analyzed: 0, withSignals: 0, byGroup: { political: 0, rhetoric: 0, credibility: 0, synthetic: 0, other: 0 } };

const PREFS_KEY = "fedo.ui.prefs";
const STATS_KEY = "fedo.ui.stats";

const storage = () => (typeof chrome !== "undefined" && chrome.storage?.local ? chrome.storage.local : null);

export async function loadPrefs(): Promise<UiPrefs> {
  const s = storage();
  if (!s) return DEFAULT_PREFS;
  const got = await s.get(PREFS_KEY);
  return withDefaults(got[PREFS_KEY] as Partial<UiPrefs> | undefined);
}
export async function savePrefs(patch: Partial<UiPrefs>): Promise<UiPrefs> {
  const next = { ...(await loadPrefs()), ...patch };
  await storage()?.set({ [PREFS_KEY]: next });
  return next;
}

export async function loadStats(): Promise<Stats> {
  const s = storage();
  if (!s) return EMPTY_STATS;
  const got = await s.get(STATS_KEY);
  const raw = got[STATS_KEY] as Partial<Stats> | undefined;
  return { ...EMPTY_STATS, ...raw, byGroup: { ...EMPTY_STATS.byGroup, ...raw?.byGroup } };
}
export async function bumpStats(withSignals: boolean, group?: AnyGroup): Promise<void> {
  const s = storage();
  if (!s) return;
  const cur = await loadStats();
  cur.analyzed++;
  if (withSignals) cur.withSignals++;
  if (group) cur.byGroup[group] = (cur.byGroup[group] ?? 0) + 1;
  await s.set({ [STATS_KEY]: cur });
}
export async function resetStats(): Promise<void> {
  await storage()?.set({ [STATS_KEY]: EMPTY_STATS });
}

/**
 * Subscribe to changes of our prefs, our stats, and the background's `settings` key (enabled / minScore).
 * Returns an unsubscribe function.
 */
export function onStorageChange(cb: (change: { prefs?: UiPrefs; stats?: Stats; settings?: Record<string, unknown> }) => void): () => void {
  const s = storage();
  if (!s || !chrome.storage.onChanged) return () => {};
  const handler = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== "local") return;
    const out: Parameters<typeof cb>[0] = {};
    if (changes[PREFS_KEY]) out.prefs = withDefaults(changes[PREFS_KEY].newValue as Partial<UiPrefs> | undefined);
    if (changes[STATS_KEY]) out.stats = changes[STATS_KEY].newValue as Stats;
    if (changes["settings"]) out.settings = changes["settings"].newValue as Record<string, unknown>;
    if (Object.keys(out).length) cb(out);
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}
