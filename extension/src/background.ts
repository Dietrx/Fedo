/**
 * GLUE — background service worker. Hosts the AI path (API keys & network live here, not in the page).
 * Keep this file thin: routing, caching, and the exposure log for the popup dashboard.
 * Scoring logic belongs in ai/, rendering in ui/.
 */
import {
  DEFAULT_SETTINGS,
  PICTURE_BUDGET_KEY,
  SPEECH_BUDGET_KEY,
  UI_PREFS_KEY,
  type Lang,
  SIGNALS,
  featuresOf,
  type FactCheckRequest,
  type FactCheckResult,
  type FeedItem,
  type MediaVerdict,
  type PictureBudget,
  type PictureCheck,
  type PictureCheckRequest,
  type SpeechBudget,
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
import { sendTab, type LinkCheckStart, type PageCheckCode, type Request, type Response } from "@contracts/messages";
import { applySeen, calibrateResult, createAnalyzer, createFactChecker, createMediaChecker, createPictureAnswerer, createScreenReader, createTranscriber, setDetectorEnabled } from "../../ai";
import { createBatcher } from "./batch";
import { createFactCache } from "./fact-cache";
import { normalizeLink, untilStarted } from "./link-check";
import { createPictureBudget } from "./picture-budget";
import { checkerRequest } from "./picture-gate";
import { lookUnanswered } from "./post-memory";
import { readerLang } from "./reader-lang";
import { createSeenTexts, newSalt } from "./seen-texts";
import { SPEECH_SEC_PER_DAY, createSpeechBudget, createSpeechGate } from "./speech-budget";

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
  return Promise.reject(new DOMException("Contra: Cloud mode is off, request not sent", "AbortError"));
};
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.settings) live = { ...DEFAULT_SETTINGS, ...(changes.settings.newValue as Partial<Settings> | undefined) };
  if (changes[UI_PREFS_KEY]) {
    prefsValue = changes[UI_PREFS_KEY].newValue;
    prefsFresh = true;
  }
});

// ── the reader's language ────────────────────────────────────────────────────────────
// ONE resolver and ONE source for the whole extension: the popup's Language choice (UI-owned key, read-only here), and
// for "Automatic" `navigator.language`, the same value the overlay, the popup, the dashboard and the tools page use.
// Everything a model writes for the reader is asked for in this language, and it is part of the analysis cache key.
/** The value under UI_PREFS_KEY: read once, then kept current by the storage listener above. */
let prefsValue: unknown;
/** a change arrived: a first read that is still on its way must not overwrite the newer value */
let prefsFresh = false;
let prefsRead: Promise<void> | undefined;
async function prefs(): Promise<unknown> {
  await (prefsRead ??= chrome.storage.local
    .get(UI_PREFS_KEY)
    .then((got) => {
      if (!prefsFresh) prefsValue = got[UI_PREFS_KEY];
    })
    .catch(() => {
      prefsRead = undefined; // try again with the next question
    }));
  return prefsValue;
}
// UNVERIFIED: `navigator.language` in the Safari and Firefox background context, hence the fallback to the UI language.
const browserTag = (): string | undefined => (typeof navigator !== "undefined" && navigator.language) || chrome.i18n?.getUILanguage?.() || undefined;
const currentLang = async (): Promise<Lang> => readerLang(await prefs(), browserTag());

// Firefox: revoking the "website content" data permission in about:addons switches Cloud off right away.
chrome.permissions?.onRemoved?.addListener((removed) => {
  const dc = (removed as { data_collection?: string[] }).data_collection;
  if (!dc?.includes("websiteContent")) return;
  void getSettings().then((st) => (st.mode === "cloud" ? chrome.storage.local.set({ settings: { ...st, mode: "local" } }) : undefined));
});

