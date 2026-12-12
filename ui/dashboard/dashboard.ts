/**
 * The analysis dashboard: an extension page (dashboard.html) where the reader sees everything Fedo analyzed.
 * Reads the UI-owned log and the advertising record (ui/log.ts). No chrome context (opened as a plain file/URL) → demo data, so the page can be designed and reviewed.
 */
import { adLabel, PLATFORM_LABELS, postKindLabel, SIGNAL_KEYS, type SignalKey } from "@contracts";
import { adCounts, adRecord, clearLog, exportEntries, groupAds, loadAds, loadLog, onAdsChange, onLogChange, safeHttpUrl, UNKNOWN_HANDLE, type AdKindKey, type LogEntry } from "../log";
import { loadPrefs, onStorageChange, type UiPrefs } from "../prefs";
import { GLYPH, GROUPS, groupOf, isTopic, resolveTheme, themeCss, type AnyGroup } from "../theme";
import { initTopicHistory } from "./topic-history";
import { initFilterCard } from "./filter-card";
import { initPandaCard } from "./panda-card";
import { applyI18n, browserLang, explanationOf, isEstimate, isPattern, levelWord, listedSignals, overallValue, pctL, resolveLang, signalValue, t, techniqueDescription, techniqueLabel, topicSignalTag, type Lang, type StrKey } from "../i18n";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
document.head.appendChild(Object.assign(document.createElement("style"), { textContent: themeCss(":root") }));
let lang: Lang = browserLang();
let i18nApplied = false;
const LABEL = (g: AnyGroup) => t(lang, `group.${g}` as StrKey);
const label = (k: SignalKey) => techniqueLabel(k, lang);
const ALL_GROUPS: AnyGroup[] = [...GROUPS, "other"];
const hasChrome = typeof chrome !== "undefined" && !!chrome.storage?.local;
const PAGE = 50;

let log: LogEntry[] = [];
/** the advertising record (ui/log.ts): it keeps advertising that has already left the log */
let ads: LogEntry[] = [];
let cb = false;
let limit = PAGE;
const open = new Set<string>();
/** advertising section: how many accounts / sites are listed, and which rows are open */
const AD_PAGE = 10;
let adLimit = AD_PAGE;
const openAds = new Set<string>();
/** click-to-filter from the Techniques / Sources cards */
const active: { technique?: SignalKey; handle?: string } = {};

function applyTheme(p: UiPrefs) {
  cb = p.colorBlind;
  const next = resolveLang(p.lang, navigator.language);
  // the static HTML is English: translate on the first call too, not only when the language changes
  if (next !== lang || !i18nApplied) {
    i18nApplied = true;
    lang = next;
    document.documentElement.lang = lang;
    applyI18n(document, lang);
  }
  document.documentElement.dataset.theme = resolveTheme(p.theme, p.colorBlind, matchMedia("(prefers-color-scheme: dark)").matches);
}

// ── filters ─────────────────────────────────────────────────────────────────────────────
const radio = (name: string) => (document.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value ?? "all");
/** start of the page's time window, ms since epoch */
function since(): number {
  const w = radio("win");
  return w === "today" ? new Date().setHours(0, 0, 0, 0) : w === "7d" ? Date.now() - 7 * 864e5 : 0;
}
function windowed(): LogEntry[] {
  const from = since();
  return log.filter((e) => e.ts >= from);
}
/** Advertising in view: the record plus advertising still in the log, inside the page's time window and platform filter (no other filter applies). */
function adsInView(): LogEntry[] {
  const from = since(), pf = radio("pf");
  return adRecord(ads, log).filter((e) => e.ts >= from && (pf === "all" || e.platform === pf));
}
function filtered(): LogEntry[] {
  const pf = radio("pf"), lv = radio("lv"), slop = $<HTMLInputElement>("onlySlop").checked;
  const q = $<HTMLInputElement>("q").value.trim().toLowerCase().replace(/^@/, "");
  return windowed().filter((e) =>
    (pf === "all" || e.platform === pf) &&
    (lv === "all" || e.overall?.level === lv) &&
    (!slop || e.slop) &&
    (!active.technique || e.signals.some((s) => s.key === active.technique && s.score >= 0.5)) &&
    (!active.handle || e.handle === active.handle) &&
    (!q || e.handle.toLowerCase().includes(q) || (e.displayName ?? "").toLowerCase().includes(q) || e.text.toLowerCase().includes(q)));
}

