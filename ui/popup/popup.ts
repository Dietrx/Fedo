/**
 * Extension popup. Two views in one page: MAIN (language, on/off, a live line for this page, four actions) and SETTINGS (behind the gear).
 * Settings (enabled, minScore) go through the background via @contracts/messages;
 * appearance and the readout counters are UI-owned (ui/prefs.ts, chrome.storage.local) and need no contract change.
 */
import { DEFAULT_FEATURES, featuresOf, filtersOf, PICTURE_BUDGET_KEY, SPEECH_BUDGET_KEY, type FeatureFlags, type FilterPrefs, type PageStatus, type PictureBudget, type SpeechBudget } from "@contracts";
import { send, sendTab, type PageCheckCode } from "@contracts/messages";
import { loadPrefs, loadStats, onStorageChange, resetStats, savePrefs, slopModeOf, type Stats, type UiPrefs } from "../prefs";
import { legendHtml } from "../mark";
import { GLYPH, GROUPS, resolveTheme, themeCss } from "../theme";
import { esc } from "../html";
import { applyI18n, browserLang, LANG_NAMES, LANGS, pctL, resolveLang, t, type Lang, type LangPref, type StrKey } from "../i18n";
import { checkOf, checkView } from "./check-view";
import { filterLine } from "./filter-line";

/**
 * The quiet line "Pictures checked today: 37 of 600". `stored` is what the background keeps under `PICTURE_BUDGET_KEY`
 * (nothing before its first write, another day's record after midnight: both read as 0). At the ceiling the line says what stops.
 */
export function budgetLine(stored: unknown, today: string, lang: Lang): string {
  const b: Partial<PictureBudget> = stored && typeof stored === "object" ? (stored as Partial<PictureBudget>) : {};
  const max = typeof b.limit === "number" && Number.isFinite(b.limit) && b.limit > 0 ? Math.floor(b.limit) : 600;
  const n = b.day === today && typeof b.used === "number" && Number.isFinite(b.used) && b.used > 0 ? Math.floor(b.used) : 0;
  return n >= max ? t(lang, "popup.pictures.full", { max }) : t(lang, "popup.pictures", { n, max });
}
/**
 * The quiet line "Video speech heard today: 12 of 60 min". `stored` is what the background keeps under `SPEECH_BUDGET_KEY`.
 * Nothing stored (no video was heard in Cloud mode yet): no line at all. Another day's record reads as 0. Whole minutes,
 * rounded down. At the ceiling (the background writes `usedSec` = `limitSec` once a piece no longer fits) the line says what stops.
 */
export function speechLine(stored: unknown, today: string, lang: Lang): string {
  if (!stored || typeof stored !== "object") return "";
  const b = stored as Partial<SpeechBudget>;
  const limitSec = typeof b.limitSec === "number" && Number.isFinite(b.limitSec) && b.limitSec > 0 ? b.limitSec : 60 * 60;
  const usedSec = b.day === today && typeof b.usedSec === "number" && Number.isFinite(b.usedSec) && b.usedSec > 0 ? b.usedSec : 0;
  const max = Math.floor(limitSec / 60);
  return usedSec >= limitSec ? t(lang, "popup.speech.full", { max }) : t(lang, "popup.speech", { n: Math.floor(usedSec / 60), max });
}
/** The local calendar day as the background writes it ("2026-12-08"). */
export const localDay = (d = new Date()): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
document.head.appendChild(Object.assign(document.createElement("style"), { textContent: themeCss(":root") }));

// Every text follows the "Language" choice (default: the browser's language if Fedo speaks it, else English).
let lang: Lang = browserLang();
let lastStats: Stats | undefined;
let lastMinScore: number | undefined;
const langSelect = $<HTMLSelectElement>("lang");
/** The built-in news sites, as shown next to the switch. ui/ cannot import the scraper's list (scraper/platforms/news-hosts.json): keep both in step. */
const NEWS_SITES_TEXT = "www.thesun.co.uk";
function applyLang(pref: LangPref) {
  lang = resolveLang(pref, navigator.language);
  document.documentElement.lang = lang;
  applyI18n(document, lang);
  langSelect.innerHTML = [`<option value="auto">${esc(t(lang, "lang.auto", { name: LANG_NAMES[browserLang()] }))}</option>`,
    ...LANGS.map((l) => `<option value="${l}" lang="${l}">${esc(LANG_NAMES[l])}</option>`)].join("");
  langSelect.value = pref;
  renderLegend();
  renderBudget();
  $("newsSitesSub").textContent = t(lang, "popup.newsSitesSub", { sites: NEWS_SITES_TEXT });
  renderPageLine();
  if (lastStats) renderStats(lastStats);
  if (lastMinScore !== undefined) renderThreshold(lastMinScore);
}
langSelect.addEventListener("change", async () => { const p = await savePrefs({ lang: langSelect.value as LangPref }); applyLang(p.lang); });