// ── analyzers ────────────────────────────────────────────────────────────────────────
// "local" never talks to the network. "cloud" is Jev when the build has a key, else local too.
// Contra round 2: ONE ceiling for every automatic paid picture request (the look with a post, a single picture, video
// stills, text in video frames, the detector): 20 a minute (burst 10) and 600 a day. Each path asks `take(n)` right before
// it sends. The day's count is kept in chrome.storage.local, where the popup reads it ("Pictures checked today").
const pictureBudget = createPictureBudget({
  perMinute: 20,
  burst: 10,
  perDay: 600,
  load: () => chrome.storage.local.get(PICTURE_BUDGET_KEY).then((got) => got[PICTURE_BUDGET_KEY] as PictureBudget | undefined),
  save: (b) => void chrome.storage.local.set({ [PICTURE_BUDGET_KEY]: b }).catch((e) => console.debug("[fedo] picture budget not saved", String(e?.message ?? e))),
});
const analyzers = {
  local: createAnalyzer({ mode: "mock" }),
  cloud: createAnalyzer({ ...__FEDO_CONFIG__, pictureBudget }),
};
const transcriber = createTranscriber(__FEDO_CONFIG__);
// Contra: ONE ceiling for paid speech-to-text: 60 minutes of video sound per local day (a video has its own ceiling of
// 180 s in scraper/video.ts). Every `fedo/transcribe` goes through the gate, which takes the seconds of the piece before it
// is sent and answers `limit: "day"` instead of sending once the day is used up (speech-budget.ts). The day's count is kept
// in chrome.storage.local, where the popup reads it ("Video speech heard today").
const speechBudget = createSpeechBudget({
  perDaySec: SPEECH_SEC_PER_DAY,
  load: () => chrome.storage.local.get(SPEECH_BUDGET_KEY).then((got) => got[SPEECH_BUDGET_KEY] as SpeechBudget | undefined),
  save: (b) => void chrome.storage.local.set({ [SPEECH_BUDGET_KEY]: b }).catch((e) => console.debug("[fedo] speech budget not saved", String(e?.message ?? e))),
});
const transcribeWithinBudget = createSpeechGate({ budget: speechBudget, transcribe: (chunk) => transcriber.transcribe(chunk) });
const factChecker = createFactChecker(__FEDO_CONFIG__);
const mediaChecker = createMediaChecker({ ...__FEDO_CONFIG__, pictureBudget });
// A check the reader starts by hand on the tools page: its click is its own limit, and the tools page has no message for
// a used-up day. So it is held only by the per-minute bucket and is not counted in the day.
const handChecker = createMediaChecker({ ...__FEDO_CONFIG__, pictureBudget: { take: (n) => pictureBudget.takeByHand(n) } });
// A check the reader starts on a picture ("Check for AI" on the page, the tools page): its OWN per-minute bucket, so that a burst of automatic looks never refuses the reader's click. Not stored, not counted in the day.
const handPictureBudget = createPictureBudget({ perMinute: 20, burst: 10, perDay: 600 });
const pictureAnswerer = createPictureAnswerer({ ...__FEDO_CONFIG__, pictureBudget: { take: (n) => handPictureBudget.takeByHand(n) } });
const screenReader = createScreenReader({ ...__FEDO_CONFIG__, pictureBudget });