// ── helpers ─────────────────────────────────────────────────────────────────────────────
const pct = (x: number) => pctL(x, lang);
/** The value column is sized for "100 %"; the words "estimate" and "pattern" are wider → right-aligned over the free space of their row. */
const ESTIMATE_CELL = ` style="justify-self:end;white-space:nowrap"`;
/** The picture estimate and the mass-content pattern show a WORD (`signalValue`), so no bar may encode their score either. */
const wordOnly = (k: SignalKey) => isEstimate(k) || isPattern(k);
/** CSS width: always "78%" (no space), whatever the language */
const width = (x: number) => `${Math.round(x * 100)}%`;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const mark = (g: AnyGroup) => (cb ? `<span class="k" style="background:none;width:auto;height:auto;color:var(--cat-${g}-ink);font-size:10px">${GLYPH[g]}</span>` : `<span class="k"></span>`);
function ago(ts: number): string {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return t(lang, "dash.now");
  if (s < 3600) return t(lang, "dash.min", { n: Math.floor(s / 60) });
  if (s < 86400 && new Date(ts).toDateString() === new Date().toDateString()) return t(lang, "dash.hours", { n: Math.floor(s / 3600) });
  const d = new Date(ts);
  return new Date(Date.now() - 864e5).toDateString() === d.toDateString() ? t(lang, "dash.yesterday") : `${d.getDate()}.${d.getMonth() + 1}.`;
}
/** A web item's "handle" is the page's host name, not an account: no "@" in front of it. */
const at = (e: Pick<LogEntry, "platform" | "handle">) => `${e.platform === "web" ? "" : "@"}${e.handle}`;
/** The platform filter ships with All / X / TikTok / News sites; any other platform in the log or the advertising record (Reddit, …) gets a radio when it occurs. */
function syncPlatforms() {
  const seg = document.querySelector<HTMLInputElement>('input[name="pf"]')?.closest(".seg");
  if (!seg) return;
  for (const pf of new Set([...log, ...ads].map((e) => e.platform))) {
    if (typeof pf !== "string" || !Object.hasOwn(PLATFORM_LABELS, pf)) continue;
    let input = [...seg.querySelectorAll<HTMLInputElement>('input[name="pf"]')].find((i) => i.value === pf);
    if (!input) {
      const lab = document.createElement("label");
      input = document.createElement("input");
      input.type = "radio"; input.name = "pf"; input.value = pf;
      input.addEventListener("change", () => { limit = PAGE; render(); });
      const span = document.createElement("span");
      span.setAttribute("data-pf", pf);
      lab.append(input, span);
      seg.appendChild(lab);
    }
    const span = input.parentElement?.querySelector<HTMLElement>("[data-pf]");
    if (span) span.textContent = pf === "web" ? t(lang, "dash.pf.web") : PLATFORM_LABELS[pf];
  }
}
const focusable = (el: HTMLElement, fn: () => void) => {
  el.tabIndex = 0; el.setAttribute("role", "button");
  el.addEventListener("click", fn);
  el.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); fn(); } });
};

// ── views ───────────────────────────────────────────────────────────────────────────────
function renderReadouts(all: LogEntry[]) {
  const withSig = all.filter((e) => e.signals.some((s) => s.score >= 0.5 && !isTopic(s.key)));
  $("nAll").textContent = String(all.length);
  $("nAllSub").textContent = t(lang, all.length === 1 ? "dash.post" : "dash.posts");
  $("nSig").textContent = String(withSig.length);
  $("nSigSub").textContent = t(lang, "dash.ofFeed", { pct: pct(all.length ? withSig.length / all.length : 0) });
  $("nHigh").textContent = String(all.filter((e) => e.overall?.level === "high").length);
  $("nSlop").textContent = String(all.filter((e) => e.slop).length);
  // Contra: posts collapsed for a possible scam link (a slop-link block is already in the tile above; hints are not counted).
  // Entries logged before these fields existed count as zero.
  $("nScam").textContent = String(all.filter((e) => e.link?.action === "block" && e.link.kind === "scam").length);
  // hidden advertising from the same source as the section below (the record keeps what has left the log), inside the time window:
  // the two numbers must not disagree. Like the other tiles it does not follow the platform filter.
  const from = since();
  $("nHiddenAds").textContent = String(adRecord(ads, log).filter((e) => e.ts >= from && e.ad === "hidden").length);
  $("hiddenAdsTitle").textContent = adLabel("hidden", lang);
  // sparkline: analyzed per day, last 7 days (always from the full log, independent of the window)
  const days = [...Array(7)].map((_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (6 - i)); return d; });
  const counts = days.map((d, i) => log.filter((e) => e.ts >= d.getTime() && (i === 6 || e.ts < days[i + 1]!.getTime())).length);
  const max = Math.max(1, ...counts);
  $("spark").innerHTML = counts.map((n, i) => `<i style="height:${Math.max(8, (n / max) * 100)}%" title="${esc(days[i]!.toLocaleDateString(lang, { weekday: "short" }))}: ${n}"></i>`).join("");
}

