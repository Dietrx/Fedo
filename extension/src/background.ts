/**
 * GLUE — background service worker. Hosts the AI path (API keys & network live here, not in the page).
 * Keep this file thin: routing, caching, and the exposure log for the popup dashboard.
 * Scoring logic belongs in ai/, rendering in ui/.
 */
import {
  DEFAULT_SETTINGS,
  resolveLang,
  type Lang,
  SIGNALS,
  featuresOf,
  type FactCheckRequest,
  type FactCheckResult,
  type FeedItem,
  type MediaVerdict,
  type TopicMonth,
  type VideoFrames,
  type AnalysisInput,
  type AnalysisResult,
  type ExposureRecord,
  type FeedStats,
  type IntensityLevel,
  type Settings,
  type SignalKey,
  type StatsWindow,
} from "@contracts";
import type { Request, Response } from "@contracts/messages";
import { calibrateResult, createAnalyzer, createFactChecker, createMediaChecker, createTranscriber, setDetectorEnabled } from "../../ai";

// ── consent gate ─────────────────────────────────────────────────────────────────────
// One choke point for every request the AI path makes. `live` mirrors the stored settings and is updated
// synchronously by storage.onChanged, so the moment the user picks Local (or switches Fedo off) no further request
// leaves, including work that was already queued: live-video re-scoring, vision retries, a fact-check started from
// the context menu. A request that is already on the wire finishes; its caller falls back to the local engine.
let live: Settings | undefined;
const cloudAllowed = () => !!live && live.enabled && (live.mode ?? "local") === "cloud";
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  // the extension's own files (bundled data) are not network traffic
  if (/^(chrome|moz|safari-web)-extension:/.test(url) || cloudAllowed()) return realFetch(input, init);
  return Promise.reject(new DOMException("Fedo: Cloud mode is off, request not sent", "AbortError"));
};
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.settings) live = { ...DEFAULT_SETTINGS, ...(changes.settings.newValue as Partial<Settings> | undefined) };
});

// Firefox: revoking the "website content" data permission in about:addons switches Cloud off right away.
chrome.permissions?.onRemoved?.addListener((removed) => {
  const dc = (removed as { data_collection?: string[] }).data_collection;
  if (!dc?.includes("websiteContent")) return;
  void getSettings().then((st) => (st.mode === "cloud" ? chrome.storage.local.set({ settings: { ...st, mode: "local" } }) : undefined));
});

// ── analyzers ────────────────────────────────────────────────────────────────────────
// "local" never talks to the network. "cloud" is Jev when the build has a key, else local too.
const analyzers = {
  local: createAnalyzer({ mode: "mock" }),
  cloud: createAnalyzer(__FEDO_CONFIG__),
};
const transcriber = createTranscriber(__FEDO_CONFIG__);
const factChecker = createFactChecker(__FEDO_CONFIG__);
const mediaChecker = createMediaChecker(__FEDO_CONFIG__);
/** Raw analyzer results (before calibration), so switching calibration on or off also applies to cached posts. */
const cache = new Map<string, AnalysisResult>();

async function getSettings(): Promise<Settings> {
  const { settings } = await chrome.storage.local.get("settings");
  const merged: Settings = { ...DEFAULT_SETTINGS, ...(settings as Partial<Settings> | undefined) };
  live = merged;
  // Paid AI-image detector calls only while the AI-media feature is on (OCR and the vision hint are unaffected).
  setDetectorEnabled(featuresOf(merged).mediaCheck && merged.enabled);
  return merged;
}

/**
 * Settings writes run one after another: two popup changes in quick succession (e.g. "Local" then the sensitivity
 * slider) would otherwise both read the old settings and the second write would bring Cloud back.
 */
let settingsWrite: Promise<unknown> = Promise.resolve();
function writeSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = settingsWrite.then(async () => {
    const settings = { ...(await getSettings()), ...patch };
    await chrome.storage.local.set({ settings });
    live = settings;
    return settings;
  });
  settingsWrite = next.catch(() => {});
  return next;
}

async function analyze(input: AnalysisInput): Promise<AnalysisResult> {
  // ONE settings read: mode and features come from the same snapshot (the gate above re-checks at send time).
  const settings = await getSettings();
  const mode = settings.enabled && settings.mode === "cloud" ? "cloud" : "local";
  const key = `${mode}:${input.item.id}`;
  // Posts are immutable → cache. Transcripts change → always re-analyze.
  let raw = input.kind === "post" ? cache.get(key) : undefined;
  if (!raw) {
    raw = withCoverage(input, await analyzers[mode].analyze(input));
    // A cloud request refused by the gate falls back to the local engine: never cache that under "cloud".
    if (input.kind === "post" && (mode === "local" || raw.source !== "local")) cache.set(key, raw);
  }
  const result = featuresOf(settings).calibration ? calibrateResult(raw) : raw;
  // The user's own draft is not feed exposure → never logged. Awaited, so the dashboard is never behind the overlay.
  if (input.item.kind !== "draft") await log.record(input, result);
  return result;
}

