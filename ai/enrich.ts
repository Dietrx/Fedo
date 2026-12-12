/**
 * Adds the fields that describe an item next to its technique scores, for EVERY analyzer:
 *   v0.3    `topics`, `claims`
 *   Contra  `ad` (advertising: labelled / hidden / open), `postKind` (kind of post), `link` (possible scam or slop link),
 *           `weakSignal` (short posts: the strongest technique just under the display line),
 *           `filter` (the categories of the reader's content filter the item matches, ai/content-filter.ts)
 * All local and cheap (a few ms at most), so they never cost latency. Kept apart from the scoring, inside one
 * try/catch, so a bug here can never change a technique score or the level.
 * The cloud analyzer (ai/jev.ts) brings its own `ad` and `postKind` (it has the model's answers); Local mode, the chat
 * path and every fallback get the rule-only versions here.
 */
import type { Analyzer, AnalysisResult } from "@contracts";
import { adNoticeOf } from "./ads";
import { extractClaims } from "./claims";
import { filterHitsOf } from "./content-filter";
import { wordCount } from "./coverage";
import { postKindOf } from "./kind";
import { linkVerdictOf } from "./links";
import { slopLocalScore } from "./slop";
import { classifyTopics } from "./topics";
import { weakSignalOf } from "./weak";

export function withEnrichment(inner: Analyzer): Analyzer {
  return {
    async analyze(input) {
      const result = await inner.analyze(input);
      try {
        // Topics: the analyzer's own answer wins when it has one (Jev reads the language, the word list only matches
        // vocabulary); the offline word list is the fallback (local mode, Jev unreachable, older results).
        const topics = result.topics ?? classifyTopics(input);
        const found = extractClaims(input, result);
        const claims = found.length ? found : result.claims;
        // The reader's own draft is never labelled as advertising, a kind or a link pattern.
        if (input.item.kind === "draft") return { ...withoutUndefined(result), topics, claims };

        const ad = result.ad ?? adNoticeOf(input, result.signals);
        // Reads the text found in pictures on the second pass of the vision wrapper (`imageText` on the item).
        // The slop cover is a RULE verdict ("a pattern match on wording and link"): it reads the rules' own slop score,
        // never the fused one. In Cloud mode a model's estimate can still produce the chip (ai/slop.ts), never the cover.
        const ruleSlop = slopLocalScore(input).score;
        const link = linkVerdictOf(input.item, [...result.signals.filter((s) => s.key !== "possible_ai_slop"), { key: "possible_ai_slop", score: ruleSlop }]);
        // `"postKind" in result`: the analyzer decided, also when it decided "no clear kind" (see ai/jev.ts).
        const kind = "postKind" in result ? result.postKind : postKindOf(input, { signals: result.signals, claims, ad });
        // "News report" by rule next to a possible scam or slop link would vouch for the post: no chip then.
        const postKind = link && kind?.key === "news" && kind.provider === "rules" ? undefined : kind;
        const weakSignal = weakSignalOf(input, result.signals);
        // The reader's content filter: the categories the item matches (ai/content-filter.ts). "filter" in result: the cloud analyzer asked the model and decided the two model-backed categories itself.
        const hits = filterHitsOf(input, { modelTopics: result.topics, signals: result.signals, asked: "filter" in result ? result.filter : undefined, words: wordCount(input), cloud: result.source !== "local" && result.source !== "mock" });
        return withoutUndefined({ ...result, topics, claims, ad, postKind, link, weakSignal, filter: hits.length ? hits : undefined });
      } catch (e) {
        console.warn("[fedo:ai] enrichment failed, result unchanged:", e instanceof Error ? e.message : e);
        return result;
      }
    },
  };
}

const CONTRA_KEYS = ["ad", "postKind", "link", "weakSignal", "filter"] as const;

/** A missing field means "nothing found"; an `undefined` one would only show up as noise in stored results and tests. */
function withoutUndefined(result: AnalysisResult): AnalysisResult {
  const out = { ...result };
  for (const key of CONTRA_KEYS) if (out[key] === undefined) delete out[key];
  return out;
}
