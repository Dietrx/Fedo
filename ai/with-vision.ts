/**
 * Adds eyes to any analyzer (local, Jev, LLM).
 *
 *   text analysis ──┐ start together: a post without text in its picture costs no extra time
 *   vision ─────────┤
 *                   └─ picture contains real text → analyze once more WITH that text
 *                      (it is part of the message: memes, overlaid headlines, screenshots)
 *
 * Then: `synthetic_media` signal from the vision score, source "combined", and coverage "full" when every picture of an
 * image post was looked at.
 *
 * Contra round 2: a picture estimate no longer moves the post's level. `overall`, `explanation`, `explanations` and the
 * weak-signal line stay what the text side found: the level means "how heavily persuasion techniques are used", and a
 * picture estimate is not a wording technique (most single-look estimates sit on real photos). The signal itself stays
 * in `signals` for the panel row.
 *
 * `result.media` = one verdict per picture/video in tier order fact > said > estimate (see media-check.ts: the platform
 * label, what someone states, then vision and detector in agreement). Timing, with ONE absolute deadline for the displayed result:
 *
 *   hard cap for the whole call: 4 s for posts with text, 8 s for a post that is nothing but a picture
 *   (vision attempts + OCR re-analysis included); at the cap the best result so far is returned
 *   detector deadline = t0 + 4 s, or — image-only posts — the moment vision answered if later (never past the cap)
 *   vision answers → the OCR re-analysis starts at once (never waits for the detector)
 *                  → the detector (optional, paid) is asked only for pictures vision scored ≥ 0.3 or had no answer
 *                    for; whatever it returns before the deadline counts, it never extends the deadline
 *
 * Without vision (offline mode) only what needs no network is attached: the platform's own label (fact) and what
 * someone states (said). A post whose every picture is stated is not sent to the detector either.
 *
 * Contra: the pictures of a "web" page are NOT looked at here. A provider would have to download them from the site
 * (the demo news site forbids such fetchers in its robots file); the page script reads their bytes itself and each
 * picture is checked through `MediaChecker.checkPicture`. Here every picture of a web item starts as "not checked"
 * and the glue replaces the verdict when that check answers. Model-written reasons are asked for in the reader's
 * language (`input.lang`).
 */
import type { AnalysisInput, AnalysisResult, Analyzer, Signal } from "@contracts";
import { MIN_WORDS, coverageOf, wordCount } from "./coverage";
import { isDetectorEnabled, withDeadline } from "./detector";
import { buildMediaVerdicts, detectorCandidates, detectRefs, localMediaVerdicts, type DetectorScores } from "./media-check";
import { statedVerdicts } from "./stated";
import type { SeenItem } from "./state";
import { imageRefs, imageUrls, type Vision, type VisionResult } from "./vision";

/** Below this the picture has no message of its own (a logo, a street sign) → not worth a second pass. */
const MIN_IMAGE_WORDS = MIN_WORDS;
/**
 * Vision usually answers in ~1 s, but providers hiccup (measured up to 14 s). A post never waits longer than this for its
 * picture: after that the text-only result is shown (coverage stays "text_only"). The answer still lands in
 * the vision cache, so the next analysis of the same picture gets it for free.
 */
const VISION_WAIT_MS = 4_000;
/**
 * A post that is nothing but a picture waits for vision — but not forever: vision has two 8 s attempts, so without a
 * cap a post could hang ~16 s plus re-scoring. 8 s from the start covers one full attempt including the OCR pass.
 */
const IMAGE_ONLY_CAP_MS = 8_000;
/** Starting a paid detector call that cannot finish before the deadline would only burn quota. */
const MIN_DETECTOR_WINDOW_MS = 1_000;

export interface WithVisionOptions {
  /** the 4 s wait / cap for posts with text (tests use less) */
  waitMs?: number;
  /** the 8 s cap for image-only posts (tests use less) */
  imageOnlyCapMs?: number;
}

