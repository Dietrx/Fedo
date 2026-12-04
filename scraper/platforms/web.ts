import type { MediaRef, Scraper } from "@contracts";
import { extractHashtags, hash } from "../observe";
import { cleanText, httpUrl, imageOf, pageBase } from "./dom";

const TEXT_LIMIT = 3_000;
const IMAGE_LIMIT = 4;
const NON_ARTICLE = "nav, aside, footer, script, style, noscript, template, form, [hidden], [aria-hidden=true], [role=navigation]";
const TEXT_BLOCK = "p, blockquote, pre, li, div, section";
const TRAVERSAL_LIMIT = 6_000;

export function createWebScraper(): Scraper {
  return {
    platform: "web",
    start(sink) {
      const body = document.body ?? document.documentElement;
      const base = pageBase();
      const page = new URL(location.href);
      const canonical = httpUrl(document.head?.querySelector('link[rel~="canonical"]')?.getAttribute("href"), base) ?? page;
      canonical.hash = "";
      const url = canonical.href;

      const { article, main, heading } = findContent(body, performance.now() + 8);
      const content = article ?? main ?? densestBlock(body, performance.now() + 8);
      const media: MediaRef[] = [];
      const cover = httpUrl(meta('property="og:image"'), base);
      if (cover) media.push({ type: "image", url: cover.href });
      const lead = meta('property="og:description"') || meta('name="description"');
      const extracted = readContent(content, base, media, lead, performance.now() + 10);
      const author = meta('name="author"') || meta('property="article:author"');
      sink.onItem({
        id: `web:${hash(url)}`,
        platform: "web",
        kind: "article",
        url,
        title: meta('property="og:title"') || extracted.heading || heading || undefined,
        outlet: meta('property="og:site_name"') || location.hostname,
        author: { handle: "", displayName: author || undefined },
        text: extracted.text,
        hashtags: extractHashtags(extracted.text),
        media,
        scrapedAt: Date.now(),
      }, article ?? body);
      return () => {};
    },
  };
}

function meta(attribute: string): string {
  return cleanText(document.head?.querySelector(`meta[${attribute}]`)?.getAttribute("content")?.slice(0, TEXT_LIMIT));
}

/** Bound both the work and the time even on pages with huge comment trees or a single giant text node. */
function* walk(root: Element, deadline: number): Generator<Node> {
  const siblings: Node[] = [];
  let node: Node | undefined = root.firstChild ?? undefined;
  for (let visited = 0; node && visited < TRAVERSAL_LIMIT && performance.now() < deadline; visited++) {
    const next: Node | undefined = node.nextSibling ?? undefined;
    if (node.nodeType === 1 && (node as Element).matches(NON_ARTICLE)) {
      node = next ?? siblings.pop();
      continue;
    }
    yield node;
    if (node.firstChild) {
      if (next) siblings.push(next);
      node = node.firstChild;
    } else {
      node = next ?? siblings.pop();
    }
  }
}

function boundedText(root: Element, deadline: number): string {
  let text = "";
  for (const node of walk(root, deadline)) {
    if (node.nodeType !== 3) continue;
    text += (node as Text).data.slice(0, TEXT_LIMIT - text.length);
    if (text.length >= TEXT_LIMIT) break;
  }
  return cleanText(text);
}

function findContent(body: HTMLElement, deadline: number) {
  let article: HTMLElement | undefined;
  let main: HTMLElement | undefined;
  let heading = "";
  for (const node of walk(body, deadline)) {
    if (node.nodeType !== 1) continue;
    const el = node as HTMLElement;
    if (el.localName === "article") {
      if (main?.contains(el)) {
        article = el;
        break;
      }
      article ??= el;
    }
    if (el.localName === "main" || el.getAttribute("role") === "main") main ??= el;
    if (!heading && el.localName === "h1") heading = boundedText(el, deadline);
  }
  return { article, main, heading };
}

function densestBlock(body: HTMLElement, deadline: number): HTMLElement {
  const scores = new Map<HTMLElement, number>();
  let best = body;
  let max = 0;
  // Group adjacent paragraphs so a coherent article beats a stray long paragraph or heading.
  for (const node of walk(body, deadline)) {
    if (node.nodeType !== 3) continue;
    const parent = node.parentElement;
    if (!parent || !parent.matches(TEXT_BLOCK)) continue;
    const block = parent.localName === "p" ? parent.parentElement : parent;
    if (!block) continue;
    const length = (node as Text).data.slice(0, TEXT_LIMIT).trim().length;
    if (length === 0) continue;
    const score = (scores.get(block) ?? 0) + length;
    scores.set(block, score);
    if (score > max) {
      best = block;
      max = score;
    }
  }
  return best;
}

function readContent(root: HTMLElement, base: string, media: MediaRef[], lead: string, deadline: number) {
  let heading = "";
  let text = lead;
  let foundParagraph = false;
  for (const node of walk(root, deadline)) {
    if (node.nodeType !== 1) continue;
    const el = node as HTMLElement;
    if (el.localName === "p" && text.length < TEXT_LIMIT) {
      const paragraph = boundedText(el, deadline);
      if (paragraph) {
        foundParagraph = true;
        if (paragraph !== lead) text += (text ? "\n" : "") + paragraph.slice(0, TEXT_LIMIT - text.length - Number(!!text));
      }
    }
    if (!heading && el.localName === "h1") heading = boundedText(el, deadline);
    if (media.length < IMAGE_LIMIT && el.localName === "img") {
      const image = imageOf(el as HTMLImageElement, base);
      if (image && !media.some((ref) => ref.url === image.url)) media.push(image);
    }
    if (text.length >= TEXT_LIMIT && heading && media.length === IMAGE_LIMIT) break;
  }
  if (!foundParagraph && text.length < TEXT_LIMIT) {
    const body = boundedText(root, deadline);
    if (body && body !== lead) text += (text ? "\n" : "") + body;
  }
  return { text: text.slice(0, TEXT_LIMIT).trim(), heading };
}