function renderTechniques(all: LogEntry[]) {
  const count = new Map<SignalKey, number>();
  const byGroup = Object.fromEntries(ALL_GROUPS.map((g) => [g, 0])) as Record<AnyGroup, number>;
  for (const e of all) for (const s of e.signals) if (s.score >= 0.5 && !isTopic(s.key)) { count.set(s.key, (count.get(s.key) ?? 0) + 1); byGroup[groupOf(s.key)]++; }
  const total = ALL_GROUPS.reduce((n, g) => n + byGroup[g], 0);
  $("dist").innerHTML = ALL_GROUPS.filter((g) => byGroup[g] > 0).map((g) => `<i data-group="${g}" style="width:${(byGroup[g] / total) * 100}%" title="${esc(LABEL(g))} ${byGroup[g]}"></i>`).join("");
  $("legend").innerHTML = ALL_GROUPS.filter((g) => g !== "other" || byGroup[g] > 0).map((g) => `<span data-group="${g}">${cb ? mark(g) : "<i></i>"}${esc(LABEL(g))}${byGroup[g] ? ` · ${byGroup[g]}` : ""}</span>`).join("");
  const top = SIGNAL_KEYS.map((k) => [k, count.get(k) ?? 0] as const).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const max = top[0]?.[1] ?? 1;
  $("rank").innerHTML = top.length
    ? top.map(([k, n]) => `<div class="row${active.technique === k ? " on" : ""}" data-key="${k}" data-group="${groupOf(k)}" title="${esc(techniqueDescription(k, lang))}"><span class="lbl">${mark(groupOf(k))}${esc(label(k))}</span><span class="n">${n}</span><div class="meter"><span class="fill" style="width:${(n / max) * 100}%"></span></div></div>`).join("")
    : `<div class="sub">${esc(t(lang, "dash.noTechniques"))}</div>`;
  $("rank").querySelectorAll<HTMLElement>(".row").forEach((el) => focusable(el, () => { const k = el.dataset.key as SignalKey; active.technique = active.technique === k ? undefined : k; limit = PAGE; render(); }));
}

function renderSources(all: LogEntry[]) {
  const by = new Map<string, { n: number; groups: Set<AnyGroup>; name?: string; platform: LogEntry["platform"] }>();
  for (const e of all) {
    if (!e.signals.some((s) => s.score >= 0.5 && !isTopic(s.key))) continue;
    // a news site's handle is its host: the byline of ONE article (displayName) must never stand for every flagged item of that host
    const cur = by.get(e.handle) ?? { n: 0, groups: new Set<AnyGroup>(), name: e.platform === "web" ? undefined : e.displayName, platform: e.platform };
    cur.n++;
    for (const s of e.signals) if (s.score >= 0.5 && !isTopic(s.key)) cur.groups.add(groupOf(s.key));
    by.set(e.handle, cur);
  }
  const top = [...by.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 8);
  $("src").innerHTML = top.length
    ? top.map(([h, v]) => `<div class="row${active.handle === h ? " on" : ""}" data-handle="${esc(h)}"><span class="who">${esc(v.name ?? h)} <span>${v.platform === "web" ? "" : `@${esc(h)} · `}${esc(PLATFORM_LABELS[v.platform] ?? v.platform)}</span></span><span class="dots">${[...v.groups].map((g) => `<span data-group="${g}"><i></i></span>`).join("")}</span><span class="n">${v.n}</span></div>`).join("")
    : `<div class="sub">${esc(t(lang, "dash.noSources"))}</div>`;
  $("src").querySelectorAll<HTMLElement>(".row").forEach((el) => focusable(el, () => { const h = el.dataset.handle!; active.handle = active.handle === h ? undefined : h; limit = PAGE; render(); }));
}

function renderActive() {
  const chips: string[] = [];
  if (active.technique) chips.push(`<span class="chip" data-clear="technique">${esc(label(active.technique))}<button aria-label="${esc(t(lang, "common.removeFilter"))}">×</button></span>`);
  if (active.handle) chips.push(`<span class="chip" data-clear="handle">${esc(log.some((e) => e.handle === active.handle && e.platform === "web") ? active.handle : `@${active.handle}`)}<button aria-label="${esc(t(lang, "common.removeFilter"))}">×</button></span>`);
  $("active").innerHTML = chips.join(" ");
  $("active").querySelectorAll<HTMLElement>(".chip").forEach((el) => el.querySelector("button")!.addEventListener("click", () => { delete active[el.dataset.clear as "technique" | "handle"]; limit = PAGE; render(); }));
}

