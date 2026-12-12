/**
 * GLUE: may the scraper fetch this picture for the single-picture check? Asked right before every fetch
 * (`ScraperSink.wantsPicture`), so no picture is checked twice and nothing is fetched in Local mode.
 * Pure: content.ts fills in the facts.
 *
 * Known and accepted: after a look with the post that was slower than the analyzer's wait, the result says "not checked"
 * and this gate orders the single-picture check for the same picture while the look still completes, so that picture is
 * paid twice. Rare (a look slower than 4 s) and inside the picture budget (20 a minute, 600 a day). Making the gate wait
 * for a re-mount instead would leave the picture unchecked for good when the post never comes back: the scraper asks
 * only at 0, 3 and 8 s.
 */
import { mediaTier, type FeedItem, type MediaRef, type MediaTier, type MediaVerdict, type PictureBytes, type PictureCheck, type PictureCheckRequest, type Platform } from "@contracts";

export interface PictureAsk {
  /** Contra is switched on */
  enabled: boolean;
  /** Cloud mode (Local mode: no picture leaves the page) */
  cloud: boolean;
  /** feature switch "AI media" */
  mediaCheck: boolean;
  platform: Platform;
  /** type of the media entry at the asked index; missing = the item has no such entry */
  mediaType?: MediaRef["type"];
  /** the platform itself marks the item as AI-generated: a stated fact, no estimate needed */
  platformLabelled: boolean;
  /** the analysis result of the item is there */
  done: boolean;
  /** tier (`mediaTier`) of the verdict shown for this media index; missing = there is no verdict */
  tier?: MediaTier;
  /** estimates only: how many checks saw signs so far (missing = 1) */
  looks?: 1 | 2;
  /** estimates only: the analyzer marked the picture as worth the confirm look (`MediaVerdict.recheck`: photo-like, one look so far) */
  recheck?: boolean;
  /** the reader's switch "AI? badge on pictures (experimental)": only then an estimate is worth a second look */
  estimateBadge: boolean;
  /** this index was already asked for */
  alreadyAsked: boolean;
  /** how many pictures of this item were asked for so far */
  askedForItem: number;
}

/** At most this many pictures per item (or per web page) go to the picture model. */
export const MAX_PICTURES_PER_ITEM = 4;

export function wantsPicture(a: PictureAsk): boolean {
  if (!a.enabled || !a.cloud || !a.mediaCheck) return false;
  // `alreadyAsked`: a picture is fetched at most once. So a picture whose FIRST check was the strict single-picture look never
  // gets the confirm look. A look with the post that answers later is no agreement with it either: see `picturesForFold`.
  if (a.mediaType !== "image" || a.platformLabelled || a.alreadyAsked || a.askedForItem >= MAX_PICTURES_PER_ITEM) return false;
  // A stated fact or a statement by someone we can name needs no model, on feeds and on web pages.
  if (a.tier === "fact" || a.tier === "said") return false;
  // Web pages: the analyzer sees no picture bytes there, so every picture is asked for at once.
  if (a.platform === "web") return true;
  // Feeds: only after the result.
  if (!a.done) return false;
  // Nobody looked: the single-picture look.
  if (a.tier === undefined || a.tier === "unchecked") return true;
  // A model looked and found no signs: that stands.
  if (a.tier === "none") return false;
  // An estimate from ONE check: the confirm look, only if the reader asked for badges and only for a picture the analyzer
  // marked as worth it. A screenshot, meme, drawing, render, chart or document keeps its quiet line and costs no second request.
  return a.estimateBadge && a.looks !== 2 && a.recheck === true;
}

/**
 * After a yes of `wantsPicture`: is this the SECOND look at a picture that already has an estimate? Then its check is sent
 * with `PictureCheckRequest.confirm` (the confirm look). Feeds only: on a web page the gate says yes for every picture,
 * also one with an estimate, and those keep the single strict look.
 */
export function isSecondLook(a: Pick<PictureAsk, "platform" | "tier">): boolean {
  return a.platform !== "web" && a.tier === "estimate";
}

/**
 * The single-picture verdicts as they go into the fold (post-memory.ts `foldMedia`). On a feed two estimates are agreement
 * (`looks: 2`, the "AI?" badge) only when the later one came from the confirm look (`confirmed` = the media indexes whose check
 * was sent with `confirm`). The other order exists: the look with the post gave no answer, the gate ordered the plain strict
 * look, and the look with the post answered later (the post was mounted again and asked once more). Those two are the same
 * model asked twice with neither the stronger model nor the confirm rules: the picture verdict is left out there and the
 * analyzer's one-look estimate stands. Everything else passes unchanged; web pages have no confirm look and no badge.
 * `own` = the analyzer's own verdicts (`raw.media`).
 */
export function picturesForFold(platform: Platform, own: MediaVerdict[] | undefined, pictures: MediaVerdict[] | undefined, confirmed: ReadonlySet<number> | undefined): MediaVerdict[] | undefined {
  if (platform === "web" || !pictures?.length) return pictures;
  return pictures.filter((p) => {
    if (confirmed?.has(p.mediaIndex) || mediaTier(p) !== "estimate") return true;
    const first = own?.find((m) => m.mediaIndex === p.mediaIndex);
    return !first || mediaTier(first) !== "estimate";
  });
}

