/** Experimental. Uses semantic markup and link paths because Facebook's CSS classes change frequently. */
import type { FeedItem, Scraper } from "@contracts";
import { extractHashtags } from "../observe";
import { cleanText, createDomFeed, hasBadge, httpUrl, pageBase, socialFallbackId, socialMedia, SPONSORED } from "./dom";

export function createFacebookScraper(): Scraper {
  return createDomFeed("facebook", '[role="feed"] [role="article"]', extractFacebookPost,
    ["role", "href", "src", "data-ad-preview", "data-ad-comet-preview"]);
}

function extractFacebookPost(post: HTMLElement): FeedItem | null {
  if (post.parentElement?.closest('[role="article"]')) return null;
  const base = pageBase();
  const body = post.querySelector('[data-ad-preview="message"], [data-ad-comet-preview="message"], [data-testid="post_message"]')
    ?? post.querySelector('[dir="auto"]:not(span)');
  const text = cleanText(body?.textContent);
  const media = socialMedia(post, base);
  if (!text && !media.length) return null;

  const profile = post.querySelector('h2 a[href], h3 a[href], header a[href], strong a[role="link"]');
  const profileUrl = httpUrl(profile?.getAttribute("href"), base);
  const handle = (profileUrl?.pathname === "/profile.php" ? profileUrl.searchParams.get("id") : profileUrl?.pathname.split("/")[1]) || "";
  const displayName = cleanText(profile?.textContent) || undefined;
  const permalink = postLink(post, base);
  return {
    id: `facebook:${permalink?.id ?? socialFallbackId(handle, text, media)}`,
    platform: "facebook",
    url: permalink?.url.href,
    author: { handle, displayName },
    text,
    hashtags: extractHashtags(text),
    media,
    labels: hasBadge(post, SPONSORED, body) ? { sponsored: true } : undefined,
    scrapedAt: Date.now(),
  };
}

function postLink(post: HTMLElement, base: string): { id: string; url: URL } | undefined {
  for (const link of post.querySelectorAll("a[href]")) {
    const url = httpUrl(link.getAttribute("href"), base);
    if (!url || !/^(?:www\.)?facebook\.com$/.test(url.hostname)) continue;
    const path = url.pathname;
    const parameter = /^\/(?:permalink|story)\.php$/.test(path) ? "story_fbid"
      : /^\/photo(?:\.php)?\/?$/.test(path) ? "fbid" : /^\/watch\/?$/.test(path) ? "v" : undefined;
    const id = path.match(/\/(?:posts|videos|reel|permalink)\/([\w-]+)\/?$/)?.[1]
      ?? (parameter ? url.searchParams.get(parameter) : undefined);
    if (!id) continue;
    for (const key of [...url.searchParams.keys()]) {
      if (key !== parameter && !(parameter === "story_fbid" && key === "id")) url.searchParams.delete(key);
    }
    url.hash = "";
    return { id, url };
  }
}