const systemDark = () => matchMedia("(prefers-color-scheme: dark)").matches;

// ── Contra round 2: marks, slop mode, the experimental "AI?" badge, pictures checked today ──
/** Select the option with this `value` attribute; a single select drops the other choice by itself. */
function choose(sel: HTMLSelectElement, value: string) {
  const option = [...sel.querySelectorAll("option")].find((o) => o.getAttribute("value") === value);
  if (option) option.selected = true;
}
const chosen = (sel: HTMLSelectElement): string => [...sel.querySelectorAll("option")].find((o) => o.selected)?.getAttribute("value") ?? sel.value;
let marksNow: UiPrefs["marks"] = "always";
/** the reader's layout: decides where the page check says the details are. undefined until the prefs are read: no result is worded before */
let layoutNow: UiPrefs["layout"] | undefined;
/** Contra at the top right (UiPrefs.topPill): the page check's details line names it on an article */
let topPillNow = true;
/** Three samples that look like the marks. Hidden, not removed, when marks are off: the settings below it do not jump. */
function renderLegend() {
  const el = $("marksLegend");
  const theme = document.documentElement.dataset.theme ?? "light";
  el.innerHTML = legendHtml(lang, theme.startsWith("dark"), theme.endsWith("-cb"));
  el.classList.toggle("away", marksNow === "off");
  if (marksNow === "off") el.setAttribute("aria-hidden", "true"); else el.removeAttribute("aria-hidden");
}
/** Cloud or Local, as the background last said. The "AI?" badge, the picture count and the speech count only exist in Cloud mode. */
let modeNow: "local" | "cloud" = "local";
let budget: unknown;
let speech: unknown;
function renderBudget() {
  const lines: [string, string][] = [
    ["picturesToday", modeNow === "cloud" ? budgetLine(budget, localDay(), lang) : ""],
    ["speechToday", modeNow === "cloud" ? speechLine(speech, localDay(), lang) : ""],
  ];
  for (const [id, text] of lines) {
    const el = $(id);
    if (el.textContent !== text) el.textContent = text; // a status region: only a real change is announced
  }
}
function setMode(mode: unknown) {
  modeNow = mode === "cloud" ? "cloud" : "local";
  renderBudget();
}
async function loadBudget() {
  try {
    // before the background wrote it once the key is missing: that reads as 0 (pictures) or as no line (speech)
    const got = await chrome.storage.local.get([PICTURE_BUDGET_KEY, SPEECH_BUDGET_KEY]);
    budget = got[PICTURE_BUDGET_KEY];
    speech = got[SPEECH_BUDGET_KEY];
  } catch (e) {
    console.debug("[fedo:popup] picture and speech count not readable:", e instanceof Error ? e.message : String(e));
  }
  renderBudget();
}
function applyTheme(p: UiPrefs) {
  document.documentElement.dataset.theme = resolveTheme(p.theme, p.colorBlind, systemDark());
  $<HTMLInputElement>("colorBlind").checked = p.colorBlind;
  choose($<HTMLSelectElement>("marks"), p.marks ?? "always");
  choose($<HTMLSelectElement>("slopMode"), slopModeOf(p));
  marksNow = p.marks ?? "always";
  layoutNow = p.layout;
  topPillNow = p.topPill !== false;
  filtersNow = filtersOf(p); renderFilterLine();
  renderCheck();
  renderLegend();
  $<HTMLInputElement>("hideScam").checked = p.hideScam !== false; // default on, also for prefs saved before the switch existed
  $<HTMLInputElement>("fullLine").checked = p.fullLine === true; // default off: a result rests as a small chip
  $<HTMLInputElement>("topPill").checked = p.topPill !== false; // default on: Contra at the top right
  $<HTMLInputElement>("topPill").disabled = p.layout !== "strip"; // it only exists under "Under each post"
  $("topPillLine").classList.toggle("needs-strip", p.layout !== "strip"); // its label greys too; the hint beside it says why
  document.querySelectorAll<HTMLInputElement>('input[name="theme"]').forEach((r) => (r.checked = r.value === p.theme));
  document.querySelectorAll<HTMLInputElement>('input[name="layout"]').forEach((r) => (r.checked = r.value === p.layout));
}

