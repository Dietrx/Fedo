/**
 * v0.3 AI-GENERATED MEDIA (owner: Team C). Contract: MediaChecker in contracts/modules.ts — never rejects.
 *
 * Contra round 2, three honest states, strongest first (contracts `mediaTier`; the first that applies to a picture decides):
 *   1. fact       the platform itself says "AI-generated" → a fact about the item, score 1
 *   2. said       someone we can name says so (stated.ts: the post, a Community Note, a page label, a picture caption), or a
 *                 known generator mark the picture model READ in the picture. `label: "unknown"`, `aiScore: 0` on purpose
 *   3. estimate   the vision model (capped at 0.9, not a forensic tool) and the detector (Sightengine `genai`, capped at 0.99)
 *                 see signs. They AGREE instead of one overriding the other: both ≥ 0.5 → `looks: 2`, `second: "detector"`;
 *                 one alone → `looks: 1` (a quiet line in the panel, no badge)
 *   none of them  "no signs" when a model answered, else "unknown": we did not look, so we say nothing
 * A picture that is stated is never sent to a model or detector: nothing a model says can outrank the statement.
 *
 * Labels, three honest states (the false-alarm rate of the models was never measured):
 *   likely_ai     ONLY the platform label: something the platform states, not something we guessed
 *   possible_ai   a detector or vision score ≥ 0.5: a model's estimate, however high the score
 *   no_signs      a detector or vision score below 0.5 (also an estimate)
 *   unknown       nobody looked
 * `aiScore` stays as it is (contract field, used for ordering); the reader never sees it as a percentage, and no
 * `reason` written here carries one. Wording everywhere: "signs of", never "fake".
 *
 * Contra: `checkPicture` checks ONE picture (tools page, pictures the page script read itself). Two independent
 * answers that are never merged: what the file says about its origin (read locally from the original bytes, in
 * every mode, see provenance.ts) and the picture model's estimate from a reduced copy (a category, no score; the
 * `aiScore` 0.7 / 0.1 of its verdict are fixed places in the order, not measurements). The detector is not asked here.
 *
 * The confirm look: a one-look estimate on a photo-like picture carries `recheck: true` (`worthConfirm`). With the reader's
 * switch on, the glue then sends that picture with `PictureCheckRequest.confirm`, and `checkPicture` asks the confirm look
 * (vision.ts) instead of the plain strict one. Only its "signs" makes the estimate `looks: 2` (`mergeVerdicts`).
 */
import type { AnalyzerConfig, FeedItem, MediaChecker, MediaVerdict, OriginReport, PictureCheck, PictureCheckRequest, VideoFrames } from "@contracts";
import { createDetector, withDeadline, type Detector } from "./detector";
import { readOrigin } from "./provenance";
import { statedVerdicts } from "./stated";
import { createVision, imageRefs, isPictureInput, type ImageRef, type PictureEstimate, type Vision, type VisionResult } from "./vision";

/** From this score up a model's estimate is "possible signs of AI"; below it "no signs found". */
export const POSSIBLE_AI = 0.5;
/** A detector is a statistical model, not a proof → never 1 (contract: below 1 unless platform label / C2PA). */
const DETECTOR_CAP = 0.99;
/** Same cap as vision.ts applies to its own scores; repeated here so frames and fakes obey it too. */
const VISION_CAP = 0.9;
/** checkFrames must resolve within 8 s (brief); checkItem uses the same budget. */
const BUDGET_MS = 8_000;
/** Below this vision score the (paid, quota-limited) detector is not asked: nothing visible to confirm. */
export const DETECTOR_MIN_VISION = 0.3;
/** Frames of one video: at most this many detector calls (quota), spread over the clip. */
const MAX_DETECTOR_FRAMES = 2;
const MAX_FRAME_CACHE = 300;
const MAX_PICTURE_CACHE = 300;
/** The single-picture check: the model call has 15 s (vision.ts); this is the outer limit for a call that ignores its own. */
const PICTURE_BUDGET_MS = 16_000;
/** The origin reader takes original files up to this size (the tools page sends them as base64 in one message). */
const MAX_ORIGINAL_BYTES = 10 * 1024 * 1024;
/** Fixed places of a single-picture estimate in the order of verdicts. The model gives a category, never a score. */
const PICTURE_SIGNS_SCORE = 0.7;
const PICTURE_NO_SIGNS_SCORE = 0.1;
/** A paid call needs at least this much budget left to be able to answer in time (≈ a fast Sightengine round trip). */
const MIN_CALL_WINDOW_MS = 1_000;