// Contra round 2: how often the same text was seen in this browser session and from how many accounts (seen-texts.ts).
// Hashes only, never sent anywhere; a copy in chrome.storage.session survives a service-worker restart, not a browser restart.
// UNVERIFIED: chrome.storage.session in the background of every target browser. Without it the count lives in memory only.
const SEEN_TEXTS_KEY = "fedo.seen.texts";
const sessionStore: chrome.storage.StorageArea | undefined = chrome.storage?.session;
console.debug("[fedo] repeat count kept in", sessionStore ? "session storage" : "memory only");
const seenTexts = createSeenTexts({
  salt: newSalt(),
  ...(sessionStore
    ? {
        load: () => sessionStore.get(SEEN_TEXTS_KEY).then((got) => got[SEEN_TEXTS_KEY]),
        save: (state) => void sessionStore.set({ [SEEN_TEXTS_KEY]: state }).catch((e) => console.debug("[fedo] repeat count not saved", String(e?.message ?? e))),
      }
    : {}),
});
let seenFailed = false;
/** Raw analyzer results (before calibration), so switching calibration on or off also applies to cached posts. */
const cache = new Map<string, AnalysisResult>();
/**
 * Cloud results that were NOT cached because the picture look gave no answer (refused by the per-minute bucket, or slower
 * than the wait): cache key → how often. Such a result has the text only; cached, it would be final and the text inside
 * the picture would never be read for that post. The page script asks such a post once more when it is mounted again
 * (post-memory.ts `retryOnRemount`); the look is then free from the vision cache or takes the budget anew.
 * Bounded, so a picture nobody can ever look at does not make its post a paid request on every page load: after
 * MAX_LOOK_MISSES results without a look the result is cached as it is.
 */
const lookMisses = new Map<string, number>();
const MAX_LOOK_MISSES = 2;
/** The day's picture ceiling is reached: no look can answer today, so a result without one is cached like any other. */
const picturesUsedUp = () => {
  const b = pictureBudget.snapshot();
  return b.used >= b.limit;
};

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
  // The reader's language travels with every analysis, and every cache that holds model-written text carries it:
  // a language change asks again instead of showing a sentence in the old language.
  const lang = await currentLang();
  const asked: AnalysisInput = { ...input, lang };
  const key = `${mode}:${lang}:${input.item.id}`;
  // Posts are immutable → cache. Transcripts change → always re-analyze.
  let raw = input.kind === "post" ? cache.get(key) : undefined;
  if (!raw) {
    raw = withCoverage(asked, await analyzers[mode].analyze(asked));
    // A cloud request refused by the gate falls back to the local engine: never cache that under "cloud".
    if (input.kind === "post" && (mode === "local" || raw.source !== "local")) {
      // "No answer" from the picture look is not a result to keep either (see `lookMisses`).
      const misses = mode === "cloud" && lookUnanswered(input.item, raw) && !picturesUsedUp() ? (lookMisses.get(key) ?? 0) + 1 : 0;
      if (misses >= 1 && misses <= MAX_LOOK_MISSES) {
        lookMisses.set(key, misses);
        if (lookMisses.size > 2000) lookMisses.delete(lookMisses.keys().next().value!);
      } else cache.set(key, raw);
    }
  }
  const result = featuresOf(settings).calibration ? calibrateResult(raw) : raw;
  // The repeat count is applied AFTER the cache: it changes with every post, the cached result must not freeze it.
  // Local mode too (nothing leaves the browser). What the count means is decided in ai/slop.ts.
  let shown = result;
  if (input.kind === "post") {
    try {
      shown = applySeen(result, input.item, await seenTexts.note(input.item));
    } catch (e) {
      if (!seenFailed) console.debug("[fedo] repeat count failed, results go on without it", e);
      seenFailed = true;
    }
  }
  // The user's own draft is not feed exposure → never logged. Not awaited: the result never waits for storage. The log
  // collects records and writes them in one go (see `log` below); readers of the log flush it first, so they are never behind.
  if (input.item.kind !== "draft") log.record(input, shown);
  return shown;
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
// One record per item id (upserted, so a live video keeps its latest scores), capped, in chrome.storage.local.
// Records are collected for LOG_FLUSH_MS and written in one go (batch.ts): one read and one write of the whole list per
// flush, not per post. Every write is sent to every open tab with old and new value, and the list holds up to 3,000
// records. Flushes run one after another, so parallel analyses can't lose each other. 5 s is far inside the service
// worker's 30 s idle window; readers (stats, dashboard, topic history) flush first.
const MAX_RECORDS = 3000;
const LOG_FLUSH_MS = 5000;
const asList = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** All waiting records in ONE read and ONE write: upsert in arrival order (the first-seen time is kept), months counted alongside. */
async function flushRecords(items: { rec: ExposureRecord; aiMedia: boolean }[]): Promise<void> {
  const got = await chrome.storage.local.get(["records", "topicMonths"]);
  const records = asList<ExposureRecord>(got.records);
  const topicMonths = asList<TopicMonth>(got.topicMonths);
  const at = new Map<string, number>();
  records.forEach((r, i) => at.set(r.itemId, i));
  for (const { rec, aiMedia } of items) {
    const i = at.get(rec.itemId);
    const before = i !== undefined ? records[i] : undefined;
    if (i !== undefined && before) {
      rec.t = before.t; // keep the first-seen time, refresh the scores
      records[i] = rec;
    } else {
      at.set(rec.itemId, records.length);
      records.push(rec);
    }
    months.apply(topicMonths, before, rec, aiMedia);
  }
  if (records.length > MAX_RECORDS) records.splice(0, records.length - MAX_RECORDS);
  // one write: records and monthly aggregates can never get out of step
  await chrome.storage.local.set({ records, topicMonths });
}
const recordBatch = createBatcher<{ rec: ExposureRecord; aiMedia: boolean }>({ delayMs: LOG_FLUSH_MS, flush: flushRecords });
// Firefox (event page) says when it is about to unload: what waits is written first. Chrome's worker stays awake past the flush anyway.
chrome.runtime.onSuspend?.addListener(() => void recordBatch.flushNow());