function renderPosts(list: LogEntry[]) {
  $("count").textContent = t(lang, "dash.count", { n: list.length, posts: t(lang, list.length === 1 ? "dash.post" : "dash.posts") });
  $("more").innerHTML = "";
  if (!list.length) {
    const filtering = active.technique || active.handle || $<HTMLInputElement>("q").value || $<HTMLInputElement>("onlySlop").checked || radio("pf") !== "all" || radio("lv") !== "all";
    $("posts").innerHTML = filtering
      ? `<div class="empty"><div>${esc(t(lang, "dash.noMatch"))}</div><button class="btn secondary" id="clearAll">${esc(t(lang, "dash.clearFilters"))}</button></div>`
      : `<div class="empty"><div>${esc(t(lang, "dash.empty"))}</div><button class="btn primary" id="goX">${esc(t(lang, "dash.openX"))}</button></div>`;
    $("goX")?.addEventListener("click", () => (hasChrome ? chrome.tabs.create({ url: "https://x.com/home" }) : window.open("https://x.com/home")));
    $("clearAll")?.addEventListener("click", () => {
      delete active.technique; delete active.handle; $<HTMLInputElement>("q").value = ""; $<HTMLInputElement>("onlySlop").checked = false;
      (document.querySelector('input[name="pf"][value="all"]') as HTMLInputElement).checked = true; (document.querySelector('input[name="lv"][value="all"]') as HTMLInputElement).checked = true; render();
    });
    return;
  }
  $("posts").innerHTML = list.slice(0, limit).map((e) => {
    const shown = e.signals.filter((s) => s.score >= 0.5 && !isTopic(s.key));
    const topic = e.signals.filter((s) => s.score >= 0.5 && isTopic(s.key)).map((s) => `<span class="topic">${esc(topicSignalTag(s.key, lang))}</span>`).join("");
    // quiet tags: how the post is written, and advertising (newer entries only)
    // the kind "advertising" is not said twice next to an advertising tag (like the overlay's kind chip); a notice that rests on a
    // model's answer alone (`adModel`) is worded as an estimate, like the overlay's chip
    const adTag = e.ad ? adNameOf(e) : "";
    const tags = (e.postKind && !(e.postKind === "advertising" && e.ad) ? `<span class="tag">${esc(postKindLabel(e.postKind, lang))}</span>` : "") + (adTag ? `<span class="tag">${esc(adTag)}</span>` : "");
    const labs = tags + topic + shown.slice(0, 3).map((s) => `<span data-group="${groupOf(s.key)}">${mark(groupOf(s.key))}${esc(label(s.key))} <b>${esc(signalValue(s.key, s.score, lang))}</b></span>`).join(`<span class="sep">·</span>`) + (shown.length > 3 ? `<b class="sep" style="color:var(--ink-muted)"> +${shown.length - 3}</b>` : "");
    // the pattern of the post's form; "AI" only when the notice carried separate evidence of it
    const lvl = e.slop ? `<span class="lvl slop">${esc(t(lang, e.slopAi === true ? "slop.label.ai" : "slop.label"))}</span>` : e.overall && e.overall.level !== "none" ? `<span class="lvl ${e.overall.level}" title="${esc(t(lang, "dash.overallTitle", { level: levelWord(e.overall.level, lang), pct: overallValue(e, lang) }))}">${esc(levelWord(e.overall.level, lang))}</span>` : `<span class="lvl">${esc(t(lang, "dash.clean"))}</span>`;
    // same ranking as the card: strongest first, below 50% shown quietly (the topic is a tag above, not a bar);
    // the picture estimate like on the card too: the word "estimate", no number, no bar, not listed when it found nothing;
    // the mass-content pattern the same way: the word "pattern"
    const rows = listedSignals(e.signals).filter((s) => !isTopic(s.key)).map((s, i) => `<div class="row${s.score < 0.5 ? " weak" : ""}" data-group="${groupOf(s.key)}"><span class="rank">${i + 1}</span><span class="lbl">${mark(groupOf(s.key))}${esc(label(s.key))}</span><span class="n"${wordOnly(s.key) ? ESTIMATE_CELL : ""}>${esc(signalValue(s.key, s.score, lang))}</span>${wordOnly(s.key) ? "" : `<div class="meter"><span class="fill" style="width:${width(s.score)}"></span></div>`}${s.evidence ? `<div class="ev"><q>${esc(s.evidence)}</q></div>` : ""}</div>`).join("");
    const url = safeHttpUrl(e.url);
    return `
      <article class="post${open.has(e.id) ? " open" : ""}" data-id="${esc(e.id)}" aria-expanded="${open.has(e.id)}">
        <div class="t">${esc(PLATFORM_LABELS[e.platform] ?? e.platform)}<b title="${new Date(e.ts).toLocaleString()}">${ago(e.ts)}</b></div>
        <div>
          <div class="who">${esc(e.displayName ?? e.handle)} <span>${e.platform === "web" && !e.displayName ? "" : esc(at(e))}</span></div>
          <div class="ex">${esc(e.text) || `<i>${esc(t(lang, "dash.noText"))}</i>`}</div>
          <div class="labs">${labs || `<span class="sub">${esc(t(lang, "dash.noSignals"))}</span>`}</div>
          <div class="det">${explanationOf(e, lang) ? `<p>${esc(explanationOf(e, lang)!)}</p>` : ""}${rows}${url ? `<a class="open" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(t(lang, "dash.openPost"))}</a>` : ""}</div>
        </div>
        ${lvl}
      </article>`;
  }).join("");
  $("posts").querySelectorAll<HTMLElement>(".post").forEach((el) => focusable(el, () => {
    const id = el.dataset.id!;
    open.has(id) ? open.delete(id) : open.add(id);
    el.classList.toggle("open"); el.setAttribute("aria-expanded", String(open.has(id)));
  }));
  $("posts").querySelectorAll("a").forEach((a) => a.addEventListener("click", (ev) => ev.stopPropagation()));
  if (list.length > limit) {
    $("more").innerHTML = `<button class="btn secondary" id="loadMore">${esc(t(lang, "dash.more", { n: Math.min(PAGE, list.length - limit) }))}</button>`;
    $("loadMore").addEventListener("click", () => { limit += PAGE; render(); });
  }
}