/** Label for a MODEL's score (detector, vision). A model can only estimate → never "likely_ai", whatever the score. */
export function labelFor(score: number): MediaVerdict["label"] {
  return score >= POSSIBLE_AI ? "possible_ai" : "no_signs";
}

export function platformLabelVerdicts(item: FeedItem): MediaVerdict[] {
  if (!item.labels?.aiGenerated) return [];
  return item.media.map((m, i) => labelVerdict(i, m.type));
}

function labelVerdict(mediaIndex: number, type: MediaVerdict["type"]): MediaVerdict {
  return { mediaIndex, type, aiScore: 1, label: "likely_ai", reason: "Labelled as AI-generated by the platform", provider: "platform-label" };
}

/** What can be said about an item's media without any network: the platform's label (fact), else what someone states (said), else nothing. */
export function localMediaVerdicts(item: FeedItem): MediaVerdict[] {
  const labelled = platformLabelVerdicts(item);
  return labelled.length ? labelled : statedVerdicts(item);
}

/**
 * A mark that IS a known picture generator's name or the words "AI-generated": the WHOLE mark, not a word inside it.
 * The picture model is asked for "a visible watermark or label that names the picture's origin", so it also returns
 * agency and institute credits, and those carry the same words: "Imagen: EFE" (Spanish for "picture"), "Gemini
 * Observatory/NSF", "Firefly Aerospace", "Meta AI Research", and denials such as "Not AI-generated".
 * Allowed around the name: "made with" / "generated by", the vendor ("Adobe Firefly"), a version ("DALL-E 3"), a year
 * ("© Sora 2026"). The bare word "imagen" is not a mark; "Google Imagen" and "Imagen 3" are.
 * This is a model READING a word in a picture. UNMEASURED how often it misreads.
 */
const MARK_LEAD = "(?:(?:made|created|generated|imagined)\\s+(?:with|by)\\s+)?";
const MARK_VERSION = "(?:\\s+(?:ai|v?\\d[\\d.]*))?";
const GENERATOR_MARK = new RegExp(
  `^${MARK_LEAD}(?:` +
    `(?:(?:adobe|google|openai|xai|microsoft)\\s+)?(?:grok(?:\\s+imagine)?|sora|veo|gemini|meta ai|dall[·-]?e|midjourney|firefly|bing image creator)${MARK_VERSION}` +
    `|google\\s+imagen${MARK_VERSION}|imagen\\s+v?\\d[\\d.]*` +
    `)(?:\\s+\\d{4})?$` +
    `|^(?:ai[- ]generated|made with ai|ki[- ]generiert)(?:\\s+(?:image|picture|content|bild))?$`,
  "iu",
);
/** A mark that says the opposite ("Not AI-generated", "100% human made", "sin IA") is never a generator mark. */
const MARK_DENIES = /(?<![\p{L}\p{N}])(?:not|no|non|nicht|kein\p{L}*|ohne|human|sin)(?![\p{L}\p{N}])/iu;

export function isGeneratorMark(mark: string): boolean {
  if (typeof mark !== "string" || MARK_DENIES.test(mark)) return false;
  // Symbols around the words are not part of the name: "© Sora 2026", "Grok ™", "[AI-generated]".
  const words = mark.replace(/[©®™]/gu, " ").replace(/\s+/gu, " ").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  return GENERATOR_MARK.test(words);
}

/** A mark only counts on a picture of these kinds. A screenshot of a Grok chat shows the word "Grok" as app text; a missing kind is no kind. */
const MARK_KINDS: readonly unknown[] = ["photo", "illustration", "render"] satisfies NonNullable<PictureCheck["kind"]>[];

