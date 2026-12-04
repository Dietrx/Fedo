/**
 * The three module interfaces. Each path implements exactly ONE of these and exports a factory:
 *
 *   scraper/index.ts  → export function createScraper(platform): Scraper
 *   ai/index.ts       → export function createAnalyzer(config): Analyzer
 *   ui/index.ts       → export function createOverlay(): OverlayRenderer
 *
 * The glue code in extension/src wires them together. Nobody imports another path directly.
 */
import type { AnalysisInput, AnalysisResult, AudioChunk, FactCheckRequest, FactCheckResult, FeedItem, MediaVerdict, OverlayState, Platform, TranscriptChunk, TranscriptionResult, VideoFrames } from "./types";

// ── Path 1: Scraper (runs in the content script, on x.com / tiktok.com) ─────────────

export interface ScraperSink {
  /** Called once per newly seen post. `anchor` = the post's DOM element (the UI attaches its overlay there). */
  onItem(item: FeedItem, anchor: HTMLElement): void;
  /** Called with new spoken text for a video item (platform captions). */
  onTranscript?(chunk: TranscriptChunk): void;
  /** Called with a few seconds of captured video audio; the glue sends it to speech-to-text. Return false to stop capturing this item. */
  onAudio?(chunk: AudioChunk): void;
  /** Called when a post leaves the DOM / is recycled by the virtual list. */
  onItemRemoved?(itemId: string): void;
  /** v0.3: a few still frames of the playing video, for the AI-generated check. At most once per video. */
  onFrames?(frames: VideoFrames): void;
  /**
   * v0.3: may the scraper make requests of its own right now (caption files, media download, local speech-to-text)?
   * Asked before EVERY such request; `false` (Local mode or Fedo switched off) = fetch nothing, abort what runs.
   * Missing = allowed (old glue).
   */
  networkAllowed?(): boolean;
  /** v0.3: this browser cannot capture this video's audio (e.g. Safari 17 without captureStream) → the UI says "unavailable". */
  onAudioUnavailable?(itemId: string): void;
}

export interface Scraper {
  readonly platform: Platform;
  /** Start observing the page. Returns a stop function. */
  start(sink: ScraperSink): () => void;
}

// ── Path 2: AI (runs in the background service worker, and in Node for the dev harness) ──

export interface AnalyzerConfig {
  mode: "mock" | "jev";
  jevApiUrl?: string;
  jevApiKey?: string;
  /** Speech-to-text for videos: an OpenAI-style `/audio/transcriptions` URL or an OpenAI-compatible `/chat/completions` URL of an audio-capable model. */
  sttApiUrl?: string;
  sttApiKey?: string;
  sttModel?: string;
  /**
   * Image understanding (text in images, video posters, signs of AI generation): an OpenAI-compatible
   * `/chat/completions` URL of a multimodal model. Optional — when unset, ai/ reuses the STT chat model.
   */
  visionApiUrl?: string;
  visionApiKey?: string;
  visionModel?: string;
  /**
   * v0.3 fact-checking: an OpenAI-compatible `/chat/completions` URL (OpenRouter) whose model can search the web
   * (OpenRouter web plugin). Optional — when unset, ai/ reuses the vision/STT endpoint and key.
   */
  factCheckApiUrl?: string;
  factCheckApiKey?: string;
  factCheckModel?: string;
  /** OpenRouter web-search engine for fact checks: "parallel" (default, fastest) | "exa" | "native" */
  factCheckSearchEngine?: string;
  /** v0.3 optional dedicated AI-image detector (Sightengine `genai`). Without it, the vision model gives a capped hint. */
  detectorApiUser?: string;
  detectorApiSecret?: string;
}

/** v0.3: web-grounded check of ONE claim. Hard budget 15 s end to end; must resolve (never reject) with a result. */
export interface FactChecker {
  /** Must never touch `chrome.*` or `document` — fetch only, so it runs in Node too. */
  check(req: FactCheckRequest): Promise<FactCheckResult>;
}

/** v0.3: signs of AI generation in pictures (URLs) or video frames (data URLs). Must resolve, never reject. */
export interface MediaChecker {
  /** Pictures of a post (by URL) — also folds in platform labels on the item. */
  checkItem(item: FeedItem): Promise<MediaVerdict[]>;
  /** Frames captured from a playing video. */
  checkFrames(frames: VideoFrames, item?: FeedItem): Promise<MediaVerdict>;
}

export interface Transcriber {
  /** Must never touch `chrome.*` or `document` — fetch only, so it runs in Node too. */
  transcribe(chunk: AudioChunk): Promise<TranscriptionResult>;
}

export interface Analyzer {
  /** Must never touch `chrome.*` or `document` — pure logic + fetch, so it runs in Node too. */
  analyze(input: AnalysisInput): Promise<AnalysisResult>;
}

// ── Path 3: UI (runs in the content script) ─────────────────────────────────────────

export interface OverlayRenderer {
  /** Create or update the overlay for an item. Called repeatedly (pending → done → partial updates). */
  render(itemId: string, anchor: HTMLElement, state: OverlayState): void;
  remove(itemId: string): void;
  /** Remove everything (extension disabled). */
  clear(): void;
  /**
   * v0.3: show a fact-check card for a claim that is not tied to a feed item (text the user marked on any page).
   * The UI runs the check itself through the `actions.factCheck` callback it was created with.
   */
  showFactCheck?(req: FactCheckRequest): void;
}

export type { Platform };
