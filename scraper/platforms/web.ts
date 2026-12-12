/**
 * Web pages. One of three modes per page load:
 *   article   a visible headline and a body of paragraphs: ONE clean item (headline, standfirst, body), on every site
 *   listing   a front or section page of a site with an adapter (news-sites.ts): one item per teaser card, as it scrolls into view
 *   snapshot  everything else: one item for the page (the behaviour before Contra)
 */
import { DOM_MARKS, type FeedItem, type MediaRef, type PlatformLabels, type Scraper, type ScraperSink } from "@contracts";
import { debug, extractHashtags, hash, observeFeed } from "../observe";
import { pictureSize, qualifies, samePicture } from "../pictures";
import { cleanText, httpUrl, imageOf, pageBase, videoOf } from "./dom";
import { adoptVideoRoot, emitPost, inAdBox } from "./media";
import { newsSiteFor, type NewsSite } from "./news-sites";

const TEXT_LIMIT = 3_000;
const IMAGE_LIMIT = 4;
const NON_ARTICLE = "nav, aside, footer, script, style, noscript, template, form, [hidden], [aria-hidden=true], [role=navigation]";
const CONTENT_ROOT = 'article, main, [role="main"]';
const TEXT_BLOCK = "p, blockquote, pre, li, div, section";
const TRAVERSAL_LIMIT = 6_000;

const ARTICLE_TEXT_LIMIT = 4_000;
const ARTICLE_MEDIA_LIMIT = 8;
const ARTICLE_VIDEO_LIMIT = 2;
const MIN_PARAGRAPHS = 3;
const MIN_PARAGRAPH_CHARS = 20;
const PARAGRAPH_SCAN_LIMIT = 3_000;
const MIN_CARDS = 5;
/** Fewest words a page of a news host needs before it is analysed as a whole without being asked. */
const MIN_AUTO_SNAPSHOT_WORDS = 12;
const CARD_LIMIT = 60;
const CARD_DWELL_MS = 300;
const CARD_PICTURE_MIN_WIDTH = 280;
/** A news host can build its page late (the page after cookie acceptance is UNVERIFIED): one more look before the snapshot. */
const SECOND_LOOK_MS = 1_500;

const OPINION_LABEL = /^(comment|opinion|column|editorial|kommentar|meinung|kolumne|glosse)$/i;
const AD_LABEL = /^(sponsored|advertorial|ad feature|advertisement feature|promoted|paid (content|post|partnership)|partner content|hot deals|anzeige|werbung|gesponsert)$/i;
const AD_NOTICE = /affiliate (revenue|commission|links?)|we (may|will) earn|may result in a payment|commercial content notice/i;
const PAYWALL = '[class*="paywall"], [class*="premium-wall"], [class*="subscribe-wall"], [data-paywall]';
const BYLINE = '[rel=author], .byline a, [class*="byline"] a';
const EMBEDDED_PLAYER = /youtube|youtu\.be|vimeo|brightcove|dailymotion|jwplayer|players?\./i;

type Mark = (el: Element, name: string, value: string) => void;

/**
 * Ids of web items: an article or a whole page is `web:a…`, a teaser card is `web:c…`. The letter keeps the two apart:
 * the hash is base 36 and can begin with "c" itself (about one address in 70), and such an article looked like a card.
 */
const articleId = (url: string) => `web:a${hash(url)}`;
const cardId = (url: string) => `web:c${hash(url)}`;

interface Page {
  base: string;
  url: string;
  outlet: string;
  handle: string;
}

