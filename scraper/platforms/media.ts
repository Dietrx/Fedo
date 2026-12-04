import type { FeedItem, ScraperSink, VideoFrames } from "@contracts";

type VideoAttachment = Pick<VideoFrames, "itemId" | "mediaIndex">;

const posts = new WeakMap<HTMLElement, {
  item: FeedItem;
  ownsSingleVideo?: (video: HTMLVideoElement) => boolean;
}>();

export function emitPost(
  sink: ScraperSink,
  item: FeedItem,
  anchor: HTMLElement,
  ownsSingleVideo?: (video: HTMLVideoElement) => boolean,
) {
  anchor.dataset.fedoId = item.id;
  // Match frames against the media already sent to the sink, in case the DOM or bridge changes after emission.
  if (sink.onFrames) posts.set(anchor, { item, ownsSingleVideo });
  else posts.delete(anchor);
  sink.onItem(item, anchor);
}

export function videoAttachmentOf(video: HTMLVideoElement): VideoAttachment | undefined {
  const anchor = video.closest<HTMLElement>("[data-fedo-id]");
  if (!anchor?.isConnected) return;
  const post = posts.get(anchor);
  if (!post || post.item.id !== anchor.dataset.fedoId) return;

  const { id: itemId, media } = post.item;
  const source = video.currentSrc || video.src;
  const poster = video.poster;
  let sourceIndex: number | undefined;
  let posterIndex: number | undefined;
  for (const [index, ref] of media.entries()) {
    if (ref.type === "image") continue;
    if (source && source === ref.url) sourceIndex = sourceIndex === undefined ? index : -1;
    if (poster && poster === ref.posterUrl) posterIndex = posterIndex === undefined ? index : -1;
  }
  // An exact source is stronger than a poster, which can be shared by multiple attachments.
  const mediaIndex = sourceIndex ?? posterIndex;
  if (mediaIndex !== undefined) return mediaIndex >= 0 ? { itemId, mediaIndex } : undefined;

  // TikTok can pair its sole player with a bridge record even when playback uses a MediaSource blob URL.
  if (source?.startsWith("blob:") && media.length === 1 && media[0]?.type === "video" && post.ownsSingleVideo?.(video)) {
    return { itemId, mediaIndex: 0 };
  }
}
