/**
 * THE shared data model. Every path (scraper / ai / ui) only talks through these types.
 * Changing this file = changing the contract → needs a quick OK from all three devs.
 * Prefer ADDING optional fields over renaming/removing existing ones.
 */

/**
 * Where an item comes from. v0.3 adds reddit / facebook / instagram (feeds) and "web" (any page, analyzed on request).
 * UI code must render unknown platforms neutrally (label = the value itself).
 */
export type Platform = "x" | "tiktok" | "reddit" | "facebook" | "instagram" | "web";

/** Human-readable platform names for UI and dashboard. */
export const PLATFORM_LABELS: Record<Platform, string> = {
  x: "X",
  tiktok: "TikTok",
  reddit: "Reddit",
  facebook: "Facebook",
  instagram: "Instagram",
  web: "Web",
};

export interface MediaRef {
  type: "image" | "video" | "gif";
  url: string;
  posterUrl?: string;
  altText?: string;
}

/** One post/video as extracted by the scraper. Must be JSON-serializable (sent via chrome messaging). */
export interface FeedItem {
  /** Stable, unique id: `${platform}:${postId}` */
  id: string;
  platform: Platform;
  url?: string;
  author: {
    handle: string;
    displayName?: string;
    verified?: boolean;
  };
  /** Main post text / TikTok description */
  text: string;
  hashtags: string[];
  media: MediaRef[];
  /** Text of a quoted/embedded post, if any */
  quotedText?: string;
  /** Platform-provided subtitles (TikTok), if available */
  captions?: string;
  isRepost?: boolean;
  createdAt?: string;
  scrapedAt: number;
  /**
   * "draft" = the user's own text in the compose box (analyzed live while typing).
   * "article" = a news/web page the user asked Fedo to read (platform "web").
   * "selection" = text the user marked and sent to Fedo via the context menu. Default: "post".
   */
  kind?: "post" | "draft" | "article" | "selection";
  /** Headline of an article or a Reddit post title. Analyzed together with `text`. */
  title?: string;
  /** Publisher / site name for articles ("Der Spiegel"), subreddit for Reddit ("r/de"). */
  outlet?: string;
  /** Labels the PLATFORM itself attached. These are facts about the item, not Fedo's judgement. */
  labels?: PlatformLabels;
}

export interface PlatformLabels {
  /** The platform marks the item as AI-generated / "AI info" / "Made with AI". */
  aiGenerated?: boolean;
  /** Paid partnership, ad, "Sponsored", "Promoted". */
  sponsored?: boolean;
  /** Text of a Community Note / fact-check label shown by the platform. */
  note?: string;
}

/** A piece of spoken text for a video item (from platform captions or live STT). */
export interface TranscriptChunk {
  itemId: string;
  text: string;
  /** false while the sentence is still being spoken / may still change */
  isFinal: boolean;
  /** seconds since the video started */
  t: number;
  source: "captions" | "stt";
}

/**
 * A few seconds of a video's audio, captured in the page (video.captureStream()) and handed to the
 * background for speech-to-text. Always 16 kHz mono WAV, base64 → small and every STT API accepts it.
 */
export interface AudioChunk {
  itemId: string;
  /** base64 of the WAV file */
  audio: string;
  mime: "audio/wav";
  /** video time (seconds) where this chunk starts / ends */
  t0: number;
  t1: number;
  /** total length of the video, if the player knows it */
  durationSec?: number;
  /** true for the last chunk (video ended or capture stopped) */
  ended: boolean;
}

/** Speech-to-text result for one AudioChunk. */
export interface TranscriptionResult {
  /** false when no STT endpoint is configured → the glue stops capturing */
  configured: boolean;
  text: string;
  /** sentences with their (approximate) start time in the video */
  segments: { text: string; t: number }[];
}

/** How far the live analysis of a video has come. Shown by the UI as a progress strip + countdown. */
export interface VideoProgress {
  phase: "listening" | "transcribing" | "done" | "muted" | "unavailable";
  /** seconds of the video that have been transcribed so far */
  coveredSec: number;
  durationSec?: number;
  /** ms since epoch when the full analysis is expected (UI shows a countdown) */
  etaAt?: number;
  /** phase "unavailable" only: "browser" = this browser cannot capture video audio (e.g. Safari 17); missing = no speech-to-text set up */
  reason?: "browser";
}

/** What the AI path gets asked to analyze. */
export type AnalysisInput =
  | { kind: "post"; item: FeedItem }
  | { kind: "transcript"; item: FeedItem; transcript: TranscriptChunk[] };

export const SIGNAL_KEYS = [
  "political_content",
  "political_persuasion",
  "fear_framing",
  "anger_framing",
  "us_vs_them",
  "scapegoating",
  "urgency_language",
  "sensationalism",
  "conspiracy_framing",
  "factual_claim",
  "personal_attack",
  "dehumanizing_language",
  "engagement_bait",
  "commercial_persuasion",
  "possible_ai_slop",
  "synthetic_media",
] as const;

