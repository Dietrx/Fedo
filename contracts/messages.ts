/**
 * Messages between content script and background service worker (glue layer only).
 * The individual paths don't need to care about this.
 */
import type { AnalysisInput, AnalysisResult, AudioChunk, ExposureRecord, FactCheckRequest, FactCheckResult, FeedItem, FeedStats, MediaVerdict, Settings, StatsWindow, TopicMonth, TranscriptionResult, VideoFrames } from "./types";

export type Request =
  | { type: "fedo/analyze"; input: AnalysisInput }
  /** Speech-to-text for a captured piece of video audio (keys live in the background). */
  | { type: "fedo/transcribe"; chunk: AudioChunk }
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
  /** v0.3: monthly topic history for the dashboard, newest last. */
  | { type: "fedo/getTopicHistory"; months: number }
  /** v0.3: popup asks the background to run Fedo on the active tab ("Check this page"). */
  | { type: "fedo/analyzeActiveTab" };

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
  "fedo/getTopicHistory": TopicMonth[];
  "fedo/analyzeActiveTab": { injected: boolean; reason?: string };
}

export async function send<R extends Request>(req: R): Promise<ResponseMap[R["type"]]> {
  const res = (await chrome.runtime.sendMessage(req)) as Response<ResponseMap[R["type"]]>;
  if (!res) throw new Error(`No response for ${req.type}`);
  if (!res.ok) throw new Error(res.error);
  return res.data;
}