const LABEL = (g: (typeof GROUPS)[number]) => t(lang, `group.${g}` as StrKey);
function renderStats(s: Stats) {
  lastStats = s;
  $("analyzed").textContent = String(s.analyzed);
  $("withSignals").textContent = String(s.withSignals);
  $("ratio").textContent = t(lang, "popup.ofFeed", { pct: pctL(s.analyzed ? s.withSignals / s.analyzed : 0, lang) });
  const total = GROUPS.reduce((n, g) => n + s.byGroup[g], 0);
  $("dist").innerHTML = GROUPS.filter((g) => s.byGroup[g] > 0)
    .map((g) => `<i data-group="${g}" style="width:${(s.byGroup[g] / total) * 100}%" title="${esc(LABEL(g))} ${s.byGroup[g]}"></i>`).join("");
  $("legend").innerHTML = GROUPS.map((g) => `<span data-group="${g}"><i>${GLYPH[g]}</i>${esc(LABEL(g))} ${s.byGroup[g] ? `· ${s.byGroup[g]}` : ""}</span>`).join("");
}

const minScore = $<HTMLInputElement>("minScore");
function renderThreshold(v: number) {
  lastMinScore = v;
  // slider shows sensitivity: high sensitivity = low threshold
  minScore.value = String(1.2 - v);
  minScore.style.setProperty("--fill", `${((1.2 - v - 0.3) / 0.6) * 100}%`);
  $("threshold").textContent = t(lang, "popup.shows", { pct: pctL(v, lang) });
}

async function init() {
  const prefs = await loadPrefs();
  applyLang(prefs.lang);
  applyTheme(prefs);
  renderStats(await loadStats());
  document.body.classList.remove("loading");
  const settings = await send({ type: "fedo/getSettings" }); // needs the extension context
  $<HTMLInputElement>("enabled").checked = settings.enabled;
  setEnabled(settings.enabled);
  $<HTMLInputElement>("calmMode").checked = !!settings.calmMode;
  document.querySelectorAll<HTMLInputElement>('input[name="mode"]').forEach((r) => (r.checked = r.value === (settings.mode ?? "local")));
  setMode(settings.mode);
  await loadBudget();
  renderThreshold(settings.minScore);
  renderFeatures(featuresOf(settings));
}

// ── v0.3 feature switches: the background merges `settings` shallowly, so the FULL features object is always sent ──
let features: FeatureFlags = { ...DEFAULT_FEATURES };
const featureInputs = () => document.querySelectorAll<HTMLInputElement>("input[data-feature]");
function renderFeatures(f: FeatureFlags) {
  features = f;
  featureInputs().forEach((i) => (i.checked = !!f[i.dataset.feature as keyof FeatureFlags]));
}
featureInputs().forEach((i) => i.addEventListener("change", () => {
  features = { ...features, [i.dataset.feature as keyof FeatureFlags]: i.checked };
  send({ type: "fedo/setSettings", settings: { features } }).then((s) => renderFeatures(featuresOf(s))).catch((e) => console.error("[fedo:popup]", e));
}));

// ── the two views: gear and back only toggle `hidden` and move the focus to the first control of the shown view ──
const viewMain = $("viewMain"), viewSettings = $("viewSettings");
function showView(settingsOpen: boolean) {
  viewMain.hidden = settingsOpen;
  viewSettings.hidden = !settingsOpen;
  const shown = settingsOpen ? viewSettings : viewMain;
  shown.querySelector<HTMLElement>("select, button, input")?.focus();
}
$("openSettings").addEventListener("click", () => showView(true));
$("closeSettings").addEventListener("click", () => showView(false));
document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape" || viewSettings.hidden) return;
  ev.preventDefault(); // UNVERIFIED per browser: Escape may also close the whole popup before this runs
  showView(false);
});