const log = {
  async all(): Promise<ExposureRecord[]> {
    await recordBatch.flushNow();
    const { records } = await chrome.storage.local.get("records");
    return asList<ExposureRecord>(records);
  },
  /** Collects the record; it is written with the next flush (at most LOG_FLUSH_MS later). */
  record(input: AnalysisInput, result: AnalysisResult): void {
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
    recordBatch.add({ rec, aiMedia });
  },
  /**
   * What waits is dropped first, then the empty lists are written on the flush chain: a flush that already runs ends
   * before, so it can never bring cleared data back. The count is of the stored records. A failed write rejects.
   */
  clear(): Promise<number> {
    recordBatch.clear();
    let n = 0;
    return recordBatch
      .queue(async () => {
        n = asList((await chrome.storage.local.get("records")).records).length;
        await chrome.storage.local.set({ records: [], topicMonths: [] });
      })
      .then(() => n);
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

/**
 * No number on the toolbar icon: a running count of "high" posts drew the eye on every page and was rewritten for every post.
 * The popup and the dashboard show the numbers. Called once at start-up, so a badge left by an older version goes away.
 */
async function updateBadge(): Promise<void> {
  await chrome.action.setBadgeText({ text: "" });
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
   * Called inside the log's flush (flushRecords), so updates are serialized. Works on `all` in memory (no storage read here)
   * and returns it; the caller writes it together with the records. A record remembers which month it was counted in (`m`)
   * and whether it had AI media (`ai`): only a record that was really counted is subtracted again (records from before v0.3
   * were never counted).
   */
  apply(all: TopicMonth[], before: ExposureRecord | undefined, after: ExposureRecord, aiMedia: boolean): TopicMonth[] {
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
    await recordBatch.flushNow(); // the dashboard's history is never behind the overlay either
    return (await this.all()).slice(-Math.max(1, Math.min(MAX_MONTHS, n)));
  },
};

// ── v0.3: fact-checks, AI-media frames ─────────────────────────────────────────────────
// The summary stays EMPTY on every refusal and on an error: the card words the status in the reader's language
// (an English sentence from here would be printed under the translated one).
const factOffline = (req: FactCheckRequest): FactCheckResult => ({ claim: req.claim, verdict: "unverifiable", confidence: 0, summary: "", sources: [], checkedAt: Date.now(), latencyMs: 0, status: "offline" });
// A fact-check is a paid web search: a finished one is kept for six hours, and one that is on its way is shared by
// every caller that asks the same thing meanwhile (fact-cache.ts), so a second Enter or click sends nothing.
const factCache = createFactCache(
  (req) => {
    const t0 = Date.now();
    return factChecker.check(req).catch((e): FactCheckResult => {
      console.warn("[fedo] fact-check failed", String(e?.message ?? e)); // stays here: the error text is not sent to the page
      return { ...factOffline(req), status: "error", latencyMs: Date.now() - t0 };
    });
  },
  { ttlMs: 6 * 3600_000, max: 200 },
);

async function factCheck(req: FactCheckRequest): Promise<FactCheckResult> {
  const settings = await getSettings();
  // switched off · fact-checks switched off in the settings · Local mode (nothing leaves the browser → no web search)
  if (!settings.enabled) return factOffline(req);
  if (!featuresOf(settings).factCheck) return factOffline(req);
  if ((settings.mode ?? "local") === "local") return factOffline(req);
  return factCache.check(req);
}

async function checkFrames(frames: VideoFrames, item?: FeedItem): Promise<MediaVerdict> {
  const settings = await getSettings();
  const none: MediaVerdict = { mediaIndex: frames.mediaIndex, type: "video", aiScore: 0, label: "unknown", provider: "vision" };
  if (!settings.enabled || !featuresOf(settings).mediaCheck) return none;
  // Local mode: no frame leaves the browser, so nothing is checked here. The analyzer's own result already carries the
  // platform's label and what someone says about the media; "not checked" never replaces those (the page script folds by tier).
  if ((settings.mode ?? "local") === "local") return none;
  return mediaChecker.checkFrames(frames, item, await currentLang());
}

// ── Contra: one picture, one link ───────────────────────────────────────────────────────
/** largest `original` that is passed on: 10 MB as base64 */
const MAX_ORIGINAL_CHARS = 14_000_000;
const MAX_PREVIEW_CHARS = 3_000_000;
/** a picture given by address instead of bytes (pictures of a web page whose host lets nobody read the bytes) */
const MAX_ADDRESS_CHARS = 2_000;

/**
 * ONE picture: a file from the tools page, or a picture of the page from the content script. Never goes through
 * analyze(): a picture is not feed exposure and must not appear in the exposure log.
 * Local mode still reads what the file says about its own origin (no network); the model part answers "needs-cloud".
 */
async function checkPicture(picture: PictureCheckRequest): Promise<PictureCheck> {
  const settings = await getSettings();
  const given: Partial<Record<keyof PictureCheckRequest, unknown>> = picture && typeof picture === "object" ? picture : {};
  const mediaIndex = typeof given.mediaIndex === "number" ? given.mediaIndex : undefined;
  const none = (why: NonNullable<PictureCheck["why"]>): PictureCheck => ({
    estimate: "not_checked",
    why,
    verdict: { mediaIndex: mediaIndex ?? 0, type: "image", aiScore: 0, label: "unknown", provider: "vision" },
  });
  if (!settings.enabled) return none("off");
  if (!featuresOf(settings).mediaCheck) return none("feature-off");
  // Only what the contract names is passed on, and only in a size and form the checker is meant to see.
  const original = typeof given.original === "string" && given.original.length <= MAX_ORIGINAL_CHARS ? given.original : undefined;
  let preview = typeof given.preview === "string" && given.preview.length <= MAX_PREVIEW_CHARS ? given.preview : undefined;
  if (preview && !preview.startsWith("data:image/") && !(preview.startsWith("https://") && preview.length <= MAX_ADDRESS_CHARS)) preview = undefined;
  // No item id = a file from the tools page, started by hand: not held by the day's ceiling (see `handChecker`).
  const checker = typeof given.itemId === "string" ? mediaChecker : handChecker;
  if (!checker.checkPicture) return none("setup");
  if (!preview && !original) return none("bad-file");
  const mode = (settings.mode ?? "local") === "cloud" ? "cloud" : "local";
  // The confirm look belongs to a picture of a post: never for a file from the tools page (no item id). The rule and its
  // test are in picture-gate.ts (`checkerRequest`).
  const lang = typeof given.lang === "string" ? given.lang : await currentLang();
  if (given.explain === true) return pictureAnswerer.answer({ ...(preview ? { preview } : {}), ...(original ? { original } : {}), lang, explain: true, evidence: given.evidence as PictureCheckRequest["evidence"], ...(typeof given.deadlineAt === "number" ? { deadlineAt: given.deadlineAt } : {}) }, { model: mode === "cloud" });
  const req = checkerRequest({ preview, original, lang, itemId: given.itemId, mediaIndex, confirm: given.confirm });
  return checker.checkPicture(req, { model: mode === "cloud" });
}

/**
 * "Fact-check a link": open the link in a new tab and start the page check there, where the content script already
 * runs (the feeds and the built-in news sites). This asks the browser for NO new permission and injects NOTHING: on
 * every other site the answer is `started: false` and the tools page tells the reader to press "Check this page" in
 * that tab (that click grants `activeTab`, as before). The page is not fetched and not read here.
 */
async function checkLink(url: string): Promise<LinkCheckStart> {
  const link = normalizeLink(url);
  if (!link) return { opened: false, reason: "bad-url" };
  const settings = await getSettings();
  if (!settings.enabled) return { opened: false, reason: "off" };
  if (!featuresOf(settings).webPages) return { opened: false, reason: "feature-off" };
  let tabId: number | undefined;
  try {
    tabId = (await chrome.tabs.create({ url: link, active: true })).id;
  } catch (e) {
    console.warn("[fedo] checkLink: the tab could not be opened", String((e as Error)?.message ?? e));
    return { opened: false };
  }
  // UNVERIFIED: the worker staying awake for the 6 s (12 tries x 500 ms) inside this message handler. So nothing here
  // may throw; a failure is "not started", and the reader can still press "Check this page" in the new tab.
  let started = false;
  try {
    // a rejected sendTab = no content script in that tab (yet) = not yet
    if (tabId !== undefined) started = await untilStarted(async () => (await sendTab(tabId, { type: "fedo/webPage" })).started === true, { tries: 12 });
  } catch {
    started = false;
  }
  console.debug("[fedo] checkLink", started ? "started" : "not started"); // never the address
  return { opened: true, started };
}

// ── v0.3: run Fedo on any page, on request ─────────────────────────────────────────────
// No permanent access to every site: `activeTab` grants the current tab for this one click (popup button or
// context menu). The content script reads the flag below and treats the page as an article / a selection.
async function injectInto(tabId: number, flags: { web?: boolean; selection?: string; frameId?: number; picture?: string }): Promise<boolean> {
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
  const message = flags.selection ? { type: "fedo/selection", text: flags.selection } : flags.picture ? { type: "fedo/pictureAt", src: flags.picture } : { type: "fedo/webPage" };
  const ack = (await chrome.tabs.sendMessage(tabId, message, { frameId })) as { started?: boolean } | undefined;
  return ack?.started === true;
}

/** `code` = why it did not start, for the popup to word in the reader's language; `reason` keeps the old English text / the error message. */
async function analyzeActiveTab(): Promise<{ injected: boolean; reason?: string; code?: PageCheckCode }> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https?:/.test(tab.url ?? "")) return { injected: false, code: "no-page", reason: "This page cannot be analyzed (browser or extension page)." };
  const settings = await getSettings();
  if (!settings.enabled) return { injected: false, code: "off", reason: "Contra is switched off." };
  if (!featuresOf(settings).webPages) return { injected: false, code: "feature-off", reason: "Page checks are switched off in the settings." };
  try {
    const started = await injectInto(tab.id, { web: true });
    return started ? { injected: true } : { injected: false, code: "not-started", reason: "not-started" };
  } catch (e) {
    return { injected: false, code: "error", reason: String((e as Error)?.message ?? e) };
  }
}