// ── advertising you were shown ──────────────────────────────────────────────────────────
/** The name of one entry's advertising; a notice that rests on a model's answer alone is an estimate and says so (like the overlay's chip). */
const adNameOf = (e: Pick<LogEntry, "ad" | "adModel">) => {
  const name = adLabel(e.ad!, lang);
  return e.adModel === true && e.ad !== "open" ? t(lang, "article.estimate", { label: name }) : name;
};
const kindLabel = (k: AdKindKey) => (k === "platform" ? t(lang, "dash.ads.platform") : k === "author" ? t(lang, "dash.ads.author") : k === "open" ? t(lang, "dash.ads.open") : adLabel(k, lang));
/** The label or commercial tie in the item's own words: quoted, never translated. */
const quoted = (text: string) => (lang === "de" ? `„${text}“` : `“${text}”`);
/**
 * One sentence on what was found in a post, in the overlay's words (ui/index.ts: adLine, adBlock), with the quoted label or commercial tie.
 * Older entries only know the kind: no sentence.
 */
function adWhy(e: LogEntry): string {
  const ev = typeof e.adEvidence === "string" ? e.adEvidence.trim() : "";
  const model = e.adModel === true;
  if (e.ad === "open") return [t(lang, "ad.open.why"), ev ? quoted(ev) : ""].filter(Boolean).join(" ");
  if (e.ad === "labelled") {
    if (e.adBy === "platform") return ev ? t(lang, "ad.labelled.site", { quote: quoted(ev) }) : t(lang, "ad.labelled.platform");
    if (model) return t(lang, "ad.labelled.model");
    if (ev) return t(lang, "ad.labelled.author", { quote: quoted(ev) });
    return e.adBy === "author" ? t(lang, "ad.labelled.authorPlain") : "";
  }
  const what: StrKey | undefined = model ? "ad.hidden.model" : e.adPattern === "personal_recommendation" ? "ad.hidden.personal" : e.adPattern === "paid_links" ? "ad.hidden.paidLinks" : undefined;
  return [what ? t(lang, what) : "", ev ? quoted(ev) : ""].filter(Boolean).join(" ");
}