/** The mark when it makes a statement ("said", by "visible-mark"): a known generator mark on a picture of an allowed kind. Else undefined. */
export const readMark = (mark: string | undefined, kind: PictureCheck["kind"] | undefined): string | undefined => (mark && MARK_KINDS.includes(kind) && isGeneratorMark(mark) ? mark : undefined);

/**
 * Is a one-look estimate on this entry worth the confirm look? Only a picture (not a video still), and only when the look
 * called it a photo or named no kind. Screenshots, memes, drawings, renders, charts and documents keep their quiet line:
 * the strict instruction answers "cannot tell" for most of them anyway (`pictureEstimate`, the kind gate).
 */
export function worthConfirm(type: MediaVerdict["type"], kind: PictureCheck["kind"] | undefined): boolean {
  return type === "image" && (kind === undefined || kind === "photo");
}

/** Detector scores per media index, as far as they arrived. */
export type DetectorScores = Map<number, number>;

/**
 * One verdict per entry of `item.media`, by the evidence order above. Returns undefined for an item without media
 * (no `media` field at all is cleaner than an empty list for the UI and the stats).
 */
export function buildMediaVerdicts(item: FeedItem, evidence: { vision?: VisionResult; detector?: DetectorScores } = {}): MediaVerdict[] | undefined {
  if (!item.media.length) return undefined;
  const labelled = Boolean(item.labels?.aiGenerated);
  const stated = labelled ? [] : statedVerdicts(item);
  return item.media.map((m, i): MediaVerdict => {
    // 1. fact
    if (labelled) return labelVerdict(i, m.type);
    // 2. said: someone we can name …
    const said = stated.find((s) => s.mediaIndex === i);
    if (said) return said;
    // 3. … or a known generator mark the feed look read in the picture
    const v = evidence.vision?.images?.find((x) => x.mediaIndex === i);
    const mark = readMark(v?.mark, v?.kind);
    if (mark) return { ...unknownVerdict(i, m.type), said: { by: "visible-mark", quote: mark } };
    // 4. models, with agreement: two tools that both see signs are one verdict with `looks: 2`, never an override
    const d = evidence.detector?.get(i);
    const visionSees = v !== undefined && v.synthetic >= POSSIBLE_AI;
    const detectorSees = d !== undefined && d >= POSSIBLE_AI;
    // An estimate from ONE check on a photo-like picture is marked as worth the confirm look.
    const recheck = worthConfirm(m.type, v?.kind) ? { recheck: true as const } : {};
    if (v && visionSees) return { ...visionVerdict(i, m.type, v.synthetic, v.reason), ...(detectorSees ? { looks: 2 as const, second: "detector" as const } : { looks: 1 as const, ...recheck }) };
    if (d !== undefined && detectorSees) return { ...detectorVerdict(i, m.type, d), looks: 1, ...recheck };
    if (v) return visionVerdict(i, m.type, v.synthetic, v.reason); // "no signs"
    if (d !== undefined) return detectorVerdict(i, m.type, d); // "no signs"
    return unknownVerdict(i, m.type);
  });
}

function detectorVerdict(mediaIndex: number, type: MediaVerdict["type"], raw: number): MediaVerdict {
  const aiScore = round(Math.min(DETECTOR_CAP, Math.max(0, raw)));
  // No reason: all a detector has is its number, and the reader gets no percentage (the provider is named anyway).
  return { mediaIndex, type, aiScore, label: labelFor(aiScore), provider: "detector" };
}

function visionVerdict(mediaIndex: number, type: MediaVerdict["type"], raw: number, reason?: string): MediaVerdict {
  const aiScore = round(Math.min(VISION_CAP, Math.max(0, raw)));
  const label = labelFor(aiScore);
  return { mediaIndex, type, aiScore, label, reason: label === "no_signs" ? undefined : reason, provider: "vision" };
}

function unknownVerdict(mediaIndex: number, type: MediaVerdict["type"]): MediaVerdict {
  return { mediaIndex, type, aiScore: 0, label: "unknown", provider: "vision" };
}

/**
 * Pictures worth a detector call: vision scored them ≥ 0.3, or vision has no score for them (no answer at all, or
 * the score could not be attributed to that picture). A clean vision verdict is not double-checked → quota.
 */