// ── live line for THIS page: asks the active tab's content script once a second while the popup is open ──
type PageLine = PageStatus | "none" | "off";
let enabledNow = true;
let pageLine: PageLine | undefined;
/** the reader's content-filter switches as `filtersOf` reads them (only live keys); the quiet line under the page line follows them */
let filtersNow: FilterPrefs = {};
function renderFilterLine() {
  const text = filterLine(lang, filtersNow, typeof pageLine === "object" ? pageLine : undefined);
  $("filterLine").hidden = !text;
  const a = $("filterLink");
  if (a.textContent !== text) a.textContent = text;
  a.title = t(lang, "filter.popup.open");
}
let pagePath = "";
const pageLineEl = $("pageLine");
function pageLineText(p: PageLine): string {
  if (p === "off") return t(lang, "popup.page.off");
  if (p === "none") return t(lang, "popup.page.none");
  let line = t(lang, "popup.page.line", { n: p.analysed, m: p.withSignals });
  if (p.pending > 0) line += ` ${t(lang, "popup.page.pending", { p: p.pending })}`;
  // the posts the reader's own filter covered are said once, in the filter line under this one ("· 5 covered on this page")
  const h = Math.max(0, (p.hidden ?? 0) - (p.filtered ?? 0));
  if (h > 0) line += ` ${t(lang, "popup.page.hidden", { h })}`;
  return p.auto ? `${line}\n${t(lang, "popup.autoOn")}` : line;
}
function renderPageLine() {
  renderCheck(); // every answer of the tab and every language change re-render the run of "Check this page"
  renderFilterLine();
  if (pageLine === undefined) return;
  const text = pageLineText(pageLine);
  if (pageLineEl.textContent !== text) pageLineEl.textContent = text; // a status region: only a real change is announced
}
const count = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
let pageAsk = 0, pageBusy = false, pageAgain = false;
/** `force` (the click): when the tab is still answering an older ask, ask once more right after it */
async function refreshPageLine(force = false): Promise<void> {
  let next: PageLine, path: string;
  if (!enabledNow) { pageAsk++; next = "off"; path = "switched off, tab not asked"; }
  else {
    if (pageBusy) { if (force) pageAgain = true; return; } // the tab has not answered the last ask yet
    const ask = ++pageAsk;
    pageBusy = true;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id === undefined) throw new Error("no active tab id");
      const s = await sendTab(tab.id, { type: "fedo/pageStatus" });
      // `platform: null` = a content script answered, but no scraper runs on this page
      if (!s || typeof s !== "object" || !s.platform) { next = "none"; path = "the tab answered: not active here"; }
      else { next = { ...s, analysed: count(s.analysed), withSignals: count(s.withSignals), pending: count(s.pending), hidden: count(s.hidden), filtered: count(s.filtered) }; path = `the tab answered (${s.platform})`; }
    } catch (e) {
      // no content script on this tab, a browser page, or a browser that does not deliver tab messages from the popup (UNVERIFIED: Comet, Firefox, Safari)
      next = "none"; path = `no answer from the tab (${e instanceof Error ? e.message : String(e)})`;
    } finally {
      pageBusy = false;
    }
    if (pageAgain) { pageAgain = false; return refreshPageLine(); } // this answer is older than the click
    if (ask !== pageAsk) return; // switched off while the tab was answering
  }
  if (path !== pagePath) { pagePath = path; console.debug("[fedo:popup] page line:", path); }
  if (clickStarted) settleClick(next); // every answer that gets here after the click was asked after the tab acknowledged it
  pageLine = next;
  renderPageLine();
}
function setEnabled(on: boolean) { enabledNow = on; void refreshPageLine(); }
// every second: the countdown ticks from this popup's own clock (also while the tab is slow), then the tab is asked
const pageTimer = setInterval(() => { renderCheck(); void refreshPageLine(); }, 1000);
for (const ev of ["pagehide", "unload"]) window.addEventListener(ev, () => clearInterval(pageTimer));

// "Check this page": runs Fedo once on the active tab, on click only; says why when it could not.
const REASON: Record<PageCheckCode, StrKey> = {
  "no-page": "popup.reason.no-page", off: "popup.reason.off", "feature-off": "popup.reason.feature-off", "not-started": "popup.notStarted", error: "popup.reason.error",
};
/** The background's `reason` is an English sentence: only its `code` is worded here. */
const reasonText = (code: PageCheckCode | undefined) => t(lang, (code && REASON[code]) || "popup.reason.error");
const checkBtn = $<HTMLButtonElement>("checkPage"), checkMsg = $("checkMsg"), checkCount = $("checkCount");
/** what the click itself has to say (starting, why it failed); it wins over a run the tab reports. undefined = nothing */
let clickNote: string | undefined;
/** the click started the check and the tab has not answered since: "Starting…" stays (one announcement until the run's own sentence) */
let clickStarted = false, clickBusy = false;
/**
 * the tab's first answer after the click carried no new run: an older content script (it never reports one; the old sentence stands
 * while the tab reports no run at all) or a run that failed to begin. A run that was reported once and is gone later shows nothing.
 */