function renderAds() {
  const list = adsInView();
  const none = list.length === 0;
  $("shownCount").textContent = none ? "" : `· ${t(lang, "dash.count", { n: list.length, posts: t(lang, list.length === 1 ? "dash.post" : "dash.posts") })}`;
  $("shownCounts").toggleAttribute("hidden", none); $("shownBy").toggleAttribute("hidden", none);
  $("shownMore").innerHTML = "";
  if (none) {
    $("shownCounts").innerHTML = "";
    $("shownList").innerHTML = `<div class="sub">${esc(t(lang, "dash.ads.empty"))}</div>`;
    return;
  }
  // four counts; older entries that did not record who marked them get a fifth, only when there are any.
  // Hidden advertising carries the limit the overlay states under every such notice (only the text was read).
  const c = adCounts(list);
  const kinds: AdKindKey[] = ["platform", "author", "hidden", "open", ...(c.labelled.n > 0 ? ["labelled" as const] : [])];
  $("shownCounts").innerHTML = kinds.map((k) => `<li data-kind="${k}"><b>${c[k].n}</b><span>${esc(kindLabel(k))}</span>${c[k].model > 0 ? `<span>${esc(t(lang, "dash.ads.estimates", { n: c[k].model }))}</span>` : ""}${k === "labelled" ? `<span>${esc(t(lang, "dash.ads.labelledOld"))}</span>` : ""}${k === "hidden" && c[k].n > 0 ? `<span>${esc(t(lang, "ad.hidden.limit"))}</span>` : ""}</li>`).join("");

  const groups = groupAds(list);
  $("shownList").innerHTML = groups.slice(0, adLimit).map((g) => {
    const isOpen = openAds.has(g.key);
    // an account nobody could read is a row of its own (ui/log.ts groupAds) and is not printed as a handle
    const unknown = g.handle === UNKNOWN_HANDLE;
    // a kind is worded as an estimate only when every post of that kind in this group rests on a model's answer
    const tags = g.kinds.map((k) => `<span class="tag">${esc(k.model === k.n ? t(lang, "article.estimate", { label: kindLabel(k.kind) }) : kindLabel(k.kind))}</span>`).join("");
    const topics = g.topics.map((tp) => `<span class="topic">${esc(topicSignalTag(tp.key, lang))}${tp.n > 1 ? ` · ${tp.n}` : ""}</span>`).join("");
    const posts = g.posts.map((e) => {
      const url = safeHttpUrl(e.url), why = adWhy(e);
      return `<div class="shown-post" data-id="${esc(e.id)}"><div class="t" title="${esc(new Date(e.ts).toLocaleString())}">${esc(ago(e.ts))}</div><div><div class="ex">${esc(e.text) || `<i>${esc(t(lang, "dash.noText"))}</i>`}</div><div class="why"><span class="tag">${esc(adNameOf(e))}</span>${why ? ` ${esc(why)}` : ""}</div>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(t(lang, "dash.openPost"))}</a>` : ""}</div></div>`;
    }).join("");
    return `
      <div class="shown-group${isOpen ? " open" : ""}" data-key="${esc(g.key)}">
        <div class="row" aria-expanded="${isOpen}">
          <span class="who">${esc(g.displayName ?? (unknown ? t(lang, "dash.ads.unknown") : g.handle))} <span>${g.platform === "web" || unknown ? "" : `@${esc(g.handle)} · `}${esc(PLATFORM_LABELS[g.platform] ?? g.platform)}</span></span>
          <span class="seen">${esc(t(lang, "dash.ads.seen", { n: g.n, posts: t(lang, g.n === 1 ? "dash.post" : "dash.posts"), when: ago(g.last) }))}</span>
          <span class="kinds">${tags}${topics}</span>
        </div>
        <div class="shown-posts">${posts}</div>
      </div>`;
  }).join("");
  $("shownList").querySelectorAll<HTMLElement>(".shown-group").forEach((el) => {
    const row = el.querySelector<HTMLElement>(".row")!;
    focusable(row, () => {
      const key = el.dataset.key!;
      openAds.has(key) ? openAds.delete(key) : openAds.add(key);
      el.classList.toggle("open"); row.setAttribute("aria-expanded", String(openAds.has(key)));
    });
  });
  if (groups.length > adLimit) {
    $("shownMore").innerHTML = `<button class="btn secondary" id="shownLoadMore">${esc(t(lang, "dash.more", { n: Math.min(AD_PAGE, groups.length - adLimit) }))}</button>`;
    $("shownLoadMore").addEventListener("click", () => { adLimit += AD_PAGE; renderAds(); });
  }
}

function render() {
  syncPlatforms();
  const all = windowed();
  filterCard.render(lang, all);
  renderReadouts(all); renderAds(); renderTechniques(all); renderSources(all); renderActive(); renderPosts(filtered());
}

// ── demo data (no extension context) ────────────────────────────────────────────────────
function demo(): LogEntry[] {
  const pool: Array<Partial<LogEntry> & { text: string; handle: string; sig: [SignalKey, number, string?][] }> = [
    { handle: "outrage_daily", displayName: "Outrage Daily", text: "THEY are destroying our country and the media won't tell you. Crime is up 300% since they arrived. Share before this gets deleted!", sig: [["political_content", .96], ["fear_framing", .91, "destroying our country"], ["us_vs_them", .87, "THEY are"], ["factual_claim", .84, "Crime is up 300%"], ["urgency_language", .78, "Share before this gets deleted"]], overall: { level: "high", score: .98 }, explanation: "This post uses fear-based language and divides people into opposing groups. It states a statistic without a source." },
    { handle: "jane_bakes", displayName: "Jane", text: "Finally nailed the sourdough after 3 weeks. The trick was a longer cold proof overnight.", sig: [["political_persuasion", .02], ["fear_framing", .02], ["anger_framing", .02], ["us_vs_them", .02], ["scapegoating", .02]], overall: { level: "none", score: 0 } },
    { handle: "growth_guru_ai", displayName: "Growth Guru", text: "In today's fast-paced world, unlocking your potential is more important than ever. Here are 7 game-changing tips 🧵👇", sig: [["possible_ai_slop", .89, "In today's fast-paced world"], ["engagement_bait", .82], ["sensationalism", .35, "game-changing tips"], ["urgency_language", .2], ["commercial_persuasion", .12]], overall: { level: "medium", score: .5 }, slop: true, explanation: "This post shows patterns typical for mass-produced content and asks for engagement." },
    { handle: "truthseeker", platform: "tiktok", text: "Nobody in the media wants you to know this 🤯", sig: [["conspiracy_framing", .9, "what the government is hiding"], ["us_vs_them", .71, "they are lying to you"], ["sensationalism", .88]], overall: { level: "medium", score: .79 }, explanation: "The speaker suggests hidden actors and frames the audience against 'them'." },
    { handle: "promo_bot_9000", displayName: "Promo", text: "🚀 Unlock 10x productivity with our revolutionary AI-powered solution! Limited time offer — transform your workflow today! #ad", sig: [["possible_ai_slop", .94, "Unlock 10x productivity"], ["commercial_persuasion", .9], ["urgency_language", .7, "Limited time offer"]], overall: { level: "medium", score: .6 }, slop: true, explanation: "Generic promotional text with typical patterns of generated content." },
    { handle: "cityhall_news", displayName: "City Hall News", text: "Council votes 7–2 to extend the tram line to the east side; construction starts in March, according to the published minutes.", sig: [["political_content", .8]], overall: { level: "low", score: .2 }, explanation: "Political topic, reported without persuasive framing." },
    { handle: "dr_mia_k", displayName: "Mia K.", text: "New meta-analysis (n=41 studies) finds no link between screen time and sleep in adults. Link to the paper in replies.", sig: [["factual_claim", .55]], overall: { level: "low", score: .18 } },
    { handle: "anger_hour", platform: "tiktok", text: "They laughed at us. Now watch them squirm. RT if you're done being polite.", sig: [["anger_framing", .9, "watch them squirm"], ["us_vs_them", .8, "They laughed at us"], ["engagement_bait", .72, "RT if"]], overall: { level: "high", score: .9 }, explanation: "Provokes outrage and frames an in-group against an out-group." },
  ];
  const out: LogEntry[] = [];
  for (let i = 0; i < 64; i++) {
    const p = pool[i % pool.length]!;
    out.push({ id: `${p.platform ?? "x"}:${9000 + i}`, platform: (p.platform ?? "x") as LogEntry["platform"], handle: p.handle, displayName: p.displayName, url: p.platform === "tiktok" ? undefined : `https://x.com/i/status/${9000 + i}`,
      text: p.text, ts: Date.now() - i * 41 * 60e3 - Math.floor(i / 9) * 864e5, overall: p.overall as LogEntry["overall"], explanation: p.explanation,
      signals: p.sig.map(([key, score, evidence]) => ({ key, score, evidence })), slop: !!p.slop });
  }
  // advertising, so the section "Advertising you were shown" can be seen without the extension: every kind, one news site, one model estimate.
  // `n` = how often it was shown; the accounts and the site are made up.
  const adPool: Array<Partial<LogEntry> & { text: string; handle: string; n: number; sig: [SignalKey, number, string?][] }> = [
    { n: 4, handle: "glowlab", displayName: "GlowLab Skincare", text: "The serum 40,000 customers reorder. 20% off until Sunday.", sig: [["commercial_persuasion", .85], ["urgency_language", .6, "until Sunday"]], ad: "labelled", adBy: "platform", adEvidence: "Ad", postKind: "advertising" },
    { n: 3, handle: "lena.moves", platform: "tiktok", text: "Honestly the only protein powder I finish. Use my code LENA15 for 15% off, link in bio.", sig: [["commercial_persuasion", .8, "Use my code LENA15"]], ad: "hidden", adPattern: "personal_recommendation", adEvidence: "Use my code LENA15" },
    { n: 2, handle: "citizens_for_measure4", displayName: "Citizens for Measure 4", text: "Vote yes on Measure 4: safer streets for every family in the city.", sig: [["political_content", .93], ["political_persuasion", .7]], ad: "labelled", adBy: "platform", adEvidence: "Ad" },
    { n: 2, handle: "daily-courier.example", platform: "web", url: "https://daily-courier.example/living/best-mattresses", text: "The five mattresses our readers sleep best on", sig: [["commercial_persuasion", .6]], ad: "hidden", adPattern: "paid_links" },
    { n: 1, handle: "daily-courier.example", platform: "web", url: "https://daily-courier.example/partner/winter-tyres", text: "Why winter tyres pay off before the first frost", sig: [["commercial_persuasion", .55]], ad: "labelled", adBy: "platform", adEvidence: "Advertorial" },
    { n: 2, handle: "max_on_tour", displayName: "Max on Tour", text: "Three days in Lisbon with the new carry-on. It has fitted every overhead bin so far. #ad", sig: [["commercial_persuasion", .55]], ad: "labelled", adBy: "author", adEvidence: "#ad" },
    { n: 1, handle: "homegym_tom", displayName: "Tom", text: "Six weeks with this adjustable bench and I am not going back. It is on offer at the shop in my profile.", sig: [["commercial_persuasion", .7, "on offer at the shop in my profile"]], ad: "hidden", adPattern: "personal_recommendation", adModel: true },
    { n: 1, handle: "deskly_shop", displayName: "Deskly", text: "Standing desks from 249 €. Free shipping this week.", sig: [["commercial_persuasion", .8], ["urgency_language", .5, "this week"]], ad: "open", postKind: "advertising" },
  ];
  let j = 0;
  for (const p of adPool) for (let k = 0; k < p.n; k++, j++) {
    const platform = (p.platform ?? "x") as LogEntry["platform"];
    out.push({ id: `${platform}:${9500 + j}`, platform, handle: p.handle, displayName: p.displayName, url: p.platform ? p.url : `https://x.com/i/status/${9500 + j}`,
      text: p.text, ts: Date.now() - (j * 7 + 3) * 3600e3 - k * 864e5, overall: { level: "low", score: .3 },
      signals: p.sig.map(([key, score, evidence]) => ({ key, score, evidence })), slop: false,
      ad: p.ad, adBy: p.adBy, adPattern: p.adPattern, adEvidence: p.adEvidence, adModel: p.adModel, postKind: p.postKind });
  }
  return out.sort((a, b) => b.ts - a.ts);
}