export function detectorCandidates(refs: ImageRef[], seen: VisionResult | undefined): ImageRef[] {
  if (!seen) return refs;
  return refs.filter((r) => {
    const v = seen.images?.find((x) => x.mediaIndex === r.mediaIndex);
    return !v || v.synthetic >= DETECTOR_MIN_VISION;
  });
}

/**
 * Detector over the pictures the vision model also sees (same selection, same 2-picture limit → quota stays
 * predictable). Never rejects; missing entries = no answer for that picture.
 */
export async function detectRefs(detector: Detector, refs: ImageRef[]): Promise<DetectorScores> {
  const scores: DetectorScores = new Map();
  await Promise.all(
    refs.map(async (r) => {
      const s = await detector.checkUrl(r.url).catch(() => undefined);
      if (s !== undefined) scores.set(r.mediaIndex, s);
    }),
  );
  return scores;
}

export interface MediaCheckerOptions {
  /** end-to-end budget per call, default 8 s (tests use less) */
  budgetMs?: number;
  /** outer limit of the single-picture model call, default 16 s (tests use less) */
  pictureBudgetMs?: number;
  /** injected for tests; default: built from the config */
  vision?: Vision;
  detector?: Detector;
}

export function createMediaChecker(config: AnalyzerConfig, opts: MediaCheckerOptions = {}): MediaChecker {
  const vision = opts.vision ?? createVision(config);
  // The detector normally rides on the Vision object; without a vision endpoint it can still stand alone.
  const detector = opts.detector ?? vision?.detector ?? createDetector(config);
  const budget = opts.budgetMs ?? BUDGET_MS;
  // Scaled down with test budgets so the rule stays testable; 1 s with the real 8 s budget.
  const minWindow = Math.min(MIN_CALL_WINDOW_MS, budget / 4);

  // Identical frame batches for the same video (re-sent by the page, two tabs) share one check.
  const frameCache = new Map<string, Promise<MediaVerdict>>();

  // One model answer per picture, language and kind of look (the signs are written in the reader's language; the plain
  // strict look and the confirm look are two different questions). Stored with media index 0.
  const pictureCache = new Map<string, Promise<PictureCheck>>();
  const pictureBudget = opts.pictureBudgetMs ?? PICTURE_BUDGET_MS;

  const pictureOnce = async (look: NonNullable<Vision["lookPicture"]>, preview: string, lang: string | undefined, confirm: boolean): Promise<PictureCheck> => {
    const est = await withDeadline(look(preview, lang, confirm ? { confirm: true } : undefined).catch(() => undefined), pictureBudget, undefined);
    if (!est) return { estimate: "not_checked", why: "no-answer", verdict: unknownVerdict(0, "image") };
    return { estimate: est.verdict, signs: est.verdict === "signs" ? est.signs : undefined, kind: est.kind, mark: est.mark, verdict: pictureVerdict(est) };
  };

  const framesOnce = async (frames: VideoFrames, type: MediaVerdict["type"], lang?: string): Promise<MediaVerdict> => {
    const t0 = Date.now();
    const left = () => budget - (Date.now() - t0);
    const images = (frames.frames ?? []).filter((f) => typeof f === "string" && f.startsWith("data:image/")).slice(0, 4);
    if (!images.length) return unknownVerdict(frames.mediaIndex, type);
    try {
      // Detector first, on at most 2 frames spread over the clip. Vision only without a detector answer: two paid calls for
      // one set of stills are not worth it, so a video estimate is always ONE look.
      if (detector) {
        const picked = spread(images, MAX_DETECTOR_FRAMES);
        const d = await withDeadline(maxScore(picked.map((f) => detector.checkData(f).catch(() => undefined))), left(), undefined);
        if (d !== undefined) return oneLook(detectorVerdict(frames.mediaIndex, type, d));
      }
      // Vision only when there is no detector or it gave no answer, within what is left of the budget.
      if (vision?.lookFrames && left() >= minWindow) {
        const v = await withDeadline(vision.lookFrames(images, lang).catch(() => undefined), left(), undefined);
        if (v) return oneLook(visionVerdict(frames.mediaIndex, type, v.synthetic, v.reason));
      }
    } catch (e) {
      console.warn("[fedo:ai] frame check failed:", e instanceof Error ? e.name : "unknown error");
    }
    return unknownVerdict(frames.mediaIndex, type);
  };

  return {
    async checkItem(item) {
      try {
        if (!item.media.length) return [];
        if (item.labels?.aiGenerated) return platformLabelVerdicts(item); // nothing can outrank it → no network
        // A stated entry is never sent to a model or detector. Feeds: a statement covers every entry → no network at all.
        // News pages: only the captioned pictures are left out.
        const stated = statedVerdicts(item);
        if (stated.length >= item.media.length) return stated;
        const open = stated.length ? withoutStated(item, stated) : item;
        const t0 = Date.now();
        const refs = imageRefs(open);
        const seen = vision && refs.length ? await withDeadline(vision.look(open).catch(() => undefined), budget, undefined) : undefined;
        // Detector only where vision saw something or had no answer, and only if its answer can still arrive within the
        // same budget — a paid call that cannot be used is never started.
        const left = budget - (Date.now() - t0);
        const candidates = detector && left >= minWindow ? detectorCandidates(refs, seen) : [];
        const scores = candidates.length ? await withDeadline(detectRefs(detector!, candidates), left, undefined) : undefined;
        return buildMediaVerdicts(item, { vision: seen, detector: scores }) ?? [];
      } catch (e) {
        console.warn("[fedo:ai] media check failed:", e instanceof Error ? e.name : "unknown error");
        return [];
      }
    },

    async checkFrames(frames: VideoFrames, item?: FeedItem, lang?: string): Promise<MediaVerdict> {
      const type = item?.media[frames.mediaIndex]?.type ?? "video";
      if (item?.labels?.aiGenerated) return labelVerdict(frames.mediaIndex, type);
      // Said outranks anything the stills could show → no paid call for a stated video.
      const said = item ? statedVerdicts(item).find((s) => s.mediaIndex === frames.mediaIndex) : undefined;
      if (said) return said;
      // Same video + same frames → same answer; a NEW batch from the same video (other moments) is checked anew.
      // The reason is written in the reader's language → another language is another entry.
      const key = `${frames.itemId}#${frames.mediaIndex}#${framesDigest(frames.frames ?? [])}#${lang ?? "en"}`;
      let pending = frameCache.get(key);
      if (!pending) {
        pending = framesOnce(frames, type, lang).then((v) => {
          if (v.label === "unknown") frameCache.delete(key); // no answer → a later batch may try again
          return v;
        });
        frameCache.set(key, pending);
        if (frameCache.size > MAX_FRAME_CACHE) frameCache.delete(frameCache.keys().next().value!);
      }
      return pending;
    },

    async checkPicture(req: PictureCheckRequest, opts: { model?: boolean } = {}): Promise<PictureCheck> {
      const mediaIndex = typeof req?.mediaIndex === "number" && Number.isInteger(req.mediaIndex) && req.mediaIndex >= 0 ? req.mediaIndex : 0;
      const verdict = unknownVerdict(mediaIndex, "image");
      try {
        // What the file itself says: local, no network, in every mode. A file that cannot be read does not stop the check.
        const origin = originOf(req?.original);
        const preview = isPictureInput(req?.preview) ? req.preview : undefined;
        if (!preview && !origin) return { estimate: "not_checked", why: "bad-file", verdict };
        if (opts.model === false) return { estimate: "not_checked", why: "needs-cloud", origin, verdict };
        if (!preview) return { estimate: "not_checked", why: "bad-file", origin, verdict };
        const look = vision?.lookPicture?.bind(vision);
        if (!look) return { estimate: "not_checked", why: "setup", origin, verdict };

        // A data URL is fingerprinted; an address is short and is its own key (two addresses can share start, end and length).
        const confirm = req.confirm === true;
        const key = `${preview.startsWith("data:") ? framesDigest([preview]) : preview}|${req.lang ?? "en"}${confirm ? "|confirm" : ""}`;
        let pending = pictureCache.get(key);
        if (!pending) {
          pending = pictureOnce(look, preview, req.lang, confirm).then((check) => {
            if (check.estimate === "not_checked") pictureCache.delete(key); // no answer is never stored → the next call asks again
            return check;
          });
          pictureCache.set(key, pending);
          if (pictureCache.size > MAX_PICTURE_CACHE) pictureCache.delete(pictureCache.keys().next().value!);
        }
        const check = await pending;
        // The stored answer belongs to the picture, not to a caller: origin and media index are this caller's own.
        return { ...check, origin, verdict: { ...check.verdict, mediaIndex } };
      } catch (e) {
        console.warn("[fedo:ai] picture check failed:", e instanceof Error ? e.name : "unknown error");
        return { estimate: "not_checked", why: "no-answer", verdict };
      }
    },
  };
}

