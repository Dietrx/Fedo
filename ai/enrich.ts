/**
 * v0.3: adds `topics` and `claims` to every result (any analyzer). Both are local and cheap (< 1 ms),
 * so they never cost latency. Kept apart from the scoring so a bug here can never change a technique score.
 */
import type { Analyzer } from "@contracts";
import { extractClaims } from "./claims";
import { classifyTopics } from "./topics";

export function withEnrichment(inner: Analyzer): Analyzer {
  return {
    async analyze(input) {
      const result = await inner.analyze(input);
      try {
        const topics = classifyTopics(input);
        const claims = extractClaims(input, result);
        return { ...result, topics: topics.length ? topics : result.topics, claims: claims.length ? claims : result.claims };
      } catch (e) {
        console.warn("[fedo:ai] enrichment failed, result unchanged:", e instanceof Error ? e.message : e);
        return result;
      }
    },
  };
}