export function createWebScraper(): Scraper {
  return {
    platform: "web",
    start(sink) {
      const site = newsSiteFor(location.hostname);
      const marked: [Element, string, string][] = [];
      const mark: Mark = (el, name, value) => {
        el.setAttribute(name, value);
        marked.push([el, name, value]);
      };
      let stopMode: (() => void) | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const pick = (last: boolean): boolean => {
        let article = findArticle();
        const cards = site?.card ? document.querySelectorAll(site.card).length : 0;
        // A short article of the news host with a rail of teasers is not a front page: the page says it is an article
        // (og:type, or the site's own article headline), so its teasers are never read in its place. Its body may then
        // be shorter than three paragraphs; without any paragraph the page falls to the snapshot.
        const articlePage = !article && !!site?.card && cards >= MIN_CARDS
          && (meta('property="og:type"') === "article" || !!(site.articleHeadline && document.querySelector(site.articleHeadline)));
        if (articlePage) article = findArticle(1);
        if (article) {
          stopMode = emitArticle(sink, article, site, mark);
          return true;
        }
        if (site?.card && cards >= MIN_CARDS && !articlePage) {
          debug("WEB mode", "listing", { cards });
          stopMode = watchCards(sink, site, site.card, mark);
          return true;
        }
        if (!last) return false;
        debug("WEB mode", "snapshot", {});
        // On a news host Contra runs by itself. A page with next to no text there (measured 2026-12-09: the host's own
        // "Verification failed. Please try again." page) is nothing to analyse, and a result on it would be a false claim.
        // A page that says it is an article is read even when it is only a headline.
        emitSnapshot(sink, site && !articlePage ? MIN_AUTO_SNAPSHOT_WORDS : 0);
        return true;
      };

      if (!pick(!site)) {
        debug("WEB nothing found yet, one more look");
        timer = setTimeout(() => {
          timer = undefined;
          pick(true);
        }, SECOND_LOOK_MS);
      }
      return () => {
        if (timer) clearTimeout(timer);
        stopMode?.();
        for (const [el, name, value] of marked.splice(0)) {
          if (el.getAttribute(name) === value) el.removeAttribute(name);
        }
      };
    },
  };
}

function pageOf(): Page {
  const base = pageBase();
  const canonical = httpUrl(document.head?.querySelector('link[rel~="canonical"]')?.getAttribute("href"), base) ?? new URL(location.href);
  canonical.hash = "";
  return {
    base,
    url: canonical.href,
    outlet: meta('property="og:site_name"') || location.hostname,
    handle: location.hostname.replace(/^www\./, ""),
  };
}

function meta(attribute: string): string {
  return cleanText(document.head?.querySelector(`meta[${attribute}]`)?.getAttribute("content")?.slice(0, TEXT_LIMIT));
}

function textOf(el: Element | null | undefined, limit: number): string {
  return cleanText(el?.textContent?.slice(0, limit * 2)).slice(0, limit);
}

/** A caption and its credit are separate elements without a space between them. */
function captionOf(caption: Element | null | undefined): string {
  if (!caption) return "";
  const parts = Array.from(caption.children, (el) => textOf(el, 300)).filter(Boolean);
  return (parts.length ? parts.join(" ") : textOf(caption, 300)).slice(0, 300);
}

/** Abbreviations that are written in capitals in running text too: in a kicker they keep them. */
const KEPT_CAPITALS = new Set(["UK", "US", "USA", "EU", "NHS", "BBC", "ITV", "FA", "PM", "MP", "VAT", "AI", "TV", "UN", "NATO", "FBI", "CIA"]);

/**
 * A kicker set in capitals is the site's typography, not shouting by the writer. Measured on www.thesun.co.uk: every teaser
 * kicker is written in capitals in the page itself ("ROMAN AND WIFE"), so every card scored as shouted, sensational wording
 * and the mark for it landed on the same word in the headline. Words keep their meaning; only the capitals go.
 * The text is analysed and quoted back to the reader, so what capitals mean something stay: a listed abbreviation ("UK
 * AND US" → "UK and US", not the pronoun "us") and every word with a digit ("£1M", "PS5"). The first word gets its
 * capital back when it begins with a letter. Known limit: other names lose theirs ("KING CHARLES" → "King charles").
 */
export function calmCaps(text: string): string {
  if (!text || text !== text.toUpperCase() || text === text.toLowerCase()) return text;
  let first = true;
  return text.replace(/[\p{L}\p{N}]+/gu, (word) => {
    const opens = first;
    first = false;
    if (KEPT_CAPITALS.has(word) || /\p{N}/u.test(word)) return word;
    const lower = word.toLowerCase();
    return opens ? lower.replace(/^\p{L}/u, (letter) => letter.toUpperCase()) : lower;
  });
}

/** "KICKER. Headline", without a second full stop after a kicker that ends a sentence itself. */
function withKicker(kicker: string, headline: string): string {
  if (!kicker) return headline;
  return `${kicker}${/[.!?:…]$/.test(kicker) ? "" : "."} ${headline}`;
}

// ── Mode "article" ──────────────────────────────────────────────────────────────────────

interface Article {
  h1: HTMLElement;
  root: HTMLElement;
  body: HTMLElement;
  paragraphs: { el: HTMLElement; text: string }[];
}