/**
 * The model's category as a MediaVerdict (provider "vision"). "cannot_tell" is no estimate → "unknown".
 * Contra round 2: a known generator mark read in a photo, illustration or render is a statement (said, by "visible-mark")
 * and outranks the estimate; an estimate from this ONE look carries `looks: 1`.
 */
export function pictureVerdict(est: PictureEstimate): MediaVerdict {
  const mark = readMark(est.mark, est.kind);
  if (mark) return { ...unknownVerdict(0, "image"), said: { by: "visible-mark", quote: mark } };
  if (est.verdict === "signs" && est.signs[0]) {
    return { mediaIndex: 0, type: "image", aiScore: PICTURE_SIGNS_SCORE, label: "possible_ai", reason: `${est.signs[0].where}: ${est.signs[0].what}`, provider: "vision", looks: 1 };
  }
  if (est.verdict === "no_signs") return { mediaIndex: 0, type: "image", aiScore: PICTURE_NO_SIGNS_SCORE, label: "no_signs", provider: "vision" };
  return unknownVerdict(0, "image");
}

/** An estimate from one check says so (`looks: 1`); "no signs" and "unknown" carry no count. */
const oneLook = (v: MediaVerdict): MediaVerdict => (v.label === "possible_ai" ? { ...v, looks: 1 } : v);

