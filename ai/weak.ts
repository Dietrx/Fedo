/**
 * The weak-signal line for short posts (`AnalysisResult.weakSignal`): the strongest technique just BELOW the display
 * line, when there is a quote to show for it. The panel then reads "Weak signal: …" instead of only "No strong signals".
 *
 * Strict on purpose. On the gold set the band from 0.35 to 0.5 was a real technique in about 1 of 16 cases, so a number
 * alone is noise. A quote (a lexicon hit, or a sentence the model itself rated 0.5 or more) is the only thing that makes
 * the line worth showing. It never counts: not in `overall`, not in the stats, the buddy stays silent.
 */
import type { AnalysisInput, Signal, SignalKey } from "@contracts";
import { MIN_WORDS, wordCount } from "./coverage";

const MAX_WORDS = 40;
const WEAK_FROM = 0.35;
const SHOWN_FROM = 0.5;
/**
 * A topic and the picture estimate are not wording techniques. `possible_ai_slop`: a single stock phrase must not surface
 * as "weak signal" (below a label the slop rules stay silent; with a label the row is shown anyway).
 */
const NOT_A_TECHNIQUE = new Set<SignalKey>(["political_content", "synthetic_media", "possible_ai_slop"]);

export function weakSignalOf(input: AnalysisInput, signals: Signal[]): Signal | undefined {
  if (input.kind !== "post") return undefined;
  const kind = input.item.kind;
  if (kind !== undefined && kind !== "post") return undefined;
  const words = wordCount(input);
  if (words < MIN_WORDS || words > MAX_WORDS) return undefined;

  const techniques = signals.filter((s) => !NOT_A_TECHNIQUE.has(s.key));
  if (techniques.some((s) => s.score >= SHOWN_FROM)) return undefined;
  return techniques
    .filter((s) => s.score >= WEAK_FROM && Boolean(s.evidence?.trim()))
    .reduce<Signal | undefined>((best, s) => (!best || s.score > best.score ? s : best), undefined);
}