let clickNoRun = false;
/** the start of the finished result that was on screen when the reader clicked: it is not shown again as if it were the new answer */
let staleStart: number | undefined;
/** The tab's first answer after a click that started: from here on the popup shows what the tab reports, also when its run is gone. */
function settleClick(next: PageLine) {
  const c = typeof next === "object" ? checkOf(next.check) : undefined;
  clickNoRun = !c || (c.finished && c.startedAt === staleStart);
  clickStarted = false;
  staleStart = undefined; // no new run: the page's last result shows again, never a "reading" sentence in its place for good
}
/** The run of "Check this page" as the tab reports it (the run lives in the page): countdown while it runs, then the result. */
function renderCheck() {
  const raw = typeof pageLine === "object" ? checkOf(pageLine.check) : undefined;
  const c = raw && !(clickStarted && raw.finished && raw.startedAt === staleStart) ? raw : undefined;
  // no result is worded before the prefs are read: the details line depends on the layout
  const v = clickNote === undefined && c && layoutNow !== undefined ? checkView(c, { now: Date.now(), lang, layout: layoutNow, factCheck: features.factCheck !== false, topPill: topPillNow }) : undefined;
  const count = v?.count ?? "";
  // "Starting…" until the tab's first answer after the click (no third sentence in between for a screen reader); "Contra is reading
  // this page." only for a tab that answers without any run (an older content script): a tab that stopped answering has its own line
  const msg = clickNote ?? v?.msg
    ?? (clickStarted ? t(lang, "popup.checking") : clickNoRun && typeof pageLine === "object" ? t(lang, "popup.checkStarted") : "");
  if (checkCount.textContent !== count) checkCount.textContent = count; // aria-live off: the seconds are never announced
  if (checkMsg.textContent !== msg) checkMsg.textContent = msg; // a status region: the start sentence once, the result once
  checkMsg.classList.toggle("result", !!v && !v.running);
  checkBtn.disabled = clickBusy || v?.running === true;
}
checkBtn.addEventListener("click", async () => {
  clickStarted = clickNoRun = false;
  if (!features.webPages) { clickNote = t(lang, "popup.checkOff"); renderCheck(); return; }
  const before = typeof pageLine === "object" ? checkOf(pageLine.check) : undefined;
  staleStart = before?.finished ? before.startedAt : undefined;
  clickBusy = true;
  clickNote = t(lang, "popup.checking");
  renderCheck();
  try {
    const r = await send({ type: "fedo/analyzeActiveTab" });
    clickNote = r.injected ? undefined : t(lang, "popup.checkFailed", { reason: reasonText(r.code) });
    clickStarted = r.injected;
    if (r.injected) void refreshPageLine(true);
  } catch (e) {
    console.error("[fedo:popup]", e);
    clickNote = t(lang, "popup.checkFailed", { reason: reasonText("error") });
  } finally {
    clickBusy = false;
    renderCheck();
  }
});

$("calmMode").addEventListener("change", (e) => send({ type: "fedo/setSettings", settings: { calmMode: (e.target as HTMLInputElement).checked } }));
/**
 * Firefox asks the user before an extension may send page content anywhere (`data_collection_permissions`,
 * optional "websiteContent"). Cloud mode sends post text → ask at the moment the user picks Cloud (a user gesture).
 * Other browsers, and Firefox versions without this permission, have nothing to ask.
 */
