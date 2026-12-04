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
import { createVision } from "./vision";
import { withVision } from "./with-vision";
export { createTranscriber } from "./stt";
export { createFactChecker } from "./factcheck";
import { overall } from "./assess";
import { applyCalibration, loadCalibration } from "./calibration";
export { createMediaChecker } from "./media-check";
export { setDetectorEnabled } from "./detector";

/** Every analyzer gets the live-video wrapper (throttling + coalescing of transcript updates, timeline) and `coverage`. */
export function createAnalyzer(config: AnalyzerConfig): Analyzer {
  // Vision only for API modes: the offline engine ("mock") must never touch the network.
  const vision = config.mode === "mock" ? undefined : createVision(config);
  // Enrichment (topics, claims) sits INSIDE the vision wrapper: on the second pass withVision hands it the item with
  // the text read from the pictures, so memes and screenshots get topics and claims too.
  return withCoverage(withLiveVideo(withVision(withEnrichment(createBaseAnalyzer(config)), vision)));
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
  return { ...calibrated, overall: overall(calibrated.signals) };
}