/** Fallback until ai/ sets `coverage` itself: no verdict on media, and none on a handful of words. */
function withCoverage(input: AnalysisInput, result: AnalysisResult): AnalysisResult {
  if (result.coverage) return result;
  const words = [input.item.text, input.item.quotedText, input.item.captions, ...(input.kind === "transcript" ? input.transcript.map((c) => c.text) : [])]
    .filter(Boolean)
    .join(" ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  if (words < 4) return { ...result, coverage: "insufficient" };
  if (input.item.media.length && input.kind === "post") return { ...result, coverage: "text_only" };
  return result;
}

// ── exposure log ─────────────────────────────────────────────────────────────────────
// One record per item id (upserted, so a live video keeps its latest scores), capped, in
// chrome.storage.local. Writes are serialized so parallel analyses can't lose each other.
const MAX_RECORDS = 3000;

const log = {
  queue: Promise.resolve(),
  async all(): Promise<ExposureRecord[]> {
    const { records } = await chrome.storage.local.get("records");
    return (records as ExposureRecord[] | undefined) ?? [];
  },
  record(input: AnalysisInput, result: AnalysisResult): Promise<void> {
    const rec: ExposureRecord = {
      itemId: input.item.id,
      platform: input.item.platform,
      author: input.item.author.handle,
      t: Date.now(),
      level: result.overall?.level ?? levelFromSignals(result),
      score: result.overall?.score ?? 0,
      signals: result.signals.filter((s) => s.score >= 0.5).map((s) => s.key),
      source: result.source,
      topics: result.topics?.filter((t) => t.score >= 0.5).map((t) => t.key),
    };
    const aiMedia = (result.media ?? []).some((m) => m.label === "likely_ai" || m.label === "possible_ai");
    this.queue = this.queue.then(async () => {
      const records = await this.all();
      const i = records.findIndex((r) => r.itemId === rec.itemId);
      const before = i >= 0 ? records[i] : undefined;
      if (i >= 0) {
        rec.t = records[i]!.t; // keep the first-seen time, refresh the scores
        records[i] = rec;
      } else {
        records.push(rec);
      }
      const topicMonths = await months.apply(before, rec, aiMedia);
      if (records.length > MAX_RECORDS) records.splice(0, records.length - MAX_RECORDS);
      // one write: records and monthly aggregates can never get out of step
      await chrome.storage.local.set({ records, topicMonths });
      await updateBadge(records);
    });
    return this.queue;
  },
  /** Runs on the same queue as record(): a pending update can never resurrect cleared data. */
  clear(): Promise<number> {
    let n = 0;
    this.queue = this.queue.then(async () => {
      n = (await this.all()).length;
      await chrome.storage.local.set({ records: [], topicMonths: [] });
      await updateBadge([]);
    });
    return this.queue.then(() => n);
  },
};

/** Older results without `overall`: derive a level from the signals so the dashboard still counts them. */
function levelFromSignals(result: AnalysisResult): IntensityLevel {
  const max = Math.max(0, ...result.signals.map((s) => s.score));
  return max >= 0.85 ? "high" : max >= 0.65 ? "medium" : max >= 0.5 ? "low" : "none";
}

/** "session" = since the browser was opened. chrome.storage.session survives service-worker restarts, not a browser restart. */
async function sessionStart(): Promise<number> {
  const { sessionStart } = await chrome.storage.session.get("sessionStart");
  if (typeof sessionStart === "number") return sessionStart;
  const now = Date.now();
  await chrome.storage.session.set({ sessionStart: now });
  return now;
}

async function updateBadge(records: ExposureRecord[]): Promise<void> {
  const since = await sessionStart();
  const high = records.filter((r) => r.t >= since && r.level === "high").length;
  await chrome.action.setBadgeBackgroundColor({ color: "#f4384a" });
  await chrome.action.setBadgeText({ text: high ? String(high) : "" });
}

async function windowStart(window: StatsWindow): Promise<number> {
  if (window === "session") return sessionStart();
  if (window === "today") return new Date().setHours(0, 0, 0, 0);
  if (window === "7d") return Date.now() - 7 * 24 * 3600 * 1000;
  return 0;
}

async function stats(window: StatsWindow): Promise<FeedStats> {
  const since = await windowStart(window);
  const records = (await log.all()).filter((r) => r.t >= since);

  const byLevel: FeedStats["byLevel"] = { none: 0, low: 0, medium: 0, high: 0 };
  const bySignal: FeedStats["bySignal"] = {};
  const byGroup: FeedStats["byGroup"] = { political: 0, rhetoric: 0, credibility: 0, synthetic: 0 };
  const byPlatform: FeedStats["byPlatform"] = {};
  const authors = new Map<string, { author: string; platform: ExposureRecord["platform"]; items: number; flagged: number; signals: Map<SignalKey, number> }>();

  for (const r of records) {
    byLevel[r.level]++;
    byPlatform[r.platform] = (byPlatform[r.platform] ?? 0) + 1;
    const groups = new Set<keyof FeedStats["byGroup"]>();
    for (const k of r.signals) {
      bySignal[k] = (bySignal[k] ?? 0) + 1;
      groups.add(SIGNALS[k].group);
    }
    for (const g of groups) byGroup[g]++;

    const id = `${r.platform}:${r.author}`;
    const a = authors.get(id) ?? { author: r.author, platform: r.platform, items: 0, flagged: 0, signals: new Map() };
    a.items++;
    if (r.level === "medium" || r.level === "high") {
      a.flagged++;
      for (const k of r.signals) a.signals.set(k, (a.signals.get(k) ?? 0) + 1);
    }
    authors.set(id, a);
  }

  const topSources = [...authors.values()]
    .filter((a) => a.flagged > 0)
    .sort((a, b) => b.flagged - a.flagged || b.items - a.items)
    .slice(0, 5)
    .map(({ author, platform, items, flagged, signals }) => ({
      author,
      platform,
      items,
      flagged,
      topSignal: [...signals.entries()].sort((a, b) => b[1] - a[1])[0]?.[0],
    }));

  const total = records.length;
  return {
    window,
    since,
    total,
    byLevel,
    bySignal,
    byGroup,
    byPlatform,
    topSources,
    flaggedShare: total ? (byLevel.medium + byLevel.high) / total : 0,
  };
}

// ── v0.3: monthly topic history ─────────────────────────────────────────────────────
// The record log above is capped (3,000 items ≈ a few days of heavy scrolling), so months are kept as compact
// aggregates: one TopicMonth per calendar month, updated by the DIFFERENCE between a record's old and new version
// (a live video re-scored ten times still counts once). Never leaves the browser.
const MAX_MONTHS = 24;
/** bookkeeping fields stored on an ExposureRecord once it has been counted into a month */
type Counted = { m?: string; ai?: boolean };
const monthOf = (t: number) => new Date(t).toISOString().slice(0, 7);
const flaggedLevel = (l?: IntensityLevel) => l === "medium" || l === "high";

const months = {
  async all(): Promise<TopicMonth[]> {
    const { topicMonths } = await chrome.storage.local.get("topicMonths");
    return (topicMonths as TopicMonth[] | undefined) ?? [];
  },
  /**
   * Called inside the log queue, so updates are serialized. Returns the new list; the caller writes it together
   * with the records. A record remembers which month it was counted in (`m`) and whether it had AI media (`ai`):
   * only a record that was really counted is subtracted again (records from before v0.3 were never counted).
   */
  async apply(before: ExposureRecord | undefined, after: ExposureRecord, aiMedia: boolean): Promise<TopicMonth[]> {
    const all = await this.all();
    const key = monthOf(after.t);
    let m = all.find((x) => x.month === key);
    if (!m) {
      m = { month: key, total: 0, flagged: 0, byTopic: {}, byPlatform: {}, bySignal: {}, aiMedia: 0 };
      all.push(m);
      all.sort((a, b) => a.month.localeCompare(b.month));
      if (all.length > MAX_MONTHS) all.splice(0, all.length - MAX_MONTHS);
    }
    const add = (r: ExposureRecord, sign: 1 | -1, ai: boolean) => {
      const flagged = flaggedLevel(r.level);
      m!.total += sign;
      if (flagged) m!.flagged += sign;
      m!.byPlatform[r.platform] = (m!.byPlatform[r.platform] ?? 0) + sign;
      for (const k of r.signals) m!.bySignal[k] = (m!.bySignal[k] ?? 0) + sign;
      for (const t of r.topics?.length ? r.topics : (["other"] as const)) {
        const cur = m!.byTopic[t] ?? { items: 0, flagged: 0 };
        cur.items += sign;
        if (flagged) cur.flagged += sign;
        m!.byTopic[t] = cur;
      }
      if (ai) m!.aiMedia += sign;
    };
    const prev = before as (ExposureRecord & Counted) | undefined;
    if (prev?.m === key) add(prev, -1, Boolean(prev.ai));
    Object.assign(after as ExposureRecord & Counted, { m: key, ai: aiMedia });
    add(after, 1, aiMedia);
    // guard against drift (e.g. a record counted in an older month): never show negative counts
    for (const [k, v] of Object.entries(m.bySignal)) if ((v ?? 0) < 0) m.bySignal[k as SignalKey] = 0;
    m.total = Math.max(0, m.total);
    m.flagged = Math.max(0, m.flagged);
    return all;
  },
  async last(n: number): Promise<TopicMonth[]> {
    return (await this.all()).slice(-Math.max(1, Math.min(MAX_MONTHS, n)));
  },
};

// ── v0.3: fact-checks, AI-media frames ─────────────────────────────────────────────────
const factCache = new Map<string, FactCheckResult>();

async function factCheck(req: FactCheckRequest): Promise<FactCheckResult> {
  const settings = await getSettings();
  const t0 = Date.now();
  const offline = (summary: string): FactCheckResult => ({ claim: req.claim, verdict: "unverifiable", confidence: 0, summary, sources: [], checkedAt: Date.now(), latencyMs: 0, status: "offline" });
  if (!settings.enabled) return offline("Fedo is switched off.");
  if (!featuresOf(settings).factCheck) return offline("Fact-checks are switched off in the Fedo settings.");
  // Local mode promises that nothing leaves the browser → no web search, say so instead.
  if ((settings.mode ?? "local") === "local") return offline("Fact-checks search the web, so they need the Cloud mode (Fedo popup → Analysis → Cloud).");
  // The same sentence can be true about one subject and false about another ("It doubled last year"): the key
  // carries everything the checker sees, not just the claim.
  const key = JSON.stringify([req.claim.trim().toLowerCase(), req.context?.trim() ?? "", req.url ?? "", req.lang ?? ""]);
  const hit = factCache.get(key);
  if (hit && Date.now() - hit.checkedAt < 6 * 3600_000) return hit;
  const res = await factChecker.check(req).catch((e): FactCheckResult => ({ ...offline(String(e?.message ?? e)), status: "error", latencyMs: Date.now() - t0 }));
  if (res.status === "web") factCache.set(key, res);
  if (factCache.size > 200) factCache.delete(factCache.keys().next().value!);
  return res;
}

async function checkFrames(frames: VideoFrames, item?: FeedItem): Promise<MediaVerdict> {
  const settings = await getSettings();
  const none: MediaVerdict = { mediaIndex: frames.mediaIndex, type: "video", aiScore: 0, label: "unknown", provider: "vision" };
  if (!settings.enabled || !featuresOf(settings).mediaCheck) return none;
  // Local mode: only the platform's own label may be used (no network).
  if ((settings.mode ?? "local") === "local") return item?.labels?.aiGenerated ? mediaChecker.checkFrames(frames, item) : none;
  return mediaChecker.checkFrames(frames, item);
}

// ── v0.3: run Fedo on any page, on request ─────────────────────────────────────────────
// No permanent access to every site: `activeTab` grants the current tab for this one click (popup button or
// context menu). The content script reads the flag below and treats the page as an article / a selection.
async function injectInto(tabId: number, flags: { web?: boolean; selection?: string; frameId?: number }): Promise<boolean> {
  const frameId = flags.frameId ?? 0;
  const target = { tabId, frameIds: [frameId] };
  const [{ result: loaded } = { result: false }] = await chrome.scripting.executeScript({
    target,
    func: () => Boolean((window as unknown as { __FEDO_LOADED__?: boolean }).__FEDO_LOADED__),
  });
  if (!loaded) await chrome.scripting.executeScript({ target, files: ["content.js"] });
  // The action travels through extension messaging to exactly the frame it was meant for, never through the page
  // (a DOM event would be readable by the site and by the parent page of an iframe). The content script registers
  // its listener synchronously and answers once the action really started, so nothing is lost or reported falsely.
  const message = flags.selection ? { type: "fedo/selection", text: flags.selection } : { type: "fedo/webPage" };
  const ack = (await chrome.tabs.sendMessage(tabId, message, { frameId })) as { started?: boolean } | undefined;
  return ack?.started === true;
}

async function analyzeActiveTab(): Promise<{ injected: boolean; reason?: string }> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https?:/.test(tab.url ?? "")) return { injected: false, reason: "This page cannot be analyzed (browser or extension page)." };
  const settings = await getSettings();
  if (!settings.enabled) return { injected: false, reason: "Fedo is switched off." };
  if (!featuresOf(settings).webPages) return { injected: false, reason: "Page checks are switched off in the settings." };
  try {
    const started = await injectInto(tab.id, { web: true });
    return started ? { injected: true } : { injected: false, reason: "not-started" /* the popup words it in the reader's language */ };
  } catch (e) {
    return { injected: false, reason: String((e as Error)?.message ?? e) };
  }
}