export function withVision(inner: Analyzer, vision?: Vision, opts: WithVisionOptions = {}): Analyzer {
  if (!vision) return withPlatformLabels(inner);
  const waitMs = opts.waitMs ?? VISION_WAIT_MS;
  const imageOnlyCapMs = opts.imageOnlyCapMs ?? IMAGE_ONLY_CAP_MS;
  return {
    async analyze(input) {
      const t0 = Date.now();
      const id = input.item.id;
      if (input.item.platform === "web") {
        // Text analysis only; a platform label still wins, a picture whose own caption says so is "said", every other
        // picture is "unknown" until its own check answers.
        if (input.item.media.length) console.debug(`[fedo:ai] vision ${id}: web page → pictures are checked one by one from their bytes, not here`);
        return withMedia(await inner.analyze(input), input, undefined, undefined);
      }
      if (input.item.media.length && !imageUrls(input.item).length) {
        // e.g. a video whose only URL is a blob: and that has no poster → nothing a server could fetch
        console.log(`[fedo:ai] vision ${id}: skipped, ${input.item.media.length} media but no fetchable image URL`);
      }
      const looking = vision.look(input.item, input.lang);
      const blind = inner.analyze(input);
      // A post that is nothing but a picture has no text-only result worth showing ("not enough text") → it waits for
      // the picture, up to its own cap. Everything else gets its text result after VISION_WAIT_MS.
      const imageIsAllThereIs = wordCount(input) < MIN_WORDS;
      const capAt = t0 + (imageIsAllThereIs ? imageOnlyCapMs : waitMs);
      const seen = await withDeadline(looking, capAt - Date.now(), undefined);
      const deadline = Math.min(capAt, Math.max(t0 + waitMs, imageIsAllThereIs ? Date.now() : 0));
      const detecting = startDetector(vision, input, seen, deadline, Math.min(MIN_DETECTOR_WINDOW_MS, waitMs / 4));
      if (!seen) {
        if (imageUrls(input.item).length) console.log(`[fedo:ai] vision ${id}: no answer after ${Date.now() - t0} ms → text-only result`);
        const [result, scores] = await Promise.all([blind, until(detecting, deadline)]);
        return withMedia(result, input, undefined, scores);
      }
      console.log(`[fedo:ai] vision ${id}: ${seen.seen} image(s), ${wordsIn(seen.text)} words in image, synthetic ${seen.synthetic} (${Date.now() - t0} ms)`);

      const hasMessage = wordsIn(seen.text) >= MIN_IMAGE_WORDS;
      const item: SeenItem = { ...input.item, imageText: hasMessage ? calm(seen.text) : undefined, imageDescription: seen.description || undefined };
      // The blind result is only good enough if the picture says nothing. Otherwise score again with the image text —
      // started right now, in parallel with the detector.
      const rescoring = hasMessage ? withDeadline(inner.analyze({ ...input, item } as AnalysisInput), capAt - Date.now(), undefined) : blind;
      const [base, scores] = await Promise.all([rescoring, until(detecting, deadline)]);
      if (!base) {
        // The OCR pass did not make the cap → the blind result, plus what we know about the pictures. Coverage stays as
        // the blind analysis says (the image text was NOT scored), no "full".
        console.log(`[fedo:ai] vision ${id}: image-text re-analysis missed the ${capAt - t0} ms cap → blind result`);
        return withMedia(await blind, input, seen, scores);
      }
      return merge(base, seen, input, hasMessage, scores);
    },
  };
}

/**
 * The optional detector, only where it can change the answer and still make the deadline: not for platform-labelled
 * items (the label outranks it), not when every media entry is stated (said outranks it too: no paid call), only for
 * pictures vision scored ≥ 0.3 or could not score, and only with ≥ 1 s left.
 */
function startDetector(vision: Vision, input: AnalysisInput, seen: VisionResult | undefined, deadline: number, minWindowMs: number): Promise<DetectorScores> | undefined {
  if (!vision.detector || !isDetectorEnabled() || input.item.labels?.aiGenerated || deadline - Date.now() < minWindowMs) return undefined;
  if (input.item.media.length && statedVerdicts(input.item).length >= input.item.media.length) return undefined;
  const refs = detectorCandidates(imageRefs(input.item), seen);
  return refs.length ? detectRefs(vision.detector, refs) : undefined;
}

const until = (p: Promise<DetectorScores> | undefined, deadline: number) => (p ? withDeadline(p, deadline - Date.now(), undefined) : Promise.resolve(undefined));

/**
 * Offline / no vision endpoint: what can be said without any network is still shown. The platform's own "AI-generated"
 * label (fact), else what someone states (said; on a news page only the pictures whose own caption says so, so the list
 * can be shorter than `item.media`). Nothing else changes.
 */
function withPlatformLabels(inner: Analyzer): Analyzer {
  return {
    async analyze(input) {
      const result = await inner.analyze(input);
      const local = localMediaVerdicts(input.item);
      return local.length ? { ...result, media: local } : result;
    },
  };
}

/** Attaches per-media verdicts (undefined evidence → "unknown"); an item without media keeps its result untouched. */
function withMedia(result: AnalysisResult, input: AnalysisInput, seen: VisionResult | undefined, scores: DetectorScores | undefined): AnalysisResult {
  const media = buildMediaVerdicts(input.item, { vision: seen, detector: scores });
  return media ? { ...result, media } : result;
}

function merge(base: AnalysisResult, seen: VisionResult, input: AnalysisInput, hasMessage: boolean, scores?: DetectorScores): AnalysisResult {
  const synthetic: Signal = { key: "synthetic_media", score: seen.synthetic, evidence: seen.syntheticReason };
  // The signal stays (the ui's panel row). It moves nothing else.
  const signals = [...base.signals.filter((s) => s.key !== "synthetic_media"), synthetic];
  const onlyImages = input.item.media.every((m) => m.type === "image");
  // Round 2: `overall`, `explanation`, `explanations` and the weak-signal line are the text side's, whatever the picture
  // score. Everything else it found (`ad`, `postKind`, `link`, `articleSignals`, `topics`, `claims`) passes through too.
  return {
    ...withMedia(base, input, seen, scores),
    signals,
    source: "combined",
    // Videos: we saw one still frame, not the video → coverage stays whatever the text/speech side says.
    coverage: onlyImages && seen.seen >= input.item.media.length ? "full" : hasMessage && coverageOf(input) === "insufficient" ? "text_only" : base.coverage,
  };
}

/**
 * Meme and poster text is set in capitals by convention, not to shout. Left as it is, every meme would
 * score as "sensational language". Mostly-uppercase image text is therefore brought to sentence case.
 */
function calm(text: string): string {
  const letters = text.replace(/[^\p{L}]/gu, "");
  const upper = letters.replace(/[^\p{Lu}]/gu, "").length;
  if (letters.length < 8 || upper / letters.length < 0.7) return text;
  return text.toLowerCase().replace(/(^|[.!?…]\s+)(\p{L})/gu, (_, lead: string, first: string) => lead + first.toUpperCase()).replace(/\bi\b/g, "I");
}

const wordsIn = (t: string) => t.split(/\s+/).filter((w) => /\p{L}{2,}/u.test(w)).length;
