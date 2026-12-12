/**
 * Contra round 2: attaches the slop notice (`AnalysisResult.slop`, see ai/slop.ts) to the result of any analyzer.
 * It sits OUTSIDE the vision wrapper (ai/index.ts): `result.media` exists only after it, and the reason
 * `picture_filler` reads those verdicts. It never causes a picture check and never changes a score or the level.
 * Partial results (transcript updates) get a notice like any other; the ui hides the chip for partial results.
 */
import type { Analyzer, AnalysisResult } from "@contracts";
import { slopNoticeOf } from "./slop";

let warned = false;

export function withSlop(inner: Analyzer): Analyzer {
  return {
    async analyze(input) {
      const result = await inner.analyze(input);
      try {
        const slop = slopNoticeOf(input, result);
        if (slop) return { ...result, slop };
        // A missing field means "nothing found": a stale or `undefined` key from the inner analyzer is taken out.
        if (!("slop" in result)) return result;
        const { slop: _stale, ...rest } = result;
        return rest as AnalysisResult;
      } catch (e) {
        if (!warned) console.warn("[fedo:ai] slop notice failed, result unchanged:", e instanceof Error ? e.message : e);
        warned = true;
        return result;
      }
    },
  };
}