export type SignalKey = (typeof SIGNAL_KEYS)[number];

export interface Signal {
  key: SignalKey;
  /** probability / confidence, 0..1 */
  score: number;
  /** short quote or reason that triggered it (optional) */
  evidence?: string;
}

export type IntensityLevel = "none" | "low" | "medium" | "high";

/** All signals folded into one value: how heavily persuasion TECHNIQUES are used (not: how true / how bad). */
export interface OverallIntensity {
  level: IntensityLevel;
  /** 0..1 */
  score: number;
}

/** One moment in a video where a technique was detected in the spoken text ("00:04 Fear framing"). */
export interface TimelineEvent {
  /** seconds since the video started (from TranscriptChunk.t) */
  t: number;
  key: SignalKey;
  score: number;
  /** the spoken words that triggered it */
  evidence?: string;
}

export interface AnalysisResult {
  itemId: string;
  /** Overall level for a badge per post. Optional: older/partial results may not have it → UI must handle `undefined`. */
  overall?: OverallIntensity;
  /** Only signals that were evaluated. UI decides what to show based on score. */
  signals: Signal[];
  /** 1–2 neutral sentences for "Why am I seeing this?" (English) */
  explanation?: string;
  /** The same sentences per UI language ("en", "de", see contracts/locales.ts). Optional: older results only have `explanation`. */
  explanations?: Partial<Record<string, string>>;
  /** Videos only: detected techniques in chronological order. Grows while the video plays. Optional → UI must handle `undefined`. */
  timeline?: TimelineEvent[];
  /** true while a video is still being analyzed live (more results will follow) */
  partial?: boolean;
  /**
   * How much of the item the analysis could actually see. Missing = "full".
   * "text_only": media present but not analyzed · "insufficient": too little text for any verdict.
   * The UI must never show a clean "✓" for "insufficient".
   */
  coverage?: "full" | "text_only" | "insufficient";
  /** "local" = offline engine in ai/ ("mock" kept for older results). */
  source: "mock" | "local" | "jev" | "vision" | "combined";
  latencyMs: number;
  /** v0.3: what the item is ABOUT (not how it is worded). Strongest first, at most 3. Feeds the topic dashboard. */
  topics?: TopicScore[];
  /** v0.3: checkable factual claims found in the item (candidates for a fact-check on request). At most 3. */
  claims?: Claim[];
  /** v0.3: per-media verdict on signs of AI generation (the "AI-generated" banner). */
  media?: MediaVerdict[];
}

// ── v0.3: topics ─────────────────────────────────────────────────────────────────────

export const TOPIC_KEYS = [
  "politics",
  "migration",
  "climate",
  "economy",
  "health",
  "conflict",
  "tech_ai",
  "crypto_finance",
  "science",
  "society",
  "sports",
  "entertainment",
  "lifestyle",
  "other",
] as const;
export type TopicKey = (typeof TOPIC_KEYS)[number];

export interface TopicScore {
  key: TopicKey;
  /** 0..1 */
  score: number;
}

// ── v0.3: claims and fact-checking ───────────────────────────────────────────────────

/** A checkable statement of fact inside an item. Always a verbatim quote from the item. */
export interface Claim {
  /** stable within the item: `${itemId}#${n}` */
  id: string;
  text: string;
  /** how check-worthy the sentence is, 0..1 */
  score: number;
}

export interface FactCheckRequest {
  /** the claim, verbatim (from `Claim.text` or the user's selection) */
  claim: string;
  /** surrounding text (the post / paragraph), helps disambiguate; never more than ~1,000 chars */
  context?: string;
  /** where the claim was seen (post URL or page URL) */
  url?: string;
  /** language hint ("de", "en"); the answer `summary` is written in this language */
  lang?: string;
}

/**
 * Result of a web-grounded check. Wording rule: this says whether the SOURCES FOUND support the claim,
 * never that a person lies. "unverifiable" is a valid, honest answer (no sources, timeout, offline).
 */
export interface FactCheckResult {
  claim: string;
  verdict: "supported" | "unsupported" | "disputed" | "unverifiable";
  /** confidence in the verdict, 0..1 (uncalibrated until eval/ calibrates it → see `calibrated`) */
  confidence: number;
  calibrated?: boolean;
  /** 1–3 neutral sentences, in the requested language */
  summary: string;
  /** only URLs returned by the search backend, never URLs written by the model */
  sources: { title: string; url: string; publisher?: string }[];
  checkedAt: number;
  latencyMs: number;
  /** "web" = real check · "offline" = local mode / no key · "timeout" = 15 s budget exceeded · "error" */
  status: "web" | "offline" | "timeout" | "error";
  model?: string;
}

// ── v0.3: AI-generated media ─────────────────────────────────────────────────────────

