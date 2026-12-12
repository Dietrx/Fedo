/**
 * The three module interfaces. Each path implements exactly ONE of these and exports a factory:
 *
 *   scraper/index.ts  → export function createScraper(platform): Scraper
 *   ai/index.ts       → export function createAnalyzer(config): Analyzer
 *   ui/index.ts       → export function createOverlay(): OverlayRenderer
 *
 * The glue code in extension/src wires them together. Nobody imports another path directly.
 */
import type { AnalysisInput, AnalysisResult, AudioChunk, AudioFrame, FactCheckRequest, FactCheckResult, FeedItem, MediaVerdict, OverlayLiveOptions, OverlayState, PageCounts, PictureBytes, PictureCheck, PictureCheckRequest, Platform, TranscriptChunk, TranscriptionResult, VideoFrames, VideoUnavailableReason } from "./types";

// ── Path 1: Scraper (runs in the content script, on x.com / tiktok.com) ─────────────

export interface ScraperSink {
  /** Called once per newly seen post. `anchor` = the post's DOM element (the UI attaches its overlay there). */
  onItem(item: FeedItem, anchor: HTMLElement): void;
  /** Called with new spoken text for a video item (platform captions). */
  onTranscript?(chunk: TranscriptChunk): void;
  /** Called with a few seconds of captured video audio; the glue sends it to speech-to-text. Return false to stop capturing this item. */
  onAudio?(chunk: AudioChunk): void;
  /**
   * v0.5 (Chromium): the playing video's sound as a run of 100 ms frames for live speech-to-text, IN ADDITION to `onAudio`,
   * which keeps running. Silence is not sent. Only called while networkAllowed() is not false.
   * Return false = this capture is not streamed: no more frames until the next play.
   */
  onAudioFrame?(frame: AudioFrame): boolean | void;
  /** Called when a post leaves the DOM / is recycled by the virtual list. */
  onItemRemoved?(itemId: string): void;
  /** v0.3: a few still frames of the playing video, for the AI-generated check. At most once per video. */
  onFrames?(frames: VideoFrames): void;
  /**
   * v0.4: one still frame of the playing video, every few seconds (a handful per video), so the glue can have the
   * text shown in the video read while it plays. Independent of `onFrames` and of the audio capture.
   */
  onTextFrames?(frames: VideoFrames): void;
  /**
   * v0.3: may the scraper make requests of its own right now (caption files, media download, local speech-to-text)?
   * Asked before EVERY such request; `false` (Local mode or Fedo switched off) = fetch nothing, abort what runs.
   * Missing = allowed (old glue).
   */
  networkAllowed?(): boolean;
  /**
   * v0.3: this video's audio cannot be captured → the UI says why.
   * Contra: `why` names the cause. Producer: scraper ("browser" = no captureStream/MediaRecorder · "protected" = captureStream or the recorder
   * threw · "silent" = no audio track after all retries · "embedded" = the only player is an iframe of another site · "local" =
   * `networkAllowed()` said no, so nothing is captured at all; the scraper keeps checking and starts when it becomes allowed).
   * Consumer: glue (→ `VideoProgress.reason`). Missing = "browser" (older scraper).
   */
  onAudioUnavailable?(itemId: string, why?: Extract<VideoUnavailableReason, "browser" | "protected" | "silent" | "embedded" | "local">): void;
  /**
   * Contra: the scraper started to listen to an AUDIBLE playing video of this item (called at the moment capture starts, and again when a
   * muted video is un-muted). Producer: scraper/video.ts. Consumer: glue (sets `VideoProgress.phase = "listening"` from second 0, so every
   * layout can say "listening" before the first piece of audio is back).
   */
  onListening?(itemId: string, durationSec?: number): void;
  /**
   * Contra: one picture of an item as bytes, fetched and reduced in the page (the picture model then needs no access to the site's CDN).
   * At most 4 per item, largest first; logos, avatars and ad containers are skipped. Only called while `networkAllowed()` is not false.
   * Producer: scraper/pictures.ts. Consumer: glue (→ `fedo/checkPicture`, the verdict is merged into the item's `media` verdicts).
   */
  onPicture?(picture: PictureBytes): void;
  /**
   * Contra: asked by the scraper right BEFORE it fetches a picture's bytes, so no picture is checked twice. `true` = fetch it and call
   * `onPicture`. Missing or `false` = do not fetch. Producer of the answer: glue (web pages: always true while Cloud mode and the picture
   * check are on; feeds: only when the result is there and the picture at `mediaIndex` has no verdict or "unknown"). Consumer: scraper/pictures.ts.
   */
  wantsPicture?(itemId: string, mediaIndex: number): boolean;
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
  /** v0.5: "off" = never use the live transcription socket, always upload pieces (STT_LIVE=off). Missing = stream when sttApiUrl is OpenAI's /audio/transcriptions. */
  sttLive?: "off";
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
  /**
   * Contra round 2: asked right BEFORE every paid picture request (the look with a post, a single picture, video stills, each detector
   * call) with the number of pictures it sends. `false` = do not send it: the caller behaves as if no answer came (the picture stays
   * "not checked", a post gets its text-only result). Missing = always allowed (Node tools, tests).
   * Producer: glue (background: a per-minute and per-day count, see `PictureBudget`). Consumer: ai/vision.ts, ai/detector.ts.
   * Not part of the built config object: the background adds it when it creates the analyzer and the media checker.
   */
  pictureBudget?: { take(pictures: number): boolean };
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
  /**
   * Frames captured from a playing video.
   * Contra: `lang` = the reader's language for the model's `reason` ("en", "de"). Producer: glue. Missing = English. The frame cache key carries it.
   */
  checkFrames(frames: VideoFrames, item?: FeedItem, lang?: string): Promise<MediaVerdict>;
  /**
   * Contra: ONE picture as bytes: reads the file's own origin data (when `req.original` is given; no network) and asks the picture model
   * with the strict single-picture instruction (only concrete, locatable signs; "cannot tell" is a valid answer; screenshots and memes are
   * recognised; signs are written in `req.lang`). `opts.model === false` (Local mode): no model call, estimate "not_checked", why "needs-cloud".
   * Must resolve, never reject. Producer: ai/media-check.ts. Consumer: glue (`fedo/checkPicture`).
   */
  checkPicture?(req: PictureCheckRequest, opts?: { model?: boolean }): Promise<PictureCheck>;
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
  /**
   * Contra: what this overlay shows on the page right now (for the popup's live line "N analysed · M with signals").
   * Producer: ui/index.ts (same "with signals" rule as the popup totals). Consumer: glue (answers the tab message `fedo/pageStatus`).
   */
  counts?(): PageCounts;
  /**
   * Contra: apply changed settings to the LIVING overlay and re-render (no clear, no recreate: nothing is counted twice, open panels and
   * running fact-checks survive). Producer: ui/index.ts. Consumer: glue, on every `settings` change while the extension stays enabled.
   */
  configure?(options: OverlayLiveOptions): void;
}

export type { Platform };