const MENU_ID = "fedo-check-selection";
const MENU_TITLE: Record<Lang, string> = { en: "Check with Fedo: “%s”", de: "Mit Fedo prüfen: „%s“" };
/** The popup's Language choice (UI-owned key `fedo.ui.prefs`, read-only here), "auto" = the browser's language. */
const PREFS_KEY = "fedo.ui.prefs";
async function menuLang(): Promise<Lang> {
  const got = await chrome.storage.local.get(PREFS_KEY).catch(() => ({} as Record<string, unknown>));
  const pref = (got[PREFS_KEY] as { lang?: string } | undefined)?.lang;
  return resolveLang(pref, chrome.i18n?.getUILanguage?.());
}
// Created on install AND on every browser start: Firefox (event page) does not keep menus across restarts.
// Promise style (no callback): Firefox's promise-based `browser` namespace is used there (see scripts/build.mjs).
const createMenu = () =>
  Promise.resolve(chrome.contextMenus.removeAll())
    .catch(() => {})
    .then(menuLang)
    .then((lang) => {
      chrome.contextMenus.create({ id: MENU_ID, title: MENU_TITLE[lang], contexts: ["selection"] });
    });
// iOS Safari has no context menus: everything else (the message router below) must still register.
if (chrome.contextMenus) {
  chrome.runtime.onInstalled.addListener(createMenu);
  chrome.runtime.onStartup.addListener(createMenu);
  // a new Language choice in the popup renames the menu entry right away
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[PREFS_KEY]) return;
    const before = (changes[PREFS_KEY].oldValue as { lang?: string } | undefined)?.lang;
    const after = (changes[PREFS_KEY].newValue as { lang?: string } | undefined)?.lang;
    if (before !== after) void menuLang().then((lang) => chrome.contextMenus.update(MENU_ID, { title: MENU_TITLE[lang] })).catch(() => {});
  });
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== MENU_ID || !tab?.id || !info.selectionText) return;
    injectInto(tab.id, { selection: info.selectionText.slice(0, 5000) /* the checker itself answers honestly when a selection is too long */, frameId: info.frameId }).catch((e) => console.warn("[fedo] selection check failed", e));
  });
}