/**
 * The item as the models may see it: a stated entry keeps its place (media indexes must not move) but loses its
 * addresses, so `imageRefs` skips it.
 */
function withoutStated(item: FeedItem, stated: MediaVerdict[]): FeedItem {
  const taken = new Set(stated.map((s) => s.mediaIndex));
  return { ...item, media: item.media.map((m, i) => (taken.has(i) ? { type: m.type, url: "" } : m)) };
}

/** base64 of the original file → what the file says about its origin. Not base64, empty or over 10 MB → undefined. */
export function originOf(original: unknown): OriginReport | undefined {
  if (typeof original !== "string" || !original || original.length > Math.ceil((MAX_ORIGINAL_BYTES * 4) / 3) + 4) return undefined;
  try {
    const binary = atob(original);
    if (!binary.length || binary.length > MAX_ORIGINAL_BYTES) return undefined;
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return readOrigin(bytes);
  } catch {
    return undefined;
  }
}

/**
 * Cheap fingerprint of a frame batch (no full hash over megabytes of base64): per frame its length plus the first and
 * last 64 chars, folded with FNV-1a. JPEG data differs at the end between frames, so different batches differ here.
 */
export function framesDigest(frames: string[]): string {
  let h = 0x811c9dc5;
  const feed = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
  };
  for (const f of frames) {
    const t = typeof f === "string" ? f : "";
    feed(`${t.length}|${t.slice(0, 64)}|${t.slice(-64)}|`);
  }
  return `${frames.length}-${(h >>> 0).toString(36)}`;
}

/** `n` items spread over the list (2 of 4 frames → the 2nd and the 4th): one shot early, one late in the clip. */
function spread<T>(list: T[], n: number): T[] {
  if (list.length <= n) return list;
  return Array.from({ length: n }, (_, i) => list[Math.floor(((i + 1) * list.length) / n) - 1]!);
}

/** The strongest frame decides (one generated shot is enough for a hint); undefined when no frame got an answer. */
async function maxScore(scores: Promise<number | undefined>[]): Promise<number | undefined> {
  const got = (await Promise.all(scores)).filter((s): s is number => s !== undefined);
  return got.length ? Math.max(...got) : undefined;
}

const round = (n: number) => Math.round(n * 100) / 100;
