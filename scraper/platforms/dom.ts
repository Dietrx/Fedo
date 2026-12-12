import type { FeedItem, MediaRef, Scraper } from "@contracts";
import { hash } from "../observe";
import { watchPosts } from "./watch-posts";

export function cleanText(value: string | null | undefined): string {
  return value?.replace(/\s+/g, " ").trim() ?? "";
}

export function httpUrl(value: string | null | undefined, base: string): URL | undefined {
  if (!value?.trim()) return;
  try {
    const url = new URL(value, base);
    if (url.protocol === "https:" || url.protocol === "http:") return url;
  } catch {
    // The page can leave incomplete URLs in lazy media and links.
  }
}

export function pageBase(): string {
  return document.baseURI || location.href;
}

export function imageOf(img: HTMLImageElement, base: string): MediaRef | undefined {
  const url = httpUrl(img.currentSrc, base) ?? httpUrl(img.getAttribute("src"), base) ?? httpUrl(img.getAttribute("data-src"), base);
  if (!url) return;
  return { type: "image", url: url.href, altText: cleanText(img.getAttribute("alt")) || undefined };
}

export function videoOf(video: Element, base: string): MediaRef | undefined {
  const player = video as Partial<HTMLVideoElement>;
  const source = player.currentSrc || video.getAttribute("src") || video.querySelector("source[src]")?.getAttribute("src");
  const url = source?.startsWith("blob:") ? source : httpUrl(source, base)?.href;
  const posterUrl = httpUrl(video.getAttribute("poster") || video.getAttribute("preview"), base)?.href;
  if (url) return { type: "video", url, posterUrl };
  if (posterUrl) return { type: "image", url: posterUrl };
}

export function socialMedia(post: Element, base: string): MediaRef[] {
  const media: MediaRef[] = [];
  const seen = new Set<string>();
  for (const el of post.querySelectorAll<HTMLVideoElement>("video")) {
    const ref = videoOf(el, base);
    if (ref && !seen.has(ref.url)) {
      seen.add(ref.url);
      media.push(ref);
    }
  }
  for (const el of post.querySelectorAll<HTMLImageElement>("img")) {
    if (el.closest('header, h2, h3, [role="button"], [role="article"] [role="article"]')) continue;
    const ref = imageOf(el, base);
    if (ref && !seen.has(ref.url)) {
      seen.add(ref.url);
      media.push(ref);
    }
  }
  return media;
}

export function socialFallbackId(handle: string, text: string, media: MediaRef[]): string {
  return hash([handle, text, media[0]?.posterUrl || media[0]?.url].join("\n"));
}

// Contra: wider list of badge words. UNVERIFIED on live Facebook / Instagram pages (the words come from their help pages, not from a logged-in feed).
export const SPONSORED = /^(sponsored|gesponsert|anzeige|promoted|paid partnership(?: with .+)?|bezahlte (?:werbe)?partnerschaft(?: mit .+)?)$/i;

export function hasBadge(post: HTMLElement, label: RegExp, body?: Element | null): boolean {
  for (const el of post.querySelectorAll('span, a, button, div, [aria-label]')) {
    if (body && (body.contains(el) || el.contains(body))) continue;
    if (label.test(cleanText(el.getAttribute("aria-label")))) return true;
    if ((el.localName !== "div" || !el.firstElementChild) && label.test(cleanText(el.textContent))) return true;
  }
  return false;
}

export function createDomFeed(
  platform: Scraper["platform"],
  selector: string,
  extract: (post: HTMLElement) => FeedItem | null,
  observedAttributes: string[],
): Scraper {
  return { platform, start: (sink) => watchPosts(selector, extract, observedAttributes, sink) };
}
