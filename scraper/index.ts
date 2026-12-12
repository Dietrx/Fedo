/**
 * PATH 1 — SCRAPER. Public entry point. Only this file is imported by the glue code.
 * Contract: produce `FeedItem`s (see contracts/types.ts) and hand them to the sink.
 */
import type { Platform, Scraper } from "@contracts";
import { createXScraper } from "./platforms/x";
import { createTikTokScraper } from "./platforms/tiktok";
import { createRedditScraper } from "./platforms/reddit";
import { createFacebookScraper } from "./platforms/facebook";
import { createInstagramScraper } from "./platforms/instagram";
import { createWebScraper } from "./platforms/web";
import { watchVideos } from "./video";
import { createPictureWatcher } from "./pictures";
import newsHosts from "./platforms/news-hosts.json";

/** Hosts where the web scraper starts by itself (the build registers the content script for the same list). */
export const NEWS_HOSTS: readonly string[] = newsHosts;

/** Exact host match: "thesun.co.uk" without "www." is not in the list. */
export function isNewsHost(hostname: string): boolean {
  return NEWS_HOSTS.includes(hostname);
}

export function detectPlatform(hostname: string): Platform | null {
  if (/(^|\.)(x|twitter)\.com$/.test(hostname)) return "x";
  if (/(^|\.)tiktok\.com$/.test(hostname)) return "tiktok";
  if (/^(www\.)?reddit\.com$/.test(hostname)) return "reddit";
  if (/^(www\.)?facebook\.com$/.test(hostname)) return "facebook";
  if (hostname === "www.instagram.com") return "instagram";
  return null;
}

const factories: Record<Platform, () => Scraper> = {
  x: createXScraper,
  tiktok: createTikTokScraper,
  reddit: createRedditScraper,
  facebook: createFacebookScraper,
  instagram: createInstagramScraper,
  web: createWebScraper,
};

export function createScraper(platform: Platform): Scraper {
  const posts = factories[platform]();
  return {
    platform,
    start(sink) {
      // Every platform: the bytes of a post's pictures are read in the page, when the glue takes them.
      const pictures = sink.onPicture ? createPictureWatcher(sink) : undefined;
      const stopPosts = posts.start(pictures
        ? {
          ...sink,
          onItem(item, anchor) {
            sink.onItem(item, anchor);
            pictures.watch(item, anchor);
          },
          onItemRemoved(id) {
            pictures.forget(id);
            sink.onItemRemoved?.(id);
          },
        }
        : sink);
      // Feeds and web pages alike: playing videos are watched for audio and frames.
      const stopVideos = watchVideos(sink);
      return () => {
        stopPosts();
        stopVideos();
        pictures?.stop();
      };
    },
  };
}
