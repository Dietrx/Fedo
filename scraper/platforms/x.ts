/**
 * X / Twitter web.
 *
 * Data path:
 *   primary  — the GraphQL timeline entities X's app receives (`/i/api/graphql/…/HomeTimeline` etc.), handed over
 *              by scraper/main-world.ts and mapped in ./x-graphql.ts; matched to the article by the status id in
 *              the permalink. Gives the full text of long posts, alt texts, counts, language, Community Notes.
 *   fallback — DOM via X's `data-testid`s (the most stable handles X exposes). Long posts are truncated there
 *              ("Show more"), which the fallback reports in the debug log.
 * Contra: without a login X renders posts as plain <article> elements, without `data-testid="tweet"` and without a
 * <time> (measured on x.com, logged out). Both markups are read: the testids first, then the handles that need none
 * (the first status link, blocks with a `lang` attribute, pictures by their CDN path). Which path a post took is
 * written to the debug log once ("X DOM fallback …").
 * Round 2: on BOTH paths the post's own text block gets `data-fedo-part="<item id>"` (the ui paints its marks only
 * there), and X's "Made with AI" label is looked for in the page (`labels.aiLabelText`; debug line "X AI label").
 * The scraper writes nothing else into the page: no element, no class, no style.
 * The logged-in feed could not be observed in the research session (see scraper/RESEARCH.md → X); the DOM
 * selectors are the ones verified by the scaffold, the GraphQL shape follows public type definitions and must
 * be confirmed with scraper/research/console-probes/x-graphql-capture.js on a logged-in profile.
 */
import { DOM_MARKS, type FeedItem, type LinkRef, type MediaRef, type PlatformLabels, type Scraper } from "@contracts";
import { debug, extractHashtags, observeFeed } from "../observe";
import { listenBridge, mainWorldPresent } from "../bridge";
import { isTweetResult, mapTweetResult, type MappedTweet } from "./x-graphql";
import { emitPost } from "./media";

/** Containers X renders immediately, before the actual <img>/<video> exists. */
const MEDIA_HINT = '[data-testid="tweetPhoto"], [data-testid="videoPlayer"], [data-testid="videoComponent"]';
const MEDIA_RETRY_MS = 250;
const MEDIA_MAX_WAIT_MS = 2_500;
/** Contra: the most links one post reports. */
const MAX_LINKS = 8;

const SEL = {
  /** every article: the logged-out markup has no testid on it (a post is an article with a status link, see extractPost) */
  post: "article",
  tweet: '[data-testid="tweet"]',
  text: '[data-testid="tweetText"]',
  showMore: '[data-testid="tweet-text-show-more-link"]',
  userName: '[data-testid="User-Name"]',
  photoBox: '[data-testid="tweetPhoto"]',
  photo: '[data-testid="tweetPhoto"] img',
  /** a post's own pictures by their address; avatars (/profile_images/) and emoji live elsewhere on the CDN */
  photoByAddress: 'img[src*="pbs.twimg.com/media/"]',
  video: "video",
  statusLink: 'a[href*="/status/"] time',
  socialContext: '[data-testid="socialContext"]',
  /**
   * A quoted post inside a post. Never an anchor: logged-in X (react-native-web) gives every <a> role="link", the
   * permalink, the profile links and the link around each photo included (from knowledge of X's markup, UNVERIFIED live).
   */
  quoteBox: '[role="link"]:not(a)',
};
/** The path of a link to an account and nothing else (/handle): what stands in such a link is a name. */
const BARE_PROFILE = /^\/[A-Za-z0-9_]{1,15}$/;

