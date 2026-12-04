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
  // Page checks take a snapshot. The feeds also watch playing videos for audio and frames.
  if (platform === "web") return posts;
  return {
    platform,
    start(sink) {
      const stopPosts = posts.start(sink);
      const stopVideos = watchVideos(sink);
      return () => {
        stopPosts();
        stopVideos();
      };
    },
  };
}
