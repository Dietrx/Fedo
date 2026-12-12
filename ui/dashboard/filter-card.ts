/**
 * The dashboard card "Content filter": the reader's own filter for their own screen. One switch per category the reader can
 * switch on in this build (contracts/types.ts FILTER_KEYS_LIVE), plus the existing switch for possible scam links (`UiPrefs.hideScam`,
 * the same switch as in the popup: one source of truth), each with how many logged posts matched it in the dashboard's time window.
 * The switches are written into the existing prefs value (`UiPrefs.filters`, read back only through `filtersOf`); every open page
 * hears the change through the listener it already has. Nothing here covers a post: ui/filter-cover.ts does that on the page.
 * The section starts hidden in dashboard.html and is shown after the first draw; with `CONTENT_FILTER` false it stays hidden.
 * The card carries its own small style block, scoped by `#filterCard`; dashboard.html gets no CSS for it.
 */
import { CONTENT_FILTER, FILTER_CLOUD_KEYS, FILTER_KEYS, FILTER_KEYS_LIVE, filtersOf, type FilterKey, type FilterPrefs } from "@contracts";
import { send } from "@contracts/messages";
import { loadPrefs, onStorageChange, savePrefs, type UiPrefs } from "../prefs";
import type { LogEntry } from "../log";
import { esc } from "../html";
import { resolveLang, t, type Lang, type StrKey } from "../i18n";

// ── pure: what the card shows ───────────────────────────────────────────────────────────

/** One row of the card: a content-filter category, or the existing scam-link switch. */
export type FilterRow = FilterKey | "links";
/** The card's order. A category row is drawn only while it is live; the links row always. */
const ROWS: readonly FilterRow[] = ["politics", "conflict", "links", "sexual", "violence"];

/**
 * Per row: how many of these log entries matched it. A category counts the entries whose `filter` names it (whether or not the
 * switch was on); links counts the posts covered for a possible scam link, the same rule as the dashboard's tile. Entries logged
 * before the field existed count as zero.
 */
export function filterCounts(log: readonly LogEntry[]): Record<FilterRow, number> {
  const out = { links: 0 } as Record<FilterRow, number>;
  for (const key of FILTER_KEYS) out[key] = 0;
  for (const e of log) {
    const matched = Array.isArray(e.filter) ? e.filter : [];
    for (const key of FILTER_KEYS) if (matched.includes(key)) out[key]++;
    if (e.link?.action === "block" && e.link.kind === "scam") out.links++;
  }
  return out;
}

export interface FilterCardState {
  /** the reader's switches as `filtersOf` read them (only live keys can be in it) */
  filters: FilterPrefs;
  hideScam: boolean;
  mode: "local" | "cloud";
  counts: Record<FilterRow, number>;
}

const labelOf = (lang: Lang, row: FilterRow) => t(lang, `filter.cat.${row}` as StrKey);

/** Scoped by the section's id; nothing wider than the card at 360 px (the text column shrinks, the switch keeps its size). */
const CSS = [
  "#filterCard p { margin: 8px 0 0; max-width: 680px; }",
  "#filterCard .filter-rows { list-style: none; margin: 12px 0 0; padding: 0; }",
  "#filterCard .filter-rows li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; align-items: center; padding: 10px 0; border-top: 1px solid var(--hairline); }",
  "#filterCard .filter-rows li:last-child { border-bottom: 1px solid var(--hairline); }",
  "#filterCard .filter-rows li > b, #filterCard .filter-rows li > .sub { grid-column: 1; display: block; min-width: 0; overflow-wrap: anywhere; }",
  "#filterCard .filter-rows li > b { font-weight: 600; }",
  "#filterCard .filter-rows .sw { grid-column: 2; grid-row: 1 / span 3; }",
  "#filterCard .sw input:focus-visible + span { outline: 2px solid var(--focus); outline-offset: 2px; }",
].join("\n");

/**
 * The card's inner html. Every text goes through `t` and `esc`. `live` is a parameter so the tests can draw the five-row card
 * while the build shows three rows. The note on Local / Cloud only appears while a cloud category is live and on.
 */
export function filterCardHtml(lang: Lang, s: FilterCardState, live: readonly FilterKey[] = FILTER_KEYS_LIVE): string {
  const rows = ROWS.filter((row) => row === "links" || live.includes(row)).map((row) => {
    const name = labelOf(lang, row);
    const on = row === "links" ? s.hideScam !== false : s.filters[row] === true;
    const n = s.counts[row] ?? 0;
    const count = t(lang, "filter.count", { n, posts: t(lang, n === 1 ? "dash.post" : "dash.posts") });
    return `<li data-row="${row}"><b>${esc(name)}</b><span class="sub">${esc(t(lang, `filter.hint.${row}` as StrKey))}</span>`
      + `<span class="sub" data-count>${esc(count)}</span>`
      + `<label class="sw"><input type="checkbox" data-filter="${row}" aria-label="${esc(t(lang, "filter.switch", { what: name }))}"${on ? " checked" : ""}><span></span></label></li>`;
  }).join("");
  const cloudOn = FILTER_CLOUD_KEYS.filter((key) => live.includes(key) && s.filters[key] === true);
  const cloud = cloudOn.length
    ? `<p class="sub" data-cloud>${esc(t(lang, s.mode === "cloud" ? "filter.cloud.ahead" : "filter.cloud.local", { what: cloudOn.map((key) => labelOf(lang, key)).join(", ") }))}</p>`
    : "";
  return `<style>${CSS}</style>`
    + `<h2 class="micro" id="filterHeading">${esc(t(lang, "filter.title"))}</h2>`
    + `<p class="sub">${esc(t(lang, "filter.lead"))}</p>`
    + `<ul class="filter-rows">${rows}</ul>`
    + cloud
    + `<p class="sub">${esc(t(lang, "filter.where"))}</p>`
    + `<p class="sub">${esc(t(lang, "filter.countNote"))}</p>`
    + `<p class="sub">${esc(t(lang, "filter.unmeasured"))}</p>`;
}

