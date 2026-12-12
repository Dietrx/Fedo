/** Experimental. Feed markup varies by account and is read through semantic elements and permalink shapes. */
import type { FeedItem, Scraper } from "@contracts";
import { extractHashtags } from "../observe";
import { cleanText, createDomFeed, hasBadge, httpUrl, pageBase, socialFallbackId, socialMedia, SPONSORED } from "./dom";

const AI_INFO = /^(ai info|ki[- ]info|made with ai|mit ki erstellt)$/i;

export function createInstagramScraper(): Scraper {
  return createDomFeed("instagram", "main article", extractInstagramPost,
    ["href", "src", "aria-label", "data-caption"]);
}

function extractInstagramPost(post: HTMLElement): FeedItem | null {
  const base = pageBase();
  const caption = post.querySelector('[data-testid="post-caption"], [data-caption], h1, ul li h2 + span')
    ?? Array.from(post.querySelectorAll('span[dir="auto"]')).find((el) => {
      if (el.closest('header, ul, a, button, time, [role="button"]')) return false;
      const text = cleanText(el.textContent);
      return text && !SPONSORED.test(text) && !AI_INFO.test(text);
    });
  const text = cleanText(caption?.textContent);
  const media = socialMedia(post, base);
  if (!text && !media.length) return null;

  let url: URL | undefined;
  let postId: string | undefined;
  let handle = "";
  let fallbackHandle = "";
  for (const link of post.querySelectorAll("a[href]")) {
    const href = httpUrl(link.getAttribute("href"), base);
    if (!href || !/^(?:www\.)?instagram\.com$/.test(href.hostname)) continue;
    const match = href.pathname.match(/^\/(?:p|reels?|tv)\/([\w-]+)\/?$/);
    if (!postId && match) {
      postId = match[1];
      href.pathname = href.pathname.replace(/\/?$/, "/");
      href.search = href.hash = "";
      url = href;
    }
    const name = href.pathname.match(/^\/([\w.]+)\/?$/)?.[1];
    if (!name || /^(accounts|direct|explore|reels|stories)$/.test(name)) continue;
    if (!handle && link.closest("header, h2, [role=banner]")) handle = name;
    if (!fallbackHandle && cleanText(link.textContent).toLowerCase() === name.toLowerCase()) fallbackHandle = name;
  }
  handle ||= fallbackHandle;
  const sponsored = hasBadge(post, SPONSORED, caption);
  const aiGenerated = hasBadge(post, AI_INFO, caption);
  return {
    id: `instagram:${postId ?? socialFallbackId(handle, text, media)}`,
    platform: "instagram",
    url: url?.href,
    author: { handle },
    text,
    hashtags: extractHashtags(text),
    media,
    labels: sponsored || aiGenerated ? { ...(sponsored && { sponsored }), ...(aiGenerated && { aiGenerated }) } : undefined,
    scrapedAt: Date.now(),
  };
}
