/**
 * When does the buddy speak, and what does it say? Pure logic, tested in ui/test/buddy.test.ts.
 * The buddy stays quiet unless at least one of these holds for the post most in view:
 *   a technique ≥ minScore · overall level medium/high · a picture/video that would carry a badge (AI banner on: the platform's
 *   label, a statement by someone, or an estimate with the reader's switch and two looks).
 * It then says ONE sentence, strongest reason first. A checkable claim alone does not make it speak (most news posts have one);
 * when it speaks for another reason, the claim is offered as "Check claim" (fact-check on).
 */
import type { AnalysisResult, Claim, FeatureFlags, MediaVerdict, Signal } from "@contracts";
import { isEstimate, levelWord, listedSignals, t, techniqueSentence, type Lang } from "./i18n";
import { bannerVerdicts, mediaKind, mediaSource, strongestFirst } from "./media-banner";
import { rankSignals } from "./theme";

export interface SpeakOpts {
  minScore: number;
  features: Pick<FeatureFlags, "factCheck" | "mediaCheck">;
  /** the reader's experimental "AI?" switch: only with it (and two looks) a picture estimate counts */
  estimateBadge?: boolean;
}

export type BuddyReason = "technique" | "media" | "level" | "claim";

export interface BuddyMessage {
  reason: BuddyReason;
  text: string;
  /** the technique that triggered it (reason "technique"), for the ring colour */
  signal?: Signal;
  /** the strongest checkable claim, when fact-checks are on (offered as "Check claim" whatever the reason) */
  claim?: Claim;
  media?: MediaVerdict;
}

/** Techniques at or above the threshold, strongest first (topics are not techniques; the picture estimate is about a picture, not about wording: never one). */
export const loudTechniques = (r: AnalysisResult, minScore: number) =>
  listedSignals(rankSignals(r.signals)).filter((s) => s.score >= minScore && !isEstimate(s.key));

export const topClaim = (r: AnalysisResult): Claim | undefined =>
  [...(r.claims ?? [])].filter((c) => c && typeof c.text === "string" && c.text.trim()).sort((a, b) => b.score - a.score)[0];

/** The media verdict worth mentioning: exactly the ones that get a badge; a platform label (fact) beats a statement, that beats an estimate. */
export function strongMedia(r: AnalysisResult, o?: Pick<SpeakOpts, "estimateBadge">): MediaVerdict | undefined {
  return bannerVerdicts(r.media, { estimateBadge: o?.estimateBadge, itemId: r.itemId }).sort(strongestFirst)[0];
}

export function shouldSpeak(r: AnalysisResult, o: SpeakOpts): BuddyReason | undefined {
  if (loudTechniques(r, o.minScore).length) return "technique";
  if (o.features.mediaCheck && strongMedia(r, o)) return "media";
  if (r.overall && (r.overall.level === "medium" || r.overall.level === "high")) return "level";
  return undefined;
}

export function buddyMessage(r: AnalysisResult, o: SpeakOpts, lang: Lang): BuddyMessage | undefined {
  const reason = shouldSpeak(r, o);
  if (!reason) return undefined;
  const claim = o.features.factCheck ? topClaim(r) : undefined;
  if (reason === "technique") {
    const s = loudTechniques(r, o.minScore)[0]!;
    return { reason, text: techniqueSentence(s.key, s.score, lang), signal: s, claim };
  }
  if (reason === "media") {
    const m = strongMedia(r, o)!;
    const kind = mediaKind(m)!;
    const what = m.type === "image" ? "image" : "video"; // a gif reads as a video to most people
    // never a percentage: the platform's label is a fact, a statement names who makes it, a model's score is an estimate
    return { reason, text: t(lang, `buddy.media.${kind}.${what}` as const, kind === "said" ? { who: mediaSource(m, lang) ?? "" } : {}), media: m, claim };
  }
  if (reason === "level") return { reason, text: t(lang, "buddy.level", { level: levelWord(r.overall!.level, lang) }), claim };
  // the reason "claim" is kept in the type (and worded) but `shouldSpeak` no longer gives it: a claim alone keeps the buddy quiet
  return { reason, text: t(lang, "buddy.claim"), claim };
}

/** Screen-reader throttle: at most one announcement per `gap` ms. Returns how long to wait before announcing (0 = now). */
export const announceDelay = (lastAt: number | undefined, now: number, gap = 5000) => (lastAt === undefined ? 0 : Math.max(0, lastAt + gap - now));
