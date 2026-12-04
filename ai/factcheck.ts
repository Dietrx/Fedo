/**
 * v0.3 FACT-CHECK (owner: Team C). Placeholder from wave 0: honest offline answer until the web-grounded
 * implementation lands. Contract: FactChecker in contracts/modules.ts — resolve within 15 s, never reject.
 */
import type { AnalyzerConfig, FactChecker, FactCheckRequest, FactCheckResult } from "@contracts";

export function offlineFactCheck(req: FactCheckRequest, status: FactCheckResult["status"] = "offline", t0 = Date.now()): FactCheckResult {
  return {
    claim: req.claim,
    verdict: "unverifiable",
    confidence: 0,
    summary: status === "timeout" ? "No answer within 15 seconds." : status === "error" ? "The check failed." : "Fact-checks need the cloud mode.",
    sources: [],
    checkedAt: Date.now(),
    latencyMs: Date.now() - t0,
    status,
  };
}

export function createFactChecker(_config: AnalyzerConfig): FactChecker {
  return { async check(req) { return offlineFactCheck(req); } };
}