/**
 * The `fedo/checkPicture` request for one fetched picture, built right before EVERY send (also the retry: the reader's switch
 * can change in between). `secondLooks` = the media indexes the gate said yes to as a second look (`isSecondLook`): those ask
 * the confirm look. `undefined` = do not send: a second look while the reader's switch is off (its answer could never be
 * shown as a badge, and the picture already has its estimate).
 */
export function pictureRequest(p: Pick<PictureBytes, "itemId" | "mediaIndex" | "image">, secondLooks: ReadonlySet<number> | undefined, estimateBadge: boolean): PictureCheckRequest | undefined {
  const second = secondLooks?.has(p.mediaIndex) === true;
  if (second && !estimateBadge) return undefined;
  return { preview: p.image, itemId: p.itemId, mediaIndex: p.mediaIndex, ...(second ? { confirm: true as const } : {}) };
}

/**
 * The request the background hands to the picture checker, from the parts of the message it has already checked (size and
 * form of `preview` / `original`, a numeric `mediaIndex`). Only what the contract names is passed on. The confirm look
 * belongs to a picture of a post: `confirm` is kept only as `true` and only together with an item id, never for a file
 * from the tools page.
 */
export function checkerRequest(given: { preview?: string; original?: string; lang: string; itemId?: unknown; mediaIndex?: number; confirm?: unknown }): PictureCheckRequest {
  const itemId = typeof given.itemId === "string" ? given.itemId : undefined;
  return {
    ...(given.preview ? { preview: given.preview } : {}),
    ...(given.original ? { original: given.original } : {}),
    lang: given.lang,
    ...(itemId !== undefined ? { itemId } : {}),
    ...(given.mediaIndex !== undefined ? { mediaIndex: given.mediaIndex } : {}),
    ...(given.confirm === true && itemId !== undefined ? { confirm: true as const } : {}),
  };
}

/**
 * Web pages: the scraper asks as soon as a picture is in view, before any result exists. What the page itself says
 * about the picture is known from the item alone: a picture whose own caption or alt text says it is AI-made needs no
 * model. `stated` = `statedVerdicts` (ai/stated.ts), a parameter so this file needs nothing from ai/.
 * Feeds: undefined (their pictures are asked for only after the result, which carries the statement).
 */
export function tierBeforeResult(item: FeedItem, mediaIndex: number, stated: (item: FeedItem) => MediaVerdict[]): MediaTier | undefined {
  if (item.platform !== "web") return undefined;
  try {
    const verdict = stated(item).find((v) => v.mediaIndex === mediaIndex);
    return verdict ? mediaTier(verdict) : undefined;
  } catch (e) {
    // a bug in the wording rules must never stop the picture check
    console.debug("[fedo] stated verdicts failed", e);
    return undefined;
  }
}

/** A single-picture check is sent once more after this long when it came back without an answer. */
export const PICTURE_RETRY_MS = 6_000;

/**
 * The single-picture check came back "no answer" (refused by the per-minute picture budget, a timeout, an unusable
 * answer): the picture is fetched only once, so without a second try it would stay unchecked for the life of the page.
 * ONE more try per picture; every other "not checked" (Local mode, switched off, no picture model, bad file) stands.
 */
export function retryPicture(check: Pick<PictureCheck, "estimate" | "why"> | undefined, alreadyRetried: boolean): boolean {
  return !alreadyRetried && check?.estimate === "not_checked" && check.why === "no-answer";
}

/**
 * The reader's switch as the ui sees it. Since 2026-12-09 the switch is gone from the popup and `withDefaults` (ui/prefs.ts) reads
 * every stored value as false: so does this, so that a `true` stored before cannot bring back the second look if
 * `AUTOMATIC_PICTURE_LOOKS` is ever switched on again (there is no control left to turn it off). `storedPrefs` = the value under
 * UI_PREFS_KEY, ignored on purpose.
 */
export const estimateBadgeOf = (_storedPrefs: unknown): boolean => false;

/**
 * Since 2026-12-09 no picture is estimated by itself; the reader starts a check on a picture (picture-hand.ts). The gate,
 * the confirm look and the video-stills look stay built and tested but are not reached while this is false.
 */
export const AUTOMATIC_PICTURE_LOOKS: boolean = false;

/**
 * 2026-12-10, the popup's promise about news sites (ui/i18n/en.ts "popup.newsSitesSub"): "In Cloud mode their text goes to
 * the AI service, a picture only when you press “Check for AI” on it." So nothing of a video on a web page (platform "web":
 * the news sites, and "Check this page" on any other site) leaves the browser by itself: no still frame to read the text
 * shown in it (`fedo/readFrames`), no audio for speech-to-text (`fedo/transcribe`). content.ts returns before the send and
 * shows no video note for such an item, because no existing note would be true there ("Listening", "Unmute the video",
 * "needs Cloud mode", …). The feeds (X, TikTok, Reddit, Facebook, Instagram) keep listening and reading as before.
 */
export const automaticVideoUploads = (platform: Platform): boolean => platform !== "web";