async function cloudConsent(): Promise<boolean> {
  const firefox = typeof chrome !== "undefined" && "getBrowserInfo" in chrome.runtime;
  if (!firefox) return true;
  try {
    return await (chrome.permissions.request as (p: unknown) => Promise<boolean>)({ data_collection: ["websiteContent"] });
  } catch {
    // Only Firefox < 140 may go on: it does not know the key, so the install-time permissions apply.
    // On newer versions a failed request means no consent → stay Local.
    try {
      const info = await (chrome.runtime as unknown as { getBrowserInfo(): Promise<{ version: string }> }).getBrowserInfo();
      return Number.parseInt(info.version, 10) < 140;
    } catch {
      return false;
    }
  }
}
document.querySelectorAll<HTMLInputElement>('input[name="mode"]').forEach((r) => r.addEventListener("change", async () => {
  const mode = r.value as "local" | "cloud";
  if (mode === "cloud" && !(await cloudConsent())) {
    (document.querySelector<HTMLInputElement>('input[name="mode"][value="local"]')!).checked = true;
    setMode("local");
    return;
  }
  setMode(mode);
  send({ type: "fedo/setSettings", settings: { mode } });
}));
$("enabled").addEventListener("change", (e) => {
  const enabled = (e.target as HTMLInputElement).checked;
  setEnabled(enabled);
  send({ type: "fedo/setSettings", settings: { enabled } });
});
minScore.addEventListener("input", () => renderThreshold(1.2 - Number(minScore.value)));
minScore.addEventListener("change", () => send({ type: "fedo/setSettings", settings: { minScore: Math.round((1.2 - Number(minScore.value)) * 100) / 100 } }));
document.querySelectorAll<HTMLInputElement>('input[name="theme"]').forEach((r) =>
  r.addEventListener("change", async () => applyTheme(await savePrefs({ theme: r.value as UiPrefs["theme"] }))));
document.querySelectorAll<HTMLInputElement>('input[name="layout"]').forEach((r) =>
  r.addEventListener("change", async () => applyTheme(await savePrefs({ layout: r.value as UiPrefs["layout"] }))));
$("colorBlind").addEventListener("change", async (e) => applyTheme(await savePrefs({ colorBlind: (e.target as HTMLInputElement).checked })));
$("marks").addEventListener("change", async (e) => applyTheme(await savePrefs({ marks: chosen(e.target as HTMLSelectElement) as UiPrefs["marks"] })));
$("slopMode").addEventListener("change", async (e) => {
  const slopMode = chosen(e.target as HTMLSelectElement) as NonNullable<UiPrefs["slopMode"]>;
  // round 1's boolean is kept in step for readers of the old key
  applyTheme(await savePrefs({ slopMode, slopCover: slopMode !== "off" }));
});
$("hideScam").addEventListener("change", async (e) => applyTheme(await savePrefs({ hideScam: (e.target as HTMLInputElement).checked })));
$("fullLine").addEventListener("change", async (e) => applyTheme(await savePrefs({ fullLine: (e.target as HTMLInputElement).checked })));
$("topPill").addEventListener("change", async (e) => applyTheme(await savePrefs({ topPill: (e.target as HTMLInputElement).checked })));
$("reset").addEventListener("click", () => resetStats());
$("open").addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") }));
$("filterLink").addEventListener("click", (ev) => { ev.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html#filterCard") }); });
/** The two tools live on their own page in a tab: a popup closes when a file dialog or a drag takes the focus. */
const openTool = (hash: "link" | "picture") => { chrome.tabs.create({ url: chrome.runtime.getURL(`tools.html#${hash}`) }); window.close(); };
$("toolLink").addEventListener("click", () => openTool("link"));
$("toolPicture").addEventListener("click", () => openTool("picture"));
onStorageChange((c) => {
  if (c.prefs) { filtersNow = filtersOf(c.prefs); renderFilterLine(); }
  if (c.stats) renderStats(c.stats);
  if (c.prefs && resolveLang(c.prefs.lang, navigator.language) !== lang) applyLang(c.prefs.lang);
  // "Contra at the top right" or the layout changed elsewhere (another window's popup): the switch, its grey state and an
  // article's details line follow, so an open popup never shows the old ones
  if (c.prefs && ((c.prefs.topPill !== false) !== topPillNow || c.prefs.layout !== layoutNow)) applyTheme(c.prefs);
  if (c.settings && typeof c.settings.enabled === "boolean" && c.settings.enabled !== enabledNow) setEnabled(c.settings.enabled);
  if (c.settings && (c.settings.mode === "local" || c.settings.mode === "cloud") && c.settings.mode !== modeNow) setMode(c.settings.mode);
});
// the picture count and the speech count are the background's own keys (not ours in ui/prefs.ts)
if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || (!changes[PICTURE_BUDGET_KEY] && !changes[SPEECH_BUDGET_KEY])) return;
    if (changes[PICTURE_BUDGET_KEY]) budget = changes[PICTURE_BUDGET_KEY].newValue;
    if (changes[SPEECH_BUDGET_KEY]) speech = changes[SPEECH_BUDGET_KEY].newValue;
    renderBudget();
  });
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", async () => applyTheme(await loadPrefs()));

init().catch((e) => console.error("[fedo:popup]", e));
