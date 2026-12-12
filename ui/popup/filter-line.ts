/**
 * The popup's quiet line for the reader's content filter, under the page line: "2 content filters on · 5 covered on this page".
 * Pure (no DOM): popup.ts puts the text into a link that opens the dashboard at the card. No switch on = no line ('').
 */
import { FILTER_KEYS, type FilterPrefs } from "@contracts";
import { t, type Lang } from "../i18n";

/**
 * `filters` = what `filtersOf` returned for the stored prefs (so only live keys can be in it); `page` = the tab's counts, when
 * the tab answered. The covered part only appears when the page reports at least one post covered by the filter.
 */
export function filterLine(lang: Lang, filters: FilterPrefs, page?: { filtered?: number }): string {
  const n = FILTER_KEYS.filter((key) => filters[key] === true).length;
  if (n === 0) return "";
  const base = n === 1 ? t(lang, "filter.popup.one") : t(lang, "filter.popup.many", { n });
  const m = page?.filtered;
  return typeof m === "number" && Number.isFinite(m) && m > 0 ? `${base} ${t(lang, "filter.popup.covered", { m })}` : base;
}
