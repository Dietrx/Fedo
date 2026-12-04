/**
 * When does the buddy speak, and what does it say? Pure logic, tested in ui/test/buddy.test.ts.
 * The buddy stays quiet unless at least one of these holds for the post most in view:
 *   a technique ≥ minScore · overall level medium/high · a picture/video with signs of AI (AI banner on)
 *   · a checkable claim (fact-check on).
 * It then says ONE sentence, strongest reason first.
 */
import type { AnalysisResult, Claim, FeatureFlags, MediaVerdict, Signal } from "@contracts";
import { levelWord, pctL, t, techniqueSentence, type Lang } from "./i18n";
import { bannerVerdicts, mediaKind } from "./media-banner";
import { rankSignals } from "./theme";

export interface SpeakOpts {
  minScore: number;
  features: Pick<FeatureFlags, "factCheck" | "mediaCheck">;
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

/** Techniques at or above the threshold, strongest first (topics are not techniques). */
export const loudTechniques = (r: AnalysisResult, minScore: number) => rankSignals(r.signals).filter((s) => s.score >= minScore);

export const topClaim = (r: AnalysisResult): Claim | undefined =>
  [...(r.claims ?? [])].filter((c) => c && typeof c.text === "string" && c.text.trim()).sort((a, b) => b.score - a.score)[0];

/** The media verdict worth mentioning: a "likely" beats a "possible", then the higher score. */
export function strongMedia(r: AnalysisResult): MediaVerdict | undefined {
  return bannerVerdicts(r.media).sort((a, b) => (mediaKind(b) === "likely" ? 1 : 0) - (mediaKind(a) === "likely" ? 1 : 0) || b.aiScore - a.aiScore)[0];
}

export function shouldSpeak(r: AnalysisResult, o: SpeakOpts): BuddyReason | undefined {
  if (loudTechniques(r, o.minScore).length) return "technique";
  if (o.features.mediaCheck && strongMedia(r)) return "media";
  if (r.overall && (r.overall.level === "medium" || r.overall.level === "high")) return "level";
  if (o.features.factCheck && topClaim(r)) return "claim";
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
    const m = strongMedia(r)!;
    const kind = mediaKind(m)!;
    const what = m.type === "image" ? "image" : "video"; // a gif reads as a video to most people
    return { reason, text: t(lang, `buddy.media.${kind}.${what}` as const, { pct: pctL(m.aiScore, lang) }), media: m, claim };
  }
  if (reason === "level") return { reason, text: t(lang, "buddy.level", { level: levelWord(r.overall!.level, lang) }), claim };
  return { reason, text: t(lang, "buddy.claim"), claim };
}

/** Screen-reader throttle: at most one announcement per `gap` ms. Returns how long to wait before announcing (0 = now). */
export const announceDelay = (lastAt: number | undefined, now: number, gap = 5000) => (lastAt === undefined ? 0 : Math.max(0, lastAt + gap - now));