/** Navigation, forms and hidden parts INSIDE the content root do not belong to the article (a form around the whole page does not count). */
function isAside(el: Element, root: Element): boolean {
  const skipped = el.closest(NON_ARTICLE);
  return !!skipped && skipped !== root && root.contains(skipped);
}

function isShown(el: Element): boolean {
  // Without layout (unit tests) every element counts as shown.
  return typeof el.getClientRects !== "function" || el.getClientRects().length > 0;
}

/** `min` = the fewest body paragraphs that make an article (fewer only where the page itself says it is one, see pick). */
function findArticle(min = MIN_PARAGRAPHS): Article | undefined {
  const fallback = document.body;
  if (!fallback) return;
  let h1: HTMLElement | undefined;
  for (const candidate of document.querySelectorAll<HTMLElement>("h1")) {
    // Like isAside: a form (ASP.NET wraps the whole page in one) or an aria-hidden layer (a page behind a consent
    // dialog) AROUND the content root does not count, only one between the content root and the headline.
    const skipped = candidate.closest(NON_ARTICLE);
    const content = candidate.closest(CONTENT_ROOT);
    const around = !!skipped && !!content && skipped !== content && skipped.contains(content);
    if ((skipped && !around) || !cleanText(candidate.textContent) || !isShown(candidate)) continue;
    h1 = candidate;
    break;
  }
  if (!h1) return;
  const root = h1.closest<HTMLElement>(CONTENT_ROOT) ?? fallback;

  // Body container = the element with the most real paragraphs as DIRECT children: related-story boxes, rails and
  // newsletter blocks keep their paragraphs one level deeper and drop out without any site-specific code.
  const groups = new Map<HTMLElement, { el: HTMLElement; text: string }[] | null>();
  let body: HTMLElement | undefined;
  let most = 0;
  let scanned = 0;
  for (const p of root.querySelectorAll<HTMLElement>("p")) {
    if (++scanned > PARAGRAPH_SCAN_LIMIT) break;
    const parent = p.parentElement;
    if (!parent) continue;
    let group = groups.get(parent);
    if (group === undefined) {
      group = isAside(parent, root) ? null : [];
      groups.set(parent, group);
    }
    if (!group || p.matches(NON_ARTICLE)) continue;
    const text = textOf(p, ARTICLE_TEXT_LIMIT);
    if (text.length < MIN_PARAGRAPH_CHARS) continue;
    group.push({ el: p, text });
    if (group.length > most) {
      most = group.length;
      body = parent;
    }
  }
  if (!body || most < min) return;
  return { h1, root, body, paragraphs: groups.get(body) ?? [] };
}

