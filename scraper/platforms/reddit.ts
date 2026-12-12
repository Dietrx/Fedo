import type { FeedItem, MediaRef, Scraper } from "@contracts";
import { extractHashtags } from "../observe";
import { cleanText, createDomFeed, httpUrl, imageOf, pageBase, videoOf } from "./dom";

export function createRedditScraper(): Scraper {
  return createDomFeed("reddit", "shreddit-post", extractRedditPost,
    ["id", "thingid", "post-title", "author", "permalink", "src"]);
}

function extractRedditPost(post: HTMLElement): FeedItem | null {
  const base = pageBase();
  const url = httpUrl(post.getAttribute("permalink"), base);
  const postId = [post.getAttribute("thingid"), post.id]
    .map((id) => id?.match(/(?:^|-)t3_([a-z0-9]+)$/i)?.[1]).find(Boolean)
    ?? url?.pathname.match(/\/comments\/([a-z0-9]+)(?:\/|$)/i)?.[1];
  if (!postId) return null;
  const title = cleanText(post.getAttribute("post-title"));
  const body = post.querySelector('[slot="text-body"]');
  const paragraphs = Array.from(body?.querySelectorAll("p") ?? [], (p) => cleanText(p.textContent)).filter(Boolean);
  const text = paragraphs.join("\n") || cleanText(body?.textContent);
  const media = redditMedia(post, base);
  if (!title && !text && !media.length) return null;
  const sponsored = ["promoted", "is-promoted"].some((attr) => post.hasAttribute(attr) && post.getAttribute(attr) !== "false")
    || post.getAttribute("post-type") === "promoted" || !!post.closest("shreddit-ad-post");
  return {
    id: `reddit:t3_${postId}`,
    platform: "reddit",
    url: url?.href,
    author: { handle: cleanText(post.getAttribute("author")).replace(/^u\//, "") },
    title: title || undefined,
    outlet: cleanText(post.getAttribute("subreddit-prefixed-name")) || url?.pathname.match(/^\/(r\/[^/]+)/)?.[1],
    text,
    hashtags: extractHashtags(`${title} ${text}`),
    media,
    labels: sponsored ? { sponsored: true } : undefined,
    scrapedAt: Date.now(),
  };
}

function redditMedia(post: HTMLElement, base: string): MediaRef[] {
  const media: MediaRef[] = [];
  const player = post.querySelector("shreddit-player") ?? post.querySelector("video");
  if (player) {
    const video = videoOf(player.querySelector("video") ?? player, base) ?? videoOf(player, base);
    if (video) media.push(video);
  }
  const seen = new Set(media.flatMap((ref) => [ref.url, ref.posterUrl]));
  for (const img of post.querySelectorAll<HTMLImageElement>("img")) {
    const image = imageOf(img, base);
    if (!image || !/^https?:\/\/(?:i|preview)\.redd\.it\//.test(image.url) || seen.has(image.url)) continue;
    seen.add(image.url);
    media.push(image);
  }
  return media;
}