// ── wiring ──────────────────────────────────────────────────────────────────────────────
async function init() {
  document.body.classList.add("loading");
  applyTheme(await loadPrefs());
  topics.setLang(lang);
  [log, ads] = hasChrome ? await Promise.all([loadLog(), loadAds()]) : [demo(), []];
  render();
  document.body.classList.remove("loading");
}
document.querySelectorAll<HTMLInputElement>('input[name="win"], input[name="pf"], input[name="lv"], #onlySlop').forEach((r) => r.addEventListener("change", () => { limit = PAGE; render(); }));
$("q").addEventListener("input", () => { limit = PAGE; render(); });
$("export").addEventListener("click", () => {
  // the log inside the time window, and the advertising the page lists for it that has already left the log
  const blob = new Blob([JSON.stringify(exportEntries(log, ads, since()), null, 2)], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `contra-analyses-${new Date().toISOString().slice(0, 10)}.json` });
  a.click(); URL.revokeObjectURL(a.href);
});
$("reset").addEventListener("click", async () => { if (confirm(t(lang, "dash.confirmReset"))) { await clearLog(); log = hasChrome ? [] : demo(); ads = []; openAds.clear(); render(); } });
// one append writes both keys: the record is taken over first, then the log's listener draws the whole page
onAdsChange((a) => { ads = a; renderAds(); });
onLogChange((l) => { log = l; render(); flash(); });
/** a short "Updated" pulse in the header when new analyses arrive while the page is open */
function flash() { const el = $("sync"); el.textContent = t(lang, "dash.updated"); el.classList.add("on"); setTimeout(() => el.classList.remove("on"), 1500); }
onStorageChange((c) => { if (c.prefs) { const before = lang; applyTheme(c.prefs); render(); if (lang !== before) topics.setLang(lang); } });
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", async () => { applyTheme(await loadPrefs()); });
const topics = initTopicHistory(hasChrome);
const filterCard = initFilterCard($("filterCard"));
// the Panda-Buddy switch (ui/dashboard/panda-card.ts): UiPrefs.pandaBuddy; open pages follow it through their storage listener
initPandaCard($("pandaCard"));
init().catch((e) => console.error("[fedo:dashboard]", e));