// ── routing ──────────────────────────────────────────────────────────────────────────

async function handle(req: Request): Promise<unknown> {
  switch (req.type) {
    case "fedo/analyze":
      return analyze(req.input);
    case "fedo/transcribe": {
      // Local mode promises that nothing leaves the browser: no audio upload, even when a key is configured.
      const st = await getSettings();
      if (!st.enabled || (st.mode ?? "local") !== "cloud") return { configured: false, text: "", segments: [] };
      return transcriber.transcribe(req.chunk);
    }
    case "fedo/getSettings":
      return getSettings();
    case "fedo/setSettings":
      return writeSettings(req.settings);
    case "fedo/getStats":
      return stats(req.window);
    case "fedo/getRecords":
      return log.all();
    case "fedo/clearStats":
      return { cleared: await log.clear() };
    case "fedo/factCheck":
      return factCheck(req.req);
    case "fedo/checkFrames":
      return checkFrames(req.frames, req.item);
    case "fedo/getTopicHistory":
      return months.last(req.months);
    case "fedo/analyzeActiveTab":
      return analyzeActiveTab();
  }
}

chrome.runtime.onMessage.addListener((req: Request, _sender, sendResponse: (r: Response<unknown>) => void) => {
  handle(req)
    .then((data) => sendResponse({ ok: true, data }))
    .catch((e) => sendResponse({ ok: false, error: String(e?.message ?? e) }));
  return true; // async response
});

void sessionStart().then(() => log.all().then(updateBadge));
console.log("[fedo] background ready (" + __FEDO_TARGET__ + "), cloud analyzer:", __FEDO_CONFIG__.mode, "· speech-to-text:", __FEDO_CONFIG__.sttApiUrl ? "on" : "off", "· fact-check:", __FEDO_CONFIG__.factCheckApiUrl ? "on" : "off");
