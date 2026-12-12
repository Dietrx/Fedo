/**
 * The dashboard's Panda-Buddy card (ui/panda.ts): one switch, written to UiPrefs.pandaBuddy (not stored = off); open X and news
 * tabs follow it through their storage listener, no reload. The card's picture is the panda's head as it peeks over the Contra
 * card. A muted line (#pandaNeeds) says what the panda needs while it is switched on but cannot show (layout Buddy or Focus, or
 * "Contra at the top right" switched off). Its own file, like filter-card.ts: dashboard.ts adds one import and one call.
 * Saves run on one chain; while one is on its way, a storage echo never flips the switch back (ui/index.ts foldWrites,
 * filter-card.ts pending). The static texts live in dashboard.html (data-i18n, translated by the dashboard's applyI18n).
 * PANDA_ON = false: the card stays hidden and nothing is read.
 */
import { loadPrefs, onStorageChange, savePrefs, type UiPrefs } from "../prefs";
import { PANDA_HEAD_SVG, PANDA_ON, pandaArtCss } from "../panda";

export interface PandaCardDeps {
  load(): Promise<UiPrefs>;
  save(patch: Partial<UiPrefs>): Promise<UiPrefs>;
  watch(cb: (c: { prefs?: UiPrefs }) => void): () => void;
}
const realDeps: PandaCardDeps = { load: loadPrefs, save: savePrefs, watch: (cb) => onStorageChange(cb) };

/** The panda can show only on the card under the pill: layout "Under each post" and "Contra at the top right" on. */
export const pandaCanShow = (p: Pick<UiPrefs, "layout" | "topPill">): boolean => p.layout === "strip" && p.topPill !== false;

/** Wires #pandaCard (`root`). Without `root`, or with PANDA_ON false, nothing is read. */
export function initPandaCard(root: HTMLElement | null, deps: PandaCardDeps = realDeps): void {
  if (!root) return;
  if (!PANDA_ON) { root.hidden = true; return; }
  const input = root.querySelector<HTMLInputElement>("#pandaBuddy");
  if (!input) return;
  const needs = root.querySelector<HTMLElement>("#pandaNeeds");
  const art = root.querySelector<HTMLElement>("#pandaArt");
  const doc = root.ownerDocument;
  if (art) {
    // the head as drawn (half-closed lids; without the overlay's tilt and brow turn), no motion on this page, coloured from the dashboard's theme tokens
    art.innerHTML = PANDA_HEAD_SVG;
    doc.head?.appendChild(Object.assign(doc.createElement("style"), { textContent: pandaArtCss(".panda-art", '[data-theme^="dark"] .panda-art') }));
  }
  let prefs: UiPrefs | undefined;
  /** saves of this card still on their way to storage, and the chain they run on */
  let pending = 0;
  let queue: Promise<unknown> = Promise.resolve();
  /** Without prefs (every save failed before the first load answered) the switch shows off: not stored = off; the load's answer corrects it. */
  const show = () => {
    const on = prefs?.pandaBuddy === true;
    input.checked = on;
    if (needs) needs.hidden = !prefs || !on || pandaCanShow(prefs);
  };
  input.addEventListener("change", () => {
    const on = input.checked === true;
    pending++;
    queue = queue
      .then(() => deps.save({ pandaBuddy: on }))
      .then((p) => { prefs = p; }, (e) => { console.error("[fedo:dashboard] panda switch not saved", e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (--pending === 0) show(); });
  });
  deps.watch((c) => {
    if (!c.prefs) return;
    prefs = c.prefs;
    if (pending === 0) show();
  });
  deps.load().then((p) => { prefs ??= p; if (pending === 0) show(); }, (e) => console.error("[fedo:dashboard] panda card", e instanceof Error ? e.message : String(e)));
}
