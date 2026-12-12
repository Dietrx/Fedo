/**
 * Contra: the context row (`AnalysisResult.situation`). The owner's "second row in the Decisions model": besides the
 * techniques, the model also says which SITUATION a post stands in, or what it asks the reader to do (an election, a
 * call for donations, a call to petition, protest or boycott, a court case or investigation). The code name is
 * `situation` on purpose: `context` already means the surrounding text of a fact-check. The reader sees "Context".
 *
 * Wording rule: the four keys name a KIND of situation or what the post does, never a named event, never a side and
 * never an intention. One quiet line in Details, worded as an estimate; never in `signals`, `overall` or the explanation.
 *
 * Cloud mode only, on purpose NO local fallback: German "Wahl" also means "choice", "vote" is everyday wording, a bare
 * mention of an old election would show a context, no measured word list exists, and a fallback would make lines
 * appear after a timeout that the strict model rule below suppresses. Local mode, the chat analyzer and every Jev
 * fallback simply give a result without a `situation` key.
 *
 * Cost: the four questions (`SITUATION_QUESTIONS` in ai/questions.ts) ride on the whole-post request of posts and
 * articles only, no extra request: about +700 input tokens per post, about 7 cents per 1,000 posts. The real cost is
 * latency inside the 3 s timeout of the whole request (a miss turns the WHOLE result into the local fallback): unmeasured.
 *
 * UNVERIFIED thresholds on both providers: SITUATION_FROM 0.7 and SITUATION_LEAD 0.15 are a first guess (the lead as in
 * ai/kind.ts). On OpenAI the answers are sharpened with p^4 first (ai/jev.ts SHARPENED), so a raw answer of about 0.915
 * with a clear gap is needed; Jev/OpenRouter answers are only clamped. The paid gold run (eval/gold/situations.jsonl)
 * sweeps both numbers; only these two constants may change afterwards.
 *
 * Switch it off: `ASK_SITUATION = false` below removes the questions from the request; no result then has a situation.
 */
import { POST_SITUATIONS, type AdNotice, type AnalysisInput, type PostKindResult, type PostSituation, type PostSituationResult } from "@contracts";
import { MIN_WORDS, wordCount } from "./coverage";

/** Kill switch: false = the four questions are not asked, so no result carries a `situation`. */
export const ASK_SITUATION = true;
/** UNVERIFIED: the strongest answer must reach this (after the provider's sharpening). */
export const SITUATION_FROM = 0.7;
/** UNVERIFIED: ... and beat the second strongest by this much (a missing second counts as 0). */
export const SITUATION_LEAD = 0.15;

export type SituationAnswers = Partial<Record<`sit_${PostSituation}`, number>>;

/**
 * At most ONE situation, and only with a clear lead. Missing and non-finite answers are not ranked. Ties and correlated
 * pairs (an election post that also calls for a protest) stay quiet on purpose: a wrong context is worse than none.
 * The lead is compared with a 1e-9 tolerance, so 0.85 against 0.7 passes.
 */
export function pickSituation(answers: SituationAnswers, from = SITUATION_FROM, lead = SITUATION_LEAD): PostSituationResult | undefined {
  const ranked = POST_SITUATIONS.map((key) => ({ key, score: answers[`sit_${key}`] }))
    .filter((r): r is { key: PostSituation; score: number } => typeof r.score === "number" && Number.isFinite(r.score))
    // Array.prototype.sort is stable: a tie keeps the order of POST_SITUATIONS.
    .sort((a, b) => b.score - a.score);
  const [top, second] = ranked;
  if (!top || top.score < from || top.score - (second?.score ?? 0) + 1e-9 < lead) return undefined;
  return { key: top.key, score: Math.round(top.score * 100) / 100 };
}

/**
 * The one place that decides the context row (the UI only checks the shape). Nothing for a transcript update, a draft
 * or marked text (the questions were never asked there), nothing for a post under MIN_WORDS real words, nothing for a
 * joke, and no "Call for donations" next to an advertising notice (it would repeat or contradict it).
 */
export function situationOf(input: AnalysisInput, answers: SituationAnswers, found: { ad?: AdNotice; postKind?: PostKindResult } = {}): PostSituationResult | undefined {
  if (input.kind !== "post") return undefined;
  const { kind } = input.item;
  if (kind !== undefined && kind !== "post" && kind !== "article") return undefined;
  if (wordCount(input) < MIN_WORDS) return undefined;
  if (found.postKind?.key === "humour") return undefined;
  const picked = pickSituation(answers);
  if (picked?.key === "fundraising" && found.ad) return undefined;
  return picked;
}
