import type { FeedItem, ScraperSink, VideoFrames } from "@contracts";
import { debug } from "../observe";

type VideoAttachment = Pick<VideoFrames, "itemId" | "mediaIndex">;

interface Post {
  item: FeedItem;
  ownsSingleVideo?: (video: HTMLVideoElement) => boolean;
}

const posts = new WeakMap<HTMLElement, Post>();
/**
 * Per anchor: is this video inside the anchor the post's OWN? Kept for sound and frames alike, so also when no frames
 * are wanted. Without an entry every video inside the anchor is the item's (web pages, the other feeds).
 */
const owned = new WeakMap<HTMLElement, (video: HTMLVideoElement) => boolean>();

/**
 * Contra: containers of advertising on web pages. A video inside one belongs to no item: neither its sound nor its
 * stills leave the page (web pages autoplay ad videos, also on "Check this page" pages). Feeds are not filtered.
 * UNVERIFIED for The Sun after cookie acceptance: the list is a defensive guess at the usual class names.
 */
export const AD_BOX = '[class*="advert"], [id*="outstream"], [class*="outstream"], .dfp-ad, [id^="google_ads"], [class*="ad-slot"]';

/** The element that ties a video to an item: the item's anchor, or a second "root" of the same item (see adoptVideoRoot). */
const HOLDER = "[data-fedo-id], [data-fedo-root]";

export function emitPost(
  sink: ScraperSink,
  item: FeedItem,
  anchor: HTMLElement,
  ownsSingleVideo?: (video: HTMLVideoElement) => boolean,
  /** false = the video sits in the anchor but is not the post's own (X: a clip inside a quoted post): it gets no owner */
  owns?: (video: HTMLVideoElement) => boolean,
) {
  anchor.dataset.fedoId = item.id;
  if (owns) owned.set(anchor, owns);
  else owned.delete(anchor);
  // Match frames against the media already sent to the sink, in case the DOM or bridge changes after emission.
  if (sink.onFrames || sink.onTextFrames) posts.set(anchor, { item, ownsSingleVideo });
  else posts.delete(anchor);
  sink.onItem(item, anchor);
}

/**
 * Contra: makes `root` a second home of the item that `anchor` carries. On a news article the anchor is the headline
 * block, but the videos sit in the article body: the body becomes a root of the same item, so a video in it is heard
 * and sampled for that item. No-op when the anchor has no id yet (call it after emitPost).
 */
export function adoptVideoRoot(root: HTMLElement, anchor: HTMLElement): void {
  const id = anchor.dataset.fedoId;
  if (!id) return;
  root.setAttribute("data-fedo-root", id);
  const post = posts.get(anchor);
  if (post) posts.set(root, post);
  const owns = owned.get(anchor);
  if (owns) owned.set(root, owns);
}

/**
 * Is this video in an ad box INSIDE its holder? An ad-like class on the holder itself or on something around it (a
 * page wrapper called "advertorial-page") says nothing about the video and must not take every video of the item away.
 */
export function inAdBox(video: Element, holder: Element): boolean {
  const box = video.closest(AD_BOX);
  return !!box && box !== holder && holder.contains(box);
}

const adLogged = new WeakSet<HTMLVideoElement>();

function ownerOf(video: HTMLVideoElement): { holder: HTMLElement; id: string } | undefined {
  const holder = video.closest<HTMLElement>(HOLDER);
  const id = holder?.dataset.fedoId ?? holder?.dataset.fedoRoot;
  if (!holder || !id) return;
  if (owned.get(holder)?.(video) === false) return;
  if (id.startsWith("web:") && inAdBox(video, holder)) {
    if (!adLogged.has(video)) {
      adLogged.add(video);
      debug("VIDEO in ad box, ignored");
    }
    return;
  }
  return { holder, id };
}

/** Which item owns this video, for sound and for frames alike. A video in an ad box of a web page has no owner. */
export function videoItemIdOf(video: HTMLVideoElement): string | undefined {
  return ownerOf(video)?.id;
}

export function videoAttachmentOf(video: HTMLVideoElement): VideoAttachment | undefined {
  const owner = ownerOf(video);
  if (!owner?.holder.isConnected) return;
  const { holder } = owner;
  const post = posts.get(holder);
  if (!post || post.item.id !== owner.id) return;

  const { id: itemId, media } = post.item;
  const source = video.currentSrc || video.src;
  const poster = video.poster;
  let sourceIndex: number | undefined;
  let posterIndex: number | undefined;
  let soleIndex: number | undefined;
  for (const [index, ref] of media.entries()) {
    if (ref.type === "image") continue;
    soleIndex = soleIndex === undefined ? index : -1;
    if (source && source === ref.url) sourceIndex = sourceIndex === undefined ? index : -1;
    if (poster && poster === ref.posterUrl) posterIndex = posterIndex === undefined ? index : -1;
  }
  // An exact source is stronger than a poster, which can be shared by multiple attachments.
  const mediaIndex = sourceIndex ?? posterIndex;
  if (mediaIndex !== undefined) return mediaIndex >= 0 ? { itemId, mediaIndex } : undefined;

  // Last resort: the item reports exactly ONE video (or gif) and the page shows exactly one player for it. The playing
  // address then need not equal the reported one (a MediaSource blob on TikTok and X, another rendition of the file),
  // and photos next to the video do not matter.
  if (soleIndex === undefined || soleIndex < 0) return;
  const owns = post.ownsSingleVideo
    ? post.ownsSingleVideo(video)
    // Items without a rule of their own (web pages): the only player in the holder. An ad player was dropped above
    // and does not count as a second one.
    : Array.from(holder.querySelectorAll("video")).filter((v) => !(itemId.startsWith("web:") && inAdBox(v, holder))).length === 1;
  if (owns) return { itemId, mediaIndex: soleIndex };
}