// ── the card on the page ────────────────────────────────────────────────────────────────

export interface FilterCardDeps {
  load(): Promise<UiPrefs>;
  save(patch: Partial<UiPrefs>): Promise<UiPrefs>;
  watch(cb: (c: { prefs?: UiPrefs; settings?: Record<string, unknown> }) => void): () => void;
  mode(): Promise<"local" | "cloud">;
}

const realDeps: FilterCardDeps = {
  load: loadPrefs,
  save: savePrefs,
  watch: (cb) => onStorageChange(cb),
  async mode() {
    // any failure (no background, no extension context) reads as Local, the default
    try {
      if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) return "local";
      const settings = await send({ type: "fedo/getSettings" });
      return settings?.mode === "cloud" ? "cloud" : "local";
    } catch {
      return "local";
    }
  },
};

/**
 * Wires the card into `root` (the hidden section `#filterCard`). `render(lang, log)` is called by the dashboard on every redraw
 * with its language and the log of its time window. Without `root`, or with the kill switch off, nothing happens and the
 * section stays hidden.
 */
export function initFilterCard(root: HTMLElement | null, deps: FilterCardDeps = realDeps): { render(lang: Lang, log: readonly LogEntry[]): void } {
  if (!root || !CONTENT_FILTER) return { render() {} };
  let prefs: UiPrefs | undefined;
  let mode: "local" | "cloud" = "local";
  let lang: Lang | undefined;
  let log: readonly LogEntry[] = [];
  let loaded = false, modeSeen = false, scrolled = false;
  /** the html last drawn: the same html is not drawn again (a redraw would take the keyboard focus and a screen reader's place) */
  let drawn = "";
  /** every save of this card runs on this one chain; `last` = what the previous save returned, while saves are still queued */
  let queue: Promise<void> = Promise.resolve();
  let pending = 0;
  let last: UiPrefs | undefined;

  function draw(): void {
    if (!loaded || !prefs) return;
    // before the dashboard's first render() the card follows the stored language choice, as the dashboard does
    const l = lang ?? resolveLang(prefs.lang, typeof navigator !== "undefined" ? navigator.language : undefined);
    const html = filterCardHtml(l, { filters: filtersOf(prefs), hideScam: prefs.hideScam !== false, mode, counts: filterCounts(log) });
    if (html !== drawn) {
      const active = root!.ownerDocument?.activeElement;
      const focused = active && root!.contains(active) ? active.getAttribute("data-filter") : null;
      drawn = html;
      root!.innerHTML = html;
      root!.querySelectorAll<HTMLInputElement>("input[data-filter]").forEach((input) => {
        input.addEventListener("change", () => toggle(input.getAttribute("data-filter") as FilterRow, input.checked === true));
      });
      if (focused) {
        try { root!.querySelector<HTMLInputElement>(`input[data-filter="${focused}"]`)?.focus({ preventScroll: true }); } catch { /* the focus stays where it is */ }
      }
    }
    root!.hidden = false;
    if (!scrolled) {
      scrolled = true;
      // the popup's link lands here; the section was hidden while the browser handled the hash
      try { if (typeof location !== "undefined" && location.hash === "#filterCard") root!.scrollIntoView({ block: "start" }); } catch { /* no scroll */ }
    }
  }

  function toggle(row: FilterRow, checked: boolean): void {
    pending++;
    queue = queue.then(async () => {
      const current = last ?? prefs ?? (await deps.load());
      // `filtersOf` keeps only live keys, so a stored switch of a dark category is dropped on the next save and cannot wake up later by itself
      const patch: Partial<UiPrefs> = row === "links" ? { hideScam: checked } : { filters: { ...filtersOf(current), [row]: checked } };
      last = await deps.save(patch);
      prefs = last;
    }).catch((e) => {
      console.error("[fedo:dashboard] content filter not saved", e instanceof Error ? e.message : String(e));
      drawn = ""; // the switch on screen goes back to the stored state
    }).finally(() => {
      if (--pending > 0) return;
      last = undefined;
      draw();
    });
  }

  deps.watch((c) => {
    if (c.prefs) prefs = c.prefs;
    if (c.settings) { modeSeen = true; mode = c.settings.mode === "cloud" ? "cloud" : "local"; }
    if ((c.prefs || c.settings) && pending === 0) draw();
  });
  Promise.all([deps.load(), deps.mode()]).then(([p, m]) => {
    prefs ??= p;
    if (!modeSeen) mode = m;
    loaded = true;
    draw();
  }).catch((e) => console.error("[fedo:dashboard] content filter card", e instanceof Error ? e.message : String(e)));

  return {
    render(nextLang: Lang, nextLog: readonly LogEntry[]) {
      lang = nextLang;
      log = nextLog;
      draw();
    },
  };
}
