/**
 * Messages between content script and background service worker (glue layer only).
 * The individual paths don't need to care about this.
 */
import type { AnalysisInput, AnalysisResult, AudioChunk, ExposureRecord, FactCheckRequest, FactCheckResult, FeedItem, FeedStats, MediaVerdict, PageStatus, PictureCheck, PictureCheckRequest, ScreenText, Settings, StatsWindow, TopicMonth, TranscriptionResult, VideoFrames } from "./types";

/** v0.5: name of the long-lived port for live speech-to-text. Content sends StreamUp, background sends StreamDown (contracts/types.ts). */
export const STREAM_PORT = "fedo/stream";

export type Request =
  | { type: "fedo/analyze"; input: AnalysisInput }
  /** Speech-to-text for a captured piece of video audio (keys live in the background). */
  | { type: "fedo/transcribe"; chunk: AudioChunk; /** v0.5: spoken text already in the transcript when this piece is sent (a live session that stopped): used as context, and what the piece repeats of it is removed from the answer */ after?: string }
  | { type: "fedo/getSettings" }
  | { type: "fedo/setSettings"; settings: Partial<Settings> }
  /** Aggregated feed statistics for the popup dashboard. */
  | { type: "fedo/getStats"; window: StatsWindow }
  /** Raw records, e.g. for the "export my data" button. */
  | { type: "fedo/getRecords" }
  | { type: "fedo/clearStats" }
  /** v0.3: check one claim against web sources (≤ 15 s). */
  | { type: "fedo/factCheck"; req: FactCheckRequest }
  /** v0.3: AI-generation check for frames of a playing video. */
  | { type: "fedo/checkFrames"; frames: VideoFrames; item?: FeedItem }
  /** v0.4: read the text shown in frames of a playing video (cloud mode only; [] otherwise). */
  | { type: "fedo/readFrames"; frames: VideoFrames }
  /** v0.3: monthly topic history for the dashboard, newest last. */
  | { type: "fedo/getTopicHistory"; months: number }
  /** v0.3: popup asks the background to run Fedo on the active tab ("Check this page"). */
  | { type: "fedo/analyzeActiveTab" }
  /**
   * Contra: check ONE picture given as bytes. Producer: ui tools page (a dropped, pasted or chosen file) and the content script (pictures of
   * the page, from `sink.onPicture`; there `preview` may be the picture's https address, see `PictureCheckRequest.preview`).
   * Consumer: background (gates: enabled, feature `mediaCheck`; Local mode = origin data only, no model).
   */
  | { type: "fedo/checkPicture"; picture: PictureCheckRequest }
  /**
   * Contra: open a link in a new tab and start the page check there where Contra already runs (feeds and the built-in news sites).
   * Producer: ui tools page. Consumer: background (opens the tab and asks its content script with `fedo/webPage`; it asks the browser for
   * no new permission and injects nothing, so on every other site the answer is `started: false` and the reader presses "Check this page").
   */
  | { type: "fedo/checkLink"; url: string };

export type Response<T> = { ok: true; data: T } | { ok: false; error: string };

export interface ResponseMap {
  "fedo/analyze": AnalysisResult;
  "fedo/transcribe": TranscriptionResult;
  "fedo/getSettings": Settings;
  "fedo/setSettings": Settings;
  "fedo/getStats": FeedStats;
  "fedo/getRecords": ExposureRecord[];
  "fedo/clearStats": { cleared: number };
  "fedo/factCheck": FactCheckResult;
  "fedo/checkFrames": MediaVerdict;
  "fedo/readFrames": ScreenText[];
  "fedo/getTopicHistory": TopicMonth[];
  /** Contra: `code` = why it did not start, for the popup to word in the reader's language (`reason` keeps the old English text / error message). */
  "fedo/analyzeActiveTab": { injected: boolean; reason?: string; code?: PageCheckCode };
  "fedo/checkPicture": PictureCheck;
  "fedo/checkLink": LinkCheckStart;
}

/** Contra: why "Check this page" did not start. Producer: background. Consumer: popup (strings `popup.reason.<code>`). */
export type PageCheckCode = "no-page" | "off" | "feature-off" | "not-started" | "error";

/**
 * Contra: answer to `fedo/checkLink`. `opened` = the tab exists; `started` = the page check really started there (false: Contra does not
 * run on that site by itself, or the page did not answer in time; the tools page then tells the reader to press "Check this page" in that tab).
 */
export interface LinkCheckStart {
  opened: boolean;
  started?: boolean;
  reason?: "bad-url" | "off" | "feature-off";
}

export async function send<R extends Request>(req: R): Promise<ResponseMap[R["type"]]> {
  const res = (await chrome.runtime.sendMessage(req)) as Response<ResponseMap[R["type"]]>;
  if (!res) throw new Error(`No response for ${req.type}`);
  if (!res.ok) throw new Error(res.error);
  return res.data;
}

// ── Contra: messages from an extension page or the background TO a tab's content script ──
// Sent with chrome.tabs.sendMessage; the content script only answers its own extension (sender.id check).

export type TabRequest =
  /** background → tab: text the reader marked ("Check with …" in the context menu) */
  | { type: "fedo/selection"; text: string }
  /** background → tab: start the page check ("Check this page", "Fact-check a link") */
  | { type: "fedo/webPage" }
  /** popup → active tab, about once a second while the popup is open: the live line. Producer of the answer: glue (content.ts). */
  | { type: "fedo/pageStatus" };

export interface TabResponseMap {
  "fedo/selection": { started: boolean };
  "fedo/webPage": { started: boolean };
  "fedo/pageStatus": PageStatus;
}

/** Ask a tab's content script. Rejects when no content script runs in that tab (the popup then shows "not running on this page yet"). */
export async function sendTab<R extends TabRequest>(tabId: number, req: R): Promise<TabResponseMap[R["type"]]> {
  const res = (await chrome.tabs.sendMessage(tabId, req)) as TabResponseMap[R["type"]] | undefined;
  if (!res) throw new Error(`No response for ${req.type}`);
  return res;
}