const MENU_ID = "fedo-check-selection";
const MENU_TITLE: Record<Lang, string> = { en: "Check with Contra: “%s”", de: "Mit Contra prüfen: „%s“" };
const PICTURE_MENU_ID = "fedo-check-picture";
const PICTURE_MENU_TITLE: Record<Lang, string> = { en: "Check with Contra: is this picture AI?", de: "Mit Contra prüfen: Ist dieses Bild KI?" };
/** The menu title follows the reader's language like everything else (see `currentLang` above). */
const menuLang = currentLang;
// Created on install AND on every browser start: Firefox (event page) does not keep menus across restarts.
// Promise style (no callback): Firefox's promise-based `browser` namespace is used there (see scripts/build.mjs).
const createMenu = () =>
  Promise.resolve(chrome.contextMenus.removeAll())
    .catch(() => {})
    .then(menuLang)
    .then((lang) => {
      chrome.contextMenus.create({ id: MENU_ID, title: MENU_TITLE[lang], contexts: ["selection"] });
      chrome.contextMenus.create({ id: PICTURE_MENU_ID, title: PICTURE_MENU_TITLE[lang], contexts: ["image"] });
    });
// iOS Safari has no context menus: everything else (the message router below) must still register.
if (chrome.contextMenus) {
  chrome.runtime.onInstalled.addListener(createMenu);
  chrome.runtime.onStartup.addListener(createMenu);
  // a new Language choice in the popup renames the menu entry right away
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[UI_PREFS_KEY]) return;
    const before = readerLang(changes[UI_PREFS_KEY].oldValue, browserTag());
    const after = readerLang(changes[UI_PREFS_KEY].newValue, browserTag());
    if (before !== after) void Promise.resolve(chrome.contextMenus.update(MENU_ID, { title: MENU_TITLE[after] })).catch(() => {});
    if (before !== after) void Promise.resolve(chrome.contextMenus.update(PICTURE_MENU_ID, { title: PICTURE_MENU_TITLE[after] })).catch(() => {});
  });
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === PICTURE_MENU_ID) { if (tab?.id && typeof info.srcUrl === "string") injectInto(tab.id, { picture: info.srcUrl.slice(0, 2000), frameId: info.frameId }).catch((e) => console.warn("[fedo] picture check failed", e)); return; }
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
      // Cloud mode: counted against the day's speech ceiling before it is sent (speech-budget.ts).
      return transcribeWithinBudget(req.chunk);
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
    case "fedo/readFrames": {
      // v0.4: text shown in a playing video. A frame is a picture of the page → Cloud mode only, like audio.
      const st = await getSettings();
      if (!st.enabled || (st.mode ?? "local") !== "cloud") return [];
      return screenReader.read(req.frames);
    }
    case "fedo/getTopicHistory":
      return months.last(req.months);
    case "fedo/analyzeActiveTab":
      return analyzeActiveTab();
    case "fedo/checkPicture":
      return checkPicture(req.picture);
    case "fedo/checkLink":
      return checkLink(req.url);
  }
}

chrome.runtime.onMessage.addListener((req: Request, _sender, sendResponse: (r: Response<unknown>) => void) => {
  handle(req)
    .then((data) => sendResponse({ ok: true, data }))
    .catch((e) => sendResponse({ ok: false, error: String(e?.message ?? e) }));
  return true; // async response
});

void sessionStart();
void updateBadge().catch(() => {});
console.log("[fedo] background ready (" + __FEDO_TARGET__ + "), cloud analyzer:", __FEDO_CONFIG__.mode, "· speech-to-text:", __FEDO_CONFIG__.sttApiUrl ? "on" : "off", "· fact-check:", __FEDO_CONFIG__.factCheckApiUrl ? "on" : "off");