/** Signs of AI generation for ONE picture or video of an item. Wording rule: "signs of", never "fake". */
export interface MediaVerdict {
  /** index into `FeedItem.media` */
  mediaIndex: number;
  type: "image" | "video" | "gif";
  /** 0..1, capped below 1 unless provider is "platform-label" or "c2pa" */
  aiScore: number;
  label: "likely_ai" | "possible_ai" | "no_signs" | "unknown";
  /** one short visible reason ("malformed hands", "platform label: AI info") */
  reason?: string;
  /** who said so, strongest evidence first: the platform itself > content credentials > a detector > a vision model */
  provider: "platform-label" | "c2pa" | "detector" | "vision";
}

/** A few still frames of a playing video (JPEG data URLs), captured in the page for the AI-media check. */
export interface VideoFrames {
  itemId: string;
  mediaIndex: number;
  /** data:image/jpeg;base64,… — small (≤ 512 px), at most 4 */
  frames: string[];
  /** video time (s) of each frame */
  t: number[];
}

/** What the UI renders for one item. `progress` is only set for videos that are being listened to. */
export type OverlayState =
  | { status: "pending"; progress?: VideoProgress }
  | { status: "done"; result: AnalysisResult; progress?: VideoProgress }
  | { status: "error"; message: string };

export interface Settings {
  enabled: boolean;
  /** signals below this score are hidden by the UI */
  minScore: number;
  /** "local": nothing leaves the browser. "cloud": Jev (falls back to local if not configured). */
  mode?: "local" | "cloud";
  /** Dim (never hide) posts with overall level "high". */
  calmMode?: boolean;
  /** v0.3 feature switches. Missing keys = DEFAULT_FEATURES. */
  features?: Partial<FeatureFlags>;
}

/** v0.3: everything new is opt-in, so the existing X/TikTok flow never changes unless switched on. */
export interface FeatureFlags {
  /** "Check this claim" button + context menu */
  factCheck: boolean;
  /** AI-generated banner on pictures and videos */
  mediaCheck: boolean;
  reddit: boolean;
  /** experimental: Facebook's DOM is obfuscated */
  facebook: boolean;
  /** experimental: Instagram's DOM is obfuscated */
  instagram: boolean;
  /** "Check this page" for any website (only on click, never automatic) */
  webPages: boolean;
  /** apply ai/calibration.json to the displayed percentages */
  calibration: boolean;
}

export const DEFAULT_FEATURES: FeatureFlags = {
  factCheck: true,
  mediaCheck: true,
  reddit: true,
  facebook: false,
  instagram: false,
  webPages: true,
  calibration: false,
};

export function featuresOf(settings: Pick<Settings, "features">): FeatureFlags {
  return { ...DEFAULT_FEATURES, ...settings.features };
}

export const DEFAULT_SETTINGS: Settings = { enabled: true, minScore: 0.5, mode: "local", calmMode: false };

// ── Feed statistics ("Feed Diet") ─────────────────────────────────────────────────────
// The background keeps one compact record per analyzed item (deduplicated by item id) and
// aggregates them on request. Only the popup dashboard reads this. Records never leave the browser.

/** One analyzed item, reduced to what the dashboard needs. Stored in chrome.storage.local. */
export interface ExposureRecord {
  itemId: string;
  platform: Platform;
  /** author handle, used for "top sources" */
  author: string;
  /** ms since epoch, when the item was first analyzed in this browser */
  t: number;
  level: IntensityLevel;
  /** overall score 0..1 */
  score: number;
  /** signal keys with score >= 0.5 */
  signals: SignalKey[];
  source: AnalysisResult["source"];
  /** v0.3: topics with score >= 0.5 */
  topics?: TopicKey[];
}

/**
 * v0.3: one calendar month of feed exposure, aggregated (the raw records are capped and cannot cover months).
 * Kept in chrome.storage.local, one object per month, a few hundred bytes each.
 */
export interface TopicMonth {
  /** "2026-12" */
  month: string;
  /** items analyzed that month (deduplicated by item id within the month, best effort) */
  total: number;
  /** items that were medium or high */
  flagged: number;
  byTopic: Partial<Record<TopicKey, { items: number; flagged: number }>>;
  byPlatform: Partial<Record<Platform, number>>;
  /** items where the signal fired, per signal key */
  bySignal: Partial<Record<SignalKey, number>>;
  /** items with AI-generation signs (label likely_ai / possible_ai) */
  aiMedia: number;
}

export type StatsWindow = "session" | "today" | "7d" | "all";

export interface FeedStats {
  window: StatsWindow;
  /** ms since epoch: start of the window that was actually applied */
  since: number;
  /** items analyzed in the window (deduplicated) */
  total: number;
  byLevel: Record<IntensityLevel, number>;
  /** items where the signal fired (>= 0.5), per signal key */
  bySignal: Partial<Record<SignalKey, number>>;
  /** items where at least one signal of the group fired */
  byGroup: Record<"political" | "rhetoric" | "credibility" | "synthetic", number>;
  byPlatform: Partial<Record<Platform, number>>;
  /** authors ranked by medium+high items, then by total items */
  topSources: { author: string; platform: Platform; items: number; flagged: number; topSignal?: SignalKey }[];
  /** share of items that were medium or high, 0..1 */
  flaggedShare: number;
}
