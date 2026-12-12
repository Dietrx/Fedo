/**
 * PATH 2 — AI. Public entry point. Only this file is imported by the glue code.
 * Contract: AnalysisInput in → AnalysisResult out (see contracts/types.ts).
 * Rule: no `chrome.*`, no `document` in here → everything runs in Node via `npm run dev:ai`.
 */
import type { AnalysisResult, Analyzer, AnalyzerConfig } from "@contracts";
import { withCoverage } from "./coverage";
import { withEnrichment } from "./enrich";
import { createMockAnalyzer } from "./mock";
import { createJevAnalyzer } from "./jev";
import { withLiveVideo } from "./live";
import { createLlmAnalyzer, isChatCompletionsUrl } from "./llm";
import { createVideoSummarizer } from "./video-summary";
import { createVision } from "./vision";
import { withVision } from "./with-vision";
import { withSlop } from "./with-slop";
export { createTranscriber, seedContext } from "./stt";
export { createLiveTranscriber, type LiveTranscriber, type SocketLike } from "./stt-live";
export { trimKnown } from "./seam";
export { createFactChecker } from "./factcheck";
import { overall } from "./assess";
import { applyCalibration, loadCalibration } from "./calibration";
export { createMediaChecker } from "./media-check";
export { createPictureAnswerer } from "./picture-answer";
export { createScreenReader } from "./screen-text";
export { setDetectorEnabled } from "./detector";
/** Contra round 2: the glue adds the session's repeat count to a result AFTER its result cache (pure, see ai/slop.ts). */
export { applySeen } from "./slop";

/** Every analyzer gets the live-video wrapper (throttling + coalescing of transcript updates, timeline) and `coverage`. */
export function createAnalyzer(config: AnalyzerConfig): Analyzer {
  // Vision only for API modes: the offline engine ("mock") must never touch the network.
  const vision = config.mode === "mock" ? undefined : createVision(config);
  // The video summary (ai/video-summary.ts): Cloud on an OpenAI text endpoint only, else undefined and no `videoSummary`.
  const summarizer = createVideoSummarizer(config);
  // Enrichment (topics, claims) sits INSIDE the vision wrapper: on the second pass withVision hands it the item with
  // the text read from the pictures, so memes and screenshots get topics and claims too.
  // The slop notice sits OUTSIDE the vision wrapper: `result.media` exists only after it (reason `picture_filler`).
  return withCoverage(withLiveVideo(withSlop(withVision(withEnrichment(createBaseAnalyzer(config)), vision)), summarizer));
}

function createBaseAnalyzer(config: AnalyzerConfig): Analyzer {
  if (config.mode === "jev") {
    if (!config.jevApiUrl || !config.jevApiKey) {
      console.warn("[fedo:ai] Jev selected but JEV_API_URL / JEV_API_KEY missing → falling back to mock");
      return createMockAnalyzer();
    }
    // An OpenAI-compatible endpoint (OpenRouter, …) in JEV_API_URL → generic LLM analyzer instead of the Jev client.
    if (isChatCompletionsUrl(config.jevApiUrl)) return createLlmAnalyzer(config.jevApiUrl, config.jevApiKey);
    return createJevAnalyzer(config.jevApiUrl, config.jevApiKey);
  }
  return createMockAnalyzer();
}

/**
 * v0.3: optional calibration of the displayed percentages (feature flag "calibration", off by default).
 * A table is only used for the analyzer it was fitted on (eval/calibrate.ts writes `analyzer`), and only when it
 * has curves; otherwise the result is returned unchanged. The overall level is recomputed from the calibrated scores.
 */
export function calibrateResult(result: AnalysisResult): AnalysisResult {
  const table = loadCalibration();
  if (!Object.keys(table.signals).length) return result;
  const fittedFor = result.source === "local" || result.source === "mock" ? "local" : "jev";
  if (table.analyzer !== fittedFor) return result;
  const calibrated = applyCalibration(result, table);
  // Contra round 2: a picture estimate no longer moves the level (it is about the picture, not the wording); without
  // the filter the calibration feature would put it back.
  return { ...calibrated, overall: overall(calibrated.signals.filter((s) => s.key !== "synthetic_media")) };
}