function emitArticle(sink: ScraperSink, article: Article, site: NewsSite | undefined, mark: Mark): () => void {
  const { h1, root, body, paragraphs } = article;
  const page = pageOf();
  const id = articleId(page.url);
  const title = textOf(h1, 300);

  const labelEl = site?.articleLabel ? root.querySelector(site.articleLabel) : null;
  const label = textOf(labelEl, 80);
  const before = h1.previousElementSibling;
  const beforeText = before && before !== labelEl && !before.matches(`${NON_ARTICLE}, ul, ol`) ? textOf(before, 60) : "";
  const kicker = calmCaps(beforeText.length < 60 ? beforeText : "");
  const standfirstEl = site?.standfirst ? root.querySelector(site.standfirst) : null;
  const standfirstText = textOf(standfirstEl, 500);
  const disclaimer = textOf(site?.disclaimer ? root.querySelector(site.disclaimer) : null, 500);
  // A notice about affiliate or commercial content is a disclaimer, not a standfirst.
  const notice = [disclaimer, standfirstText].find((text) => AD_NOTICE.test(text)) ?? "";
  const standfirst = AD_NOTICE.test(standfirstText) ? "" : standfirstText;

  // Where each text element's words begin in `text` (DOM_MARKS.at): the ui keeps a rated place to the element it came from.
  const at = new Map<Element, number>();
  const labelPrefix = OPINION_LABEL.test(label) ? `${label}. ` : "";
  let text = labelPrefix + withKicker(kicker, title);
  if (kicker && before) at.set(before, labelPrefix.length);
  at.set(h1, text.length - title.length);
  if (standfirst) {
    if (standfirstEl) at.set(standfirstEl, text.length + 1);
    text += `\n${standfirst}`;
  }
  let complete = true;
  let fitted = 0;
  for (const paragraph of paragraphs) {
    if (text.length + 1 + paragraph.text.length > ARTICLE_TEXT_LIMIT) {
      complete = false;
      // One paragraph longer than the whole budget: keep its start, cut at a word.
      if (!fitted) {
        at.set(paragraph.el, text.length + 1);
        text += `\n${paragraph.text.slice(0, ARTICLE_TEXT_LIMIT - text.length - 1).replace(/\s+\S*$/, "")}`;
      }
      break;
    }
    at.set(paragraph.el, text.length + 1);
    text += `\n${paragraph.text}`;
    fitted++;
  }

  // The headline block, not the whole <article>: the overlay puts its line there.
  const header = h1.closest<HTMLElement>("header");
  const parent = h1.parentElement ?? root;
  const apart = [header, parent].find((el) => el && !el.contains(body));
  // The headline and the paragraphs share one parent: the overlay sees the paragraphs' marks inside the anchor and uses its fixed card.
  const anchor = apart ?? parent;
  if (!apart) debug("WEB article anchor holds the body");
  const head = anchor.contains(body) ? undefined : anchor;

  mark(h1, DOM_MARKS.part, id);
  if (kicker && before) mark(before, DOM_MARKS.part, id);
  if (standfirst && standfirstEl) mark(standfirstEl, DOM_MARKS.part, id);
  for (const paragraph of paragraphs) mark(paragraph.el, DOM_MARKS.part, id);
  const figures = Array.from(body.children).filter((el) => el.localName === "figure");
  for (const figure of figures) mark(figure, DOM_MARKS.part, id);
  // A paragraph that did not fit into the text and a figure carry no offset: none of the rated words is theirs.
  for (const [el, offset] of at) if (el.getAttribute(DOM_MARKS.part) === id) mark(el, DOM_MARKS.at, String(offset));

  // Media in DOM order: the lead picture, the pictures of the body figures, then up to two videos.
  const media: MediaRef[] = [];
  const taken = new Set<string>();
  const addPicture = (img: HTMLImageElement | null | undefined, caption?: Element | null): boolean => {
    if (!img || media.length >= ARTICLE_MEDIA_LIMIT || !qualifies(img, anchor)) return false;
    const ref = imageOf(img, page.base);
    if (!ref || taken.has(samePicture(ref.url))) return false;
    taken.add(samePicture(ref.url));
    ref.altText ||= captionOf(caption) || undefined;
    mark(img, DOM_MARKS.media, `${id}#${media.length}`);
    media.push(ref);
    return true;
  };
  const firstBlock = body.firstElementChild;
  const leadBoxes = [head, firstBlock && !/^(p|figure)$/.test(firstBlock.localName) && !isAside(firstBlock, root) ? firstBlock : undefined];
  lead: for (const box of leadBoxes) {
    for (const img of box?.querySelectorAll<HTMLImageElement>("img") ?? []) {
      if (addPicture(img, img.closest("figure")?.querySelector("figcaption"))) break lead;
    }
  }
  for (const figure of figures) addPicture(figure.querySelector<HTMLImageElement>("img"), figure.querySelector("figcaption"));
  if (!media.length) {
    const cover = httpUrl(meta('property="og:image"'), page.base);
    if (cover) media.push({ type: "image", url: cover.href });
  }

  const players = [...(head?.querySelectorAll<HTMLVideoElement>("video") ?? []), ...body.querySelectorAll<HTMLVideoElement>("video")]
    .filter((video) => !inAdBox(video, head?.contains(video) ? head : body) && !isAside(video, root));
  let videos = 0;
  for (const video of players) {
    if (videos >= ARTICLE_VIDEO_LIMIT || media.length >= ARTICLE_MEDIA_LIMIT) break;
    const ref = videoOf(video, page.base);
    if (!ref) continue;
    mark(video, DOM_MARKS.media, `${id}#${media.length}`);
    media.push(ref);
    videos++;
  }

  const labels: PlatformLabels = {};
  if (AD_LABEL.test(label)) {
    labels.sponsored = true;
    labels.sponsoredLabel = label;
  } else if (notice) {
    labels.sponsored = true;
    labels.sponsoredLabel = notice.slice(0, 80);
  }
  // Paid links are only counted where the advertising label can be read too: without a label lookup, "paid links and
  // no label" would turn a visibly labelled advertorial into hidden advertising.
  if (site?.articleLabel) {
    const paidLinks = body.querySelectorAll('a[rel~="sponsored"]').length;
    if (paidLinks > 0) labels.paidLinks = paidLinks;
  }

  const item: FeedItem = {
    id,
    platform: "web",
    kind: "article",
    url: page.url,
    title,
    outlet: page.outlet,
    author: {
      handle: page.handle,
      displayName: textOf(root.querySelector(BYLINE), 80) || meta('name="author"') || meta('property="article:author"') || undefined,
    },
    text,
    hashtags: extractHashtags(text),
    media,
    scrapedAt: Date.now(),
  };
  if (complete && !root.querySelector(PAYWALL)) item.textComplete = true;
  if (Object.keys(labels).length) item.labels = labels;

  debug("WEB mode", "article", { paragraphs: paragraphs.length, fitted, figures: figures.length, media: media.length });
  emitPost(sink, item, anchor);
  // Videos sit in the body, the anchor is the headline block: the body becomes a second home of the item.
  adoptVideoRoot(body, anchor);
  if (!players.length) {
    const embedded = [...(head?.querySelectorAll("iframe[src]") ?? []), ...body.querySelectorAll("iframe[src]")]
      .some((frame) => !isAside(frame, root) && EMBEDDED_PLAYER.test(frame.getAttribute("src") ?? ""));
    if (embedded) {
      debug("WEB article player is an iframe of another site");
      sink.onAudioUnavailable?.(item.id, "embedded");
    }
  }
  return () => {
    if (body.getAttribute(DOM_MARKS.root) === id) body.removeAttribute(DOM_MARKS.root);
  };
}