/** A status permalink, with nothing or only a sub-page (/photo/1, ?s=20) after the id. */
const STATUS_HREF = /^\/([^/]+)\/status\/(\d+)(?:[/?#]|$)/;
/** The words of X's ad badge. UNVERIFIED on the live site: only an exact match counts. */
const AD_BADGES = new Set(["Ad", "Promoted", "Anzeige", "Gesponsert"]);
/**
 * The words of X's "Made with AI" label, lower case. UNVERIFIED on the live site (element, wording and position are
 * known from public reports only; the German, Spanish and French wordings are guesses): only an exact match counts.
 */
const AI_LABELS = new Set(["made with ai", "ai-generated", "mit ki erstellt", "mit ki erzeugt", "ki-generiert", "aiで生成", "hecho con ia", "créé avec l'ia"]);
/** One leading symbol or emoji (X is reported to show a sparkle before the words) and the spaces after it. */
const LEADING_SYMBOL = /^[^\p{L}\p{N}\s]\uFE0F?\s*/u;
const AI_LABEL_MAX = 40;
/**
 * Where the same words are ordinary content: the options of a poll, a link card, a button. Each of these counts only
 * when it is INSIDE the post (every logged-out post sits in a <div role="link">, a timeline can be a list).
 */
const NOT_A_LABEL = '[role="radiogroup"], [role="radio"], [role="listitem"], [role="list"], [data-testid^="card"], button';
/** Flip to true ONLY after the owner confirmed on logged-in X (debug line "X AI label") that this element is X's own label. */
const X_DOM_LABEL_IS_FACT: boolean = false;

/** One debug line per post and topic, although a post is read several times while its media loads. */
interface Once {
  fallback: Set<string>;
  adBadge: Set<string>;
  aiLabel: Set<string>;
}

export function createXScraper(): Scraper {
  return {
    platform: "x",
    start(sink) {
      const records = new Map<string, MappedTweet>(); // status id → mapped tweet from the bridge
      const once: Once = { fallback: new Set(), adBadge: new Set(), aiLabel: new Set() };
      debug("X scraper started", mainWorldPresent() ? "(bridge active)" : "(DOM only — main-world script not installed)");

      const stopBridge = listenBridge((msg) => {
        for (const r of msg.records) {
          if (r.kind !== "x-tweet" || !isTweetResult(r.tweet)) continue;
          const mapped = mapTweetResult(r.tweet);
          if (mapped && !records.has(mapped.rawId)) records.set(mapped.rawId, mapped);
        }
      });

      const stopFeed = observeFeed(SEL.post, (article) => {
        // An article inside an article is part of the outer post (a quote), not a post of its own.
        if (article.parentElement?.closest(SEL.post)) return;
        // X inserts <img>/<video> only once the media has loaded, and the GraphQL replay for the first screenful
        // arrives a moment AFTER the first scan. Reading the article right away therefore often yields `media: []`
        // (measured symptom: pictures analyzed only sometimes). If the post visibly HAS media but we know neither
        // the record nor the element yet, look again for a short while before reporting it.
        const started = Date.now();
        let waitedForAddress = false;
        const attempt = () => {
          if (!article.isConnected) return;
          const item = extractPost(article, records, once);
          if (!item) return;
          const known = records.has(item.id.slice(2));
          const mediaPending = !known && !item.media.length && Array.from(article.querySelectorAll(MEDIA_HINT)).some((el) => ownPart(article, el));
          // The markup without testids has no such container to go by: there the sign of media on its way is an
          // <img> or <video> that is in the article but has no address yet.
          const addressPending = !known && !article.matches(SEL.tweet) && !item.media.some((ref) => usable(ref.url)) && holdsMediaWithoutAddress(article);
          if ((mediaPending || addressPending) && Date.now() - started < MEDIA_MAX_WAIT_MS) {
            waitedForAddress ||= addressPending;
            setTimeout(attempt, MEDIA_RETRY_MS);
            return;
          }
          if (waitedForAddress) debug("X DOM media wait", item.id.slice(2), Date.now() - started);
          // The id and counts only: debug() prints in every build, and the console must not hold a logged-in reader's feed
          // (text, author, permalink, media addresses). Review 2026-12-10.
          debug("NEW POST", item.id, { media: item.media.length, chars: item.text.length });
          // Frames: X plays through a MediaSource blob, so the playing address never equals the reported one. A post
          // with a single player of its own owns it.
          // A clip inside a quoted post belongs to no item: it is not listened to and not sampled until the ai has a
          // field for quoted speech (quoted TEXT has one; spoken words would be rated as the quoting author's).
          const own = (video: HTMLVideoElement) => ownPart(article, video);
          emitPost(sink, item, article, (video) => own(video) && Array.from(article.querySelectorAll<HTMLVideoElement>(SEL.video)).filter(own).length === 1, own);
        };
        attempt();
      });

      return () => {
        stopFeed();
        stopBridge();
      };
    },
  };
}

const usable = (address: string | null | undefined): address is string => !!address && !address.startsWith("data:");
const textOf = (el: Element | null | undefined) => ((el as HTMLElement | null | undefined)?.innerText ?? el?.textContent ?? "").trim();
const imageAddress = (img: HTMLImageElement) => img.src || img.getAttribute("src") || "";
const videoAddress = (v: HTMLVideoElement) => v.currentSrc || v.src || v.getAttribute("src") || v.querySelector("source[src]")?.getAttribute("src") || "";

/** Belongs to the post itself, not to a post quoted or nested inside it. */
function ownPart(article: HTMLElement, el: Element): boolean {
  if (el.closest(SEL.post) !== article) return false;
  // Only a quote box INSIDE the post counts. Measured on x.com without a login (2026-12-08): every post's <article>
  // itself sits in a <div role="link">, so a plain `closest` called every part of every post "quoted" and no post was read.
  const box = el.closest(SEL.quoteBox);
  return !box || !article.contains(box);
}

function holdsMediaWithoutAddress(article: HTMLElement): boolean {
  for (const img of article.querySelectorAll<HTMLImageElement>("img")) if (!usable(imageAddress(img))) return true;
  for (const video of article.querySelectorAll<HTMLVideoElement>(SEL.video)) if (!videoAddress(video)) return true;
  return false;
}

/** The post's permalink: next to its timestamp (logged in), else the first status link of the post itself. */
function permalinkOf(article: HTMLElement): { href: string; handle: string; postId: string; how: "time" | "link" } | null {
  const timed = article.querySelector(SEL.statusLink)?.closest("a")?.getAttribute("href") ?? "";
  const m = timed.match(/^\/([^/]+)\/status\/(\d+)/);
  if (m) return { href: timed, handle: m[1]!, postId: m[2]!, how: "time" };
  for (const a of article.querySelectorAll("a[href]")) {
    const found = (a.getAttribute("href") ?? "").match(STATUS_HREF);
    if (found && ownPart(article, a)) return { href: `/${found[1]}/status/${found[2]}`, handle: found[1]!, postId: found[2]!, how: "link" };
  }
  return null;
}

/**
 * The text blocks: X's testid, else the blocks X marks with the post's language. First = the post, second = the quoted post.
 * On both paths a block that sits in a quote box or a nested article is never the post's own text: a post that only
 * quotes has no words of its own, and the quoted words must not be read as the author's.
 */
function textBlocksOf(article: HTMLElement): { text?: HTMLElement; quoted?: HTMLElement; how: "testid" | "lang" | "none" } {
  const byTestId = Array.from(article.querySelectorAll<HTMLElement>(SEL.text));
  if (byTestId.length) {
    const own = byTestId.filter((el) => ownPart(article, el));
    return { text: own[0], quoted: byTestId.find((el) => !own.includes(el)) ?? own[1], how: "testid" };
  }
  const byLang = Array.from(article.querySelectorAll<HTMLElement>("[lang]")).filter((el) => !el.parentElement?.closest("[lang]")?.closest(SEL.post));
  if (!byLang.length) return { how: "none" };
  const own = byLang.filter((el) => ownPart(article, el));
  return { text: own[0], quoted: byLang.find((el) => !own.includes(el)) ?? own[1], how: "lang" };
}

/** Links in the post text. The address is X's shortener there; what the reader sees is the real domain. */
function linksOf(textEl: HTMLElement | undefined): LinkRef[] {
  const links = new Map<string, LinkRef>();
  for (const a of textEl?.querySelectorAll<HTMLAnchorElement>('a[href^="http"]') ?? []) {
    const url = a.href || a.getAttribute("href") || "";
    if (!url || links.has(url)) continue;
    const display = (a.textContent ?? "").trim().replace(/…$/, "");
    links.set(url, { url, ...(display ? { display } : {}), from: "text" });
    if (links.size >= MAX_LINKS) break;
  }
  return [...links.values()];
}

/**
 * Where a badge or label of X can stand: in the post itself, and not where the same words are ordinary content. Not in
 * the post's text or a quoted post, not in a name (the author's, the "X reposted" line, any link to a bare profile),
 * not in a poll option, a link card or a button, not in a link that leaves X.
 */
function notContent(article: HTMLElement, el: Element, textBlocks: (HTMLElement | undefined)[]): boolean {
  if (!ownPart(article, el) || textBlocks.some((block) => block?.contains(el))) return false;
  if (el.closest(`${SEL.userName}, ${SEL.socialContext}`)) return false;
  const box = el.closest(NOT_A_LABEL);
  if (box && box !== article && article.contains(box)) return false;
  const link = el.closest("a[href]");
  if (link && article.contains(link)) {
    if (!staysOnX(link)) return false;
    // Without testids nothing says which element is a name: there it is the link to a profile.
    if (BARE_PROFILE.test((link.getAttribute("href") ?? "").split(/[?#]/)[0]!)) return false;
  }
  return true;
}

/**
 * The ad badge of the markup without testids. UNVERIFIED on the live site, so strictly defensive: only in an article
 * without a timestamp (no guard without a login: no post has one there), only a <span> without child elements whose
 * whole text is the badge word, and only where notContent() allows it. `labels.sponsored` is worded as the platform's
 * statement, so a display name or a poll option that happens to be "Ad" must not be read as one.
 */
function adBadgeOf(article: HTMLElement, textBlocks: (HTMLElement | undefined)[]): string | undefined {
  if (article.querySelector("time")) return undefined;
  for (const span of article.querySelectorAll("span")) {
    if (span.firstElementChild) continue;
    const word = (span.textContent ?? "").trim();
    if (AD_BADGES.has(word) && notContent(article, span, textBlocks)) return word;
  }
  return undefined;
}

/** The ui paints marks only inside this element. Idempotent: writes only when the value differs. Never the quoted block. */
function markTextBlock(block: HTMLElement | undefined, itemId: string): void {
  if (block && block.getAttribute(DOM_MARKS.part) !== itemId) block.setAttribute(DOM_MARKS.part, itemId);
}

/** Does this link stay on X? A relative address is X's own; a shortened or foreign address is a link card or a link in a text. */
function staysOnX(a: Element): boolean {
  try {
    const url = new URL(a.getAttribute("href") ?? "", location.href);
    return /^https?:$/.test(url.protocol) && /(^|\.)(x|twitter)\.com$/.test(url.hostname);
  } catch {
    return false;
  }
}

/**
 * X's own AI label ("Made with AI"), read from the page. UNVERIFIED on the live site, so shaped like the ad badge: only
 * a <span> or <a> without child elements whose whole text (after one leading symbol) is the label, and only where
 * notContent() allows it (never a name: an account called "Made with AI" that reposted is not a label). Unlike the ad
 * badge it may stand in a post with a timestamp.
 */
function aiLabelOf(article: HTMLElement, textBlocks: (HTMLElement | undefined)[]): { word: string; el: Element } | undefined {
  for (const el of article.querySelectorAll("span, a")) {
    if (el.firstElementChild) continue;
    const word = (el.textContent ?? "").trim().replace(LEADING_SYMBOL, "").replace(/\s+/g, " ");
    if (!AI_LABELS.has(word.toLowerCase().replace(/\u2019/g, "'"))) continue;
    if (!notContent(article, el, textBlocks)) continue;
    return { word: word.slice(0, AI_LABEL_MAX), el };
  }
  return undefined;
}

/** The post's own media. What a quoted post shows is not listed: it would be checked, and its video heard, as this post's. */
function mediaOf(article: HTMLElement): MediaRef[] {
  const media: MediaRef[] = [];
  const own = <T extends Element>(selector: string) => Array.from(article.querySelectorAll<T>(selector)).filter((el) => ownPart(article, el));
  const photos = own<HTMLImageElement>(article.querySelector(SEL.photoBox) ? SEL.photo : SEL.photoByAddress);
  const seen = new Set<string>();
  for (const img of photos) {
    const url = imageAddress(img);
    if (seen.has(url)) continue;
    seen.add(url);
    media.push({ type: "image", url, altText: img.alt || undefined });
  }
  own<HTMLVideoElement>(SEL.video).forEach((v) =>
    media.push({ type: "video", url: videoAddress(v), posterUrl: v.poster || v.getAttribute("poster") || undefined }),
  );
  return media;
}

function extractPost(article: HTMLElement, records: Map<string, MappedTweet>, once: Once): FeedItem | null {
  // Permalink: <a href="/handle/status/123"><time/></a>, or without a login the first status link of the post.
  const permalink = permalinkOf(article);
  if (!permalink) return null;
  const { href, handle, postId } = permalink;

  // Both paths (record or DOM) look at the rendered post first: the text block gets its mark, the AI label is read.
  const blocks = textBlocksOf(article);
  const { how } = blocks;
  // The post's OWN text block. With testids the first block of a post that only quotes is the quoted one: not marked.
  // Known limit: with a record `item.text` is the record's text (full text, expanded links) while the block shows what
  // X rendered (shortened links, cut at "Show more"). The ui matches exactly or paints nothing, so a difference costs
  // a mark, never a wrong mark.
  markTextBlock(blocks.text && ownPart(article, blocks.text) ? blocks.text : undefined, `x:${postId}`);

  const aiLabel = aiLabelOf(article, [blocks.text, blocks.quoted]);
  if (aiLabel && !once.aiLabel.has(postId)) {
    once.aiLabel.add(postId);
    const where = (el: Element | null) => (el ? `${el.localName}[${el.getAttribute("data-testid") ?? ""}]` : "none");
    debug("X AI label", postId, aiLabel.word, `${where(aiLabel.el)} in ${where(aiLabel.el.parentElement)}`, X_DOM_LABEL_IS_FACT ? "fact" : "said");
  }
  // Words found by a guess about the element are passed on as words ("said"), not as the platform's statement.
  const aiLabels: PlatformLabels | undefined = !aiLabel ? undefined : X_DOM_LABEL_IS_FACT ? { aiGenerated: true } : { aiLabelText: aiLabel.word };

  const mapped = records.get(postId);
  if (mapped) {
    // A copy: the stored record is never changed. The flag in X's own data wins over the words read from the page.
    const labels = aiLabels && mapped.item.labels?.aiGenerated !== true ? { ...mapped.item.labels, ...aiLabels } : mapped.item.labels;
    return { ...mapped.item, ...(labels ? { labels } : {}), scrapedAt: Date.now() };
  }

  const text = textOf(blocks.text);
  const quotedText = textOf(blocks.quoted);
  if (article.querySelector(SEL.showMore)) debug("text truncated in DOM (long post), no GraphQL record for", postId);
  if ((permalink.how !== "time" || how !== "testid") && !once.fallback.has(postId)) {
    once.fallback.add(postId);
    debug("X DOM fallback", postId, "permalink:" + permalink.how, "text:" + how);
  }

  // Name and check mark are only known where X's testid says which element holds them.
  const user = article.querySelector(SEL.userName);
  const displayName = user ? textOf(user.querySelector("span")) || undefined : undefined;
  const verified = user ? !!user.querySelector('[data-testid="icon-verified"]') : undefined;

  const links = linksOf(blocks.text);
  const badge = adBadgeOf(article, [blocks.text, blocks.quoted]);
  if (badge && !once.adBadge.has(postId)) {
    once.adBadge.add(postId);
    debug("X DOM ad badge", postId);
  }
  const labels: PlatformLabels | undefined = badge || aiLabels ? { ...(badge ? { sponsored: true, sponsoredLabel: badge } : {}), ...aiLabels } : undefined;

  return {
    id: `x:${postId}`,
    platform: "x",
    url: `https://x.com${href}`,
    author: { handle, displayName, verified },
    text,
    quotedText: quotedText || undefined,
    hashtags: extractHashtags(text),
    media: mediaOf(article),
    isRepost: !!article.querySelector(SEL.socialContext),
    createdAt: article.querySelector("time")?.getAttribute("datetime") ?? undefined,
    scrapedAt: Date.now(),
    ...(links.length ? { links } : {}),
    ...(labels ? { labels } : {}),
  };
}
