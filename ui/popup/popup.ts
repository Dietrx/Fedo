/**
 * Extension popup = the dashboard. Settings (enabled, minScore) go through the background via @contracts/messages;
 * appearance and the readout counters are UI-owned (ui/prefs.ts, chrome.storage.local) and need no contract change.
 */
import { DEFAULT_FEATURES, featuresOf, type FeatureFlags } from "@contracts";
import { send } from "@contracts/messages";
import { loadPrefs, loadStats, onStorageChange, resetStats, savePrefs, type Stats, type UiPrefs } from "../prefs";
import { GLYPH, GROUPS, resolveTheme, themeCss } from "../theme";
import { esc } from "../html";
import { applyI18n, browserLang, LANG_NAMES, LANGS, pctL, resolveLang, t, type Lang, type LangPref, type StrKey } from "../i18n";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
document.head.appendChild(Object.assign(document.createElement("style"), { textContent: themeCss(":root") }));

// Every text follows the "Language" choice (default: the browser's language if Fedo speaks it, else English).
let lang: Lang = browserLang();
let lastStats: Stats | undefined;
let lastMinScore: number | undefined;
const langSelect = $<HTMLSelectElement>("lang");
function applyLang(pref: LangPref) {
  lang = resolveLang(pref, navigator.language);
  document.documentElement.lang = lang;
  applyI18n(document, lang);
  langSelect.innerHTML = [`<option value="auto">${esc(t(lang, "lang.auto", { name: LANG_NAMES[browserLang()] }))}</option>`,
    ...LANGS.map((l) => `<option value="${l}" lang="${l}">${esc(LANG_NAMES[l])}</option>`)].join("");
  langSelect.value = pref;
  $("slopMin").textContent = `(≥ ${pctL(0.85, lang)})`;
  if (lastStats) renderStats(lastStats);
  if (lastMinScore !== undefined) renderThreshold(lastMinScore);
}
langSelect.addEventListener("change", async () => { const p = await savePrefs({ lang: langSelect.value as LangPref }); applyLang(p.lang); });

const systemDark = () => matchMedia("(prefers-color-scheme: dark)").matches;
function applyTheme(p: UiPrefs) {
  document.documentElement.dataset.theme = resolveTheme(p.theme, p.colorBlind, systemDark());
  $<HTMLInputElement>("colorBlind").checked = p.colorBlind;
  $<HTMLInputElement>("slopCover").checked = p.slopCover;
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
  $<HTMLInputElement>("calmMode").checked = !!settings.calmMode;
  document.querySelectorAll<HTMLInputElement>('input[name="mode"]').forEach((r) => (r.checked = r.value === (settings.mode ?? "local")));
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

// "Check this page": runs Fedo once on the active tab, on click only; says why when it could not.
const checkBtn = $<HTMLButtonElement>("checkPage"), checkMsg = $("checkMsg");
checkBtn.addEventListener("click", async () => {
  if (!features.webPages) { checkMsg.textContent = t(lang, "popup.checkOff"); return; }
  checkBtn.disabled = true;
  checkMsg.textContent = t(lang, "popup.checking");
  try {
    const r = await send({ type: "fedo/analyzeActiveTab" });
    checkMsg.textContent = r.injected ? t(lang, "popup.checkStarted") : t(lang, "popup.checkFailed", { reason: r.reason === "not-started" ? t(lang, "popup.notStarted") : r.reason ?? "–" });
  } catch (e) {
    checkMsg.textContent = t(lang, "popup.checkFailed", { reason: e instanceof Error ? e.message : String(e) });
  } finally {
    checkBtn.disabled = false;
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
    return;
  }
  send({ type: "fedo/setSettings", settings: { mode } });
}));
$("enabled").addEventListener("change", (e) => send({ type: "fedo/setSettings", settings: { enabled: (e.target as HTMLInputElement).checked } }));
minScore.addEventListener("input", () => renderThreshold(1.2 - Number(minScore.value)));
minScore.addEventListener("change", () => send({ type: "fedo/setSettings", settings: { minScore: Math.round((1.2 - Number(minScore.value)) * 100) / 100 } }));
document.querySelectorAll<HTMLInputElement>('input[name="theme"]').forEach((r) =>
  r.addEventListener("change", async () => applyTheme(await savePrefs({ theme: r.value as UiPrefs["theme"] }))));
document.querySelectorAll<HTMLInputElement>('input[name="layout"]').forEach((r) =>
  r.addEventListener("change", async () => applyTheme(await savePrefs({ layout: r.value as UiPrefs["layout"] }))));
$("colorBlind").addEventListener("change", async (e) => applyTheme(await savePrefs({ colorBlind: (e.target as HTMLInputElement).checked })));
$("slopCover").addEventListener("change", async (e) => applyTheme(await savePrefs({ slopCover: (e.target as HTMLInputElement).checked })));
$("reset").addEventListener("click", () => resetStats());
$("open").addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") }));
onStorageChange((c) => { if (c.stats) renderStats(c.stats); if (c.prefs && resolveLang(c.prefs.lang, navigator.language) !== lang) applyLang(c.prefs.lang); });
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", async () => applyTheme(await loadPrefs()));

init().catch((e) => console.error("[fedo:popup]", e));