// ── Mode "listing" ──────────────────────────────────────────────────────────────────────

/** `taken` = addresses of the cards already emitted: a second card for the same story is no item and gets no mark. */
function cardItem(card: HTMLElement, site: NewsSite, page: Page, mark: Mark, taken: ReadonlySet<string>): FeedItem | undefined {
  const headlineEl = site.headline ? card.querySelector(site.headline) : null;
  const headline = textOf(headlineEl, 300);
  const link = headlineEl?.closest("a[href]") ?? headlineEl?.querySelector("a[href]") ?? card.querySelector("a[href]");
  const href = httpUrl(link?.getAttribute("href"), page.base);
  if (!headlineEl || !headline || !href) return;
  href.hash = "";
  if (taken.has(href.href)) return;
  const id = cardId(href.href);

  const kicker = calmCaps(textOf(site.kicker ? card.querySelector(site.kicker) : null, 80));
  const leadEl = site.lead ? card.querySelector(site.lead) : null;
  const lead = textOf(leadEl, 500);
  const label = textOf(site.cardLabel ? card.querySelector(site.cardLabel) : null, 80);

  // The text roots of the card: the ui paints its marks only inside elements that carry the item's id as their part.
  // Attributes only. Not the kicker and not the label: `item.text` joins kicker, headline and lead, so a quote that
  // runs across two of them is simply not found by the ui (exact or nothing).
  mark(headlineEl, DOM_MARKS.part, id);
  if (leadEl && lead) mark(leadEl, DOM_MARKS.part, id);
  // Where their words begin in `item.text` (DOM_MARKS.at). A rated word of the kicker (offset before the headline's) then
  // has no element to be marked in, instead of landing on the same word in the headline.
  const headText = withKicker(kicker, headline);
  mark(headlineEl, DOM_MARKS.at, String(headText.length - headline.length));
  if (leadEl && lead) mark(leadEl, DOM_MARKS.at, String(headText.length + 1));

  const media: MediaRef[] = [];
  // Only the large teasers get a picture check; thumbnails are too small to judge.
  const img = card.querySelector<HTMLImageElement>("img");
  if (img && (pictureSize(img)?.width ?? 0) >= CARD_PICTURE_MIN_WIDTH && qualifies(img, card)) {
    const ref = imageOf(img, page.base);
    if (ref) {
      mark(img, DOM_MARKS.media, `${id}#0`);
      media.push(ref);
    }
  }

  const item: FeedItem = {
    id,
    platform: "web",
    kind: "post",
    url: href.href,
    title: headline,
    outlet: page.outlet,
    author: { handle: page.handle },
    text: headText + (lead ? `\n${lead}` : ""),
    hashtags: [],
    media,
    scrapedAt: Date.now(),
  };
  if (AD_LABEL.test(label)) item.labels = { sponsored: true, sponsoredLabel: label };
  return item;
}

/** One item per teaser card, emitted once the card stayed in or near the viewport for a moment. */
function watchCards(sink: ScraperSink, site: NewsSite, selector: string, mark: Mark): () => void {
  const page = pageOf();
  const emitted = new Set<string>();
  const dwell = new Map<Element, ReturnType<typeof setTimeout>>();
  let stopFeed: (() => void) | undefined;
  let done = false;

  const finish = () => {
    done = true;
    observer?.disconnect();
    for (const timer of dwell.values()) clearTimeout(timer);
    dwell.clear();
    stopFeed?.();
  };

  const emit = (card: HTMLElement) => {
    if (done || !card.isConnected) return;
    if (emitted.size >= CARD_LIMIT) {
      debug("WEB listing cap reached");
      finish();
      return;
    }
    const item = cardItem(card, site, page, mark, emitted);
    if (!item?.url) return;
    emitted.add(item.url);
    emitPost(sink, item, card);
  };

  const observer = typeof IntersectionObserver === "function"
    ? new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const card = entry.target as HTMLElement;
        if (!entry.isIntersecting) {
          clearTimeout(dwell.get(card));
          dwell.delete(card);
        } else if (!dwell.has(card)) {
          dwell.set(card, setTimeout(() => {
            dwell.delete(card);
            observer?.unobserve(card);
            emit(card);
          }, CARD_DWELL_MS));
        }
      }
    }, { rootMargin: "200px 0px" })
    : undefined;
  if (!observer) debug("WEB listing without IntersectionObserver, cards are emitted at once");

  stopFeed = observeFeed(selector, (card) => {
    if (done) return;
    if (observer) observer.observe(card);
    else emit(card);
  });
  if (done) stopFeed();
  return finish;
}

// ── Mode "snapshot" ─────────────────────────────────────────────────────────────────────

function emitSnapshot(sink: ScraperSink, minWords = 0) {
  const body = document.body ?? document.documentElement;
  const { base, url, outlet } = pageOf();

  const { article, main, heading } = findContent(body, performance.now() + 8);
  const content = article ?? main ?? densestBlock(body, performance.now() + 8);
  const media: MediaRef[] = [];
  const cover = httpUrl(meta('property="og:image"'), base);
  if (cover) media.push({ type: "image", url: cover.href });
  const lead = meta('property="og:description"') || meta('name="description"');
  const extracted = readContent(content, base, media, lead, performance.now() + 10);
  const author = meta('name="author"') || meta('property="article:author"');
  if (minWords && extracted.text.split(/\s+/).filter(Boolean).length < minWords) {
    debug("WEB snapshot skipped", "too little text");
    return;
  }
  emitPost(sink, {
    id: articleId(url),
    platform: "web",
    kind: "article",
    url,
    title: meta('property="og:title"') || extracted.heading || heading || undefined,
    outlet,
    author: { handle: "", displayName: author || undefined },
    text: extracted.text,
    hashtags: extractHashtags(extracted.text),
    media,
    scrapedAt: Date.now(),
  }, article ?? body);
}

/**
 * A <form> that IS the page (ASP.NET wraps everything in one) and not a box on it: it holds the content root, or it is
 * a child of <body> and holds the headline. Skipping it left the snapshot of such a page without any text.
 */
function wrapsPage(el: Element): boolean {
  if (el.localName !== "form") return false;
  return !!el.querySelector(CONTENT_ROOT) || (el.parentElement === document.body && !!el.querySelector("h1"));
}

/** Bound both the work and the time even on pages with huge comment trees or a single giant text node. */
function* walk(root: Element, deadline: number): Generator<Node> {
  const siblings: Node[] = [];
  let node: Node | undefined = root.firstChild ?? undefined;
  for (let visited = 0; node && visited < TRAVERSAL_LIMIT && performance.now() < deadline; visited++) {
    const next: Node | undefined = node.nextSibling ?? undefined;
    if (node.nodeType === 1 && (node as Element).matches(NON_ARTICLE) && !wrapsPage(node as Element)) {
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
    // A picture whose size can be measured has to pass the picture filter; without any size the old rule holds.
    if (media.length < IMAGE_LIMIT && el.localName === "img" && (!pictureSize(el as HTMLImageElement) || qualifies(el as HTMLImageElement, root))) {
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
