/**
 * Contra: bytes of up to four pictures per post (or per web page), fetched and reduced in the page, so the picture model
 * never has to download from the site. Wired in `index.ts` for every platform; no platform file calls it.
 * Nothing is fetched in Local mode (`networkAllowed() === false`) or before the glue said yes (`wantsPicture`).
 */
import { DOM_MARKS, type FeedItem, type ScraperSink } from "@contracts";
import { debug } from "./observe";
import { newsSiteFor } from "./platforms/news-sites";

export interface PictureDeps {
  /** default: fetch(url, { credentials: "omit", cache: "force-cache" }) → blob; rejects on !ok */
  fetchBlob?(url: string): Promise<Blob>;
  /** default: createImageBitmap → canvas, longest edge <= 1024 px, never upscale → toDataURL("image/jpeg", 0.85) */
  toJpeg?(blob: Blob): Promise<string>;
  /** default: IntersectionObserver, rootMargin "200px 0px"; without IntersectionObserver: call cb at once */
  inView?(el: Element, cb: () => void): () => void;
  now?(): number;
  later?(fn: () => void, ms: number): () => void;
}

const PER_ITEM = 4;
/** Platform "web": fetched pictures per page load in total (front pages have dozens of cards). */
const PER_WEB_PAGE = 4;
const MAX_BYTES = 1_000_000;
/**
 * Longest edge of the copy the picture model gets (was 512): the defects it is asked to name (fingers, small text) need
 * the detail. Never upscaled. A news-site adapter may serve a smaller file (`smallImage`), which stays as it is.
 */
const MAX_EDGE = 1024;
const JPEG_QUALITY = 0.85;
const MAX_ADDRESS = 2_000;
/** `wantsPicture` is asked at once, then again this long after the first ask. */
const ASK_AGAIN_MS = [3_000, 8_000];
/**
 * Feeds can insert a post's pictures after the post itself (X with a record reports the post at once, its <img> comes
 * when the picture has loaded): three more looks, 1.5 s, 4 s and 10 s after the post (each wait counted from the look
 * before), then nothing. Only while nothing was found. UNVERIFIED on live feeds.
 */
const LATE_LOOKS_MS = [1_500, 2_500, 6_000];

// UNVERIFIED on the demo site after cookie acceptance: the usual names of ad and sponsor containers, kept defensive.
const NOT_CONTENT = 'aside, nav, footer, [class*="advert"], [class*="sponsor"], [class*="promo"]';
/** `ad` as a whole word of an id or class ("ad-slot", "top_ad"), not as part of "lead", "header" or "lazyloaded". */
const AD_ID = /(^|[-_])ads?[-_]/i;
const AD_FIGURE = /(^|[-_\s])ads?($|[-_\s])/i;
/** Whole parts of the address only ("/icons/", "site-logo.png"): as a plain substring "icon" hit "iconic" and "badge" hit "badger". */
const NOT_A_PHOTO = /(^|[\/._-])(logos?|avatars?|icons?|sprites?|badges?|emojis?|placeholders?|pixel|1x1)([\/._-]|$)|\.svg(\?|$)|\.gif(\?|$)|profile_images/i;

export interface PictureSize {
  width: number;
  height: number;
  /** true = only the file's own size is known (nothing rendered, no width / height attributes) */
  natural: boolean;
}

/** Rendered size, else the `width` / `height` attributes, else the file's own size. Undefined = nothing measurable. */
export function pictureSize(img: HTMLImageElement): PictureSize | undefined {
  const rect = typeof img.getBoundingClientRect === "function" ? img.getBoundingClientRect() : undefined;
  if (rect && rect.width > 0 && rect.height > 0) return { width: rect.width, height: rect.height, natural: false };
  const width = Number.parseFloat(img.getAttribute("width") ?? "");
  const height = Number.parseFloat(img.getAttribute("height") ?? "");
  if (width > 0 && height > 0) return { width, height, natural: false };
  if (img.naturalWidth > 0 && img.naturalHeight > 0) return { width: img.naturalWidth, height: img.naturalHeight, natural: true };
}

/** The address the element shows now (a lazy picture has an empty `currentSrc` and a usable `src`). */
export function pictureAddress(img: HTMLImageElement): string {
  const raw = img.currentSrc || img.getAttribute("src") || "";
  if (!raw) return "";
  try {
    return new URL(raw, document.baseURI || location.href).href;
  } catch {
    return "";
  }
}

/** The same picture has different query strings before and after loading, and X names it with and without an extension. */
export function samePicture(url: string): string {
  return (url.split(/[?#]/)[0] ?? "").replace(/\.[a-z0-9]{2,5}$/i, "");
}

/**
 * `known` = the picture was matched to a media entry of the item (by its mark or by its address): it IS a picture of
 * the post, so the size floor only has to keep out what is too small to judge. Reason: in a four-photo grid on X every
 * cell is about 257 × 144 px (UNVERIFIED on the live site), under the general floor, so pictures 3 and 4 of such a
 * post were never checked. What this costs: those pictures become candidates for the first time; they have no verdict
 * yet, so the glue's gate lets them through: up to TWO more single-picture checks per multi-photo post in Cloud mode,
 * inside the glue's ceiling of 20 per minute and 600 per day. The shape, address and container rules stay as they are.
 */
/** Is `el` the item's anchor or something around it? Names up there (a "promo-rail", an id "ad-free-layout") say nothing about one picture. */
const around = (el: Element, anchor?: Element) => !!anchor && el.contains(anchor);

function skipReason(img: HTMLImageElement, anchor?: Element, known?: boolean): string | undefined {
  const size = pictureSize(img);
  if (!size) return "no size";
  const [minWidth, minHeight] = known ? (size.natural ? [200, 150] : [120, 90]) : size.natural ? [300, 200] : [200, 150];
  if (size.width < minWidth || size.height < minHeight) return "small";
  const ratio = size.width / size.height;
  if (ratio > 3 || ratio < 1 / 3) return "shape";
  if (NOT_A_PHOTO.test(pictureAddress(img))) return "address";
  const box = img.closest(NOT_CONTENT);
  if (box && !around(box, anchor)) return "container";
  // A header holds logos and account pictures, except when the header IS the item (a news article's headline block).
  const header = img.closest("header");
  if (header && header !== anchor && !(anchor && header.contains(anchor))) return "header";
  for (let el: Element | null = img.parentElement; el && !around(el, anchor); el = el.parentElement) {
    if (AD_ID.test(el.id)) return "ad id";
    if (el.localName === "figure" && AD_FIGURE.test(el.getAttribute("class") ?? "")) return "ad figure";
  }
}

/**
 * Is this a picture worth a check: large enough, photo-shaped, not a logo or avatar, not inside navigation or advertising?
 * `anchor` = the item's anchor; a picture inside a `<header>` only counts when that header is (or holds) the anchor,
 * and the container and ad rules only look at what lies between the picture and the anchor (or what holds the anchor).
 */
export function qualifies(img: HTMLImageElement, anchor?: Element): boolean {
  return passes(img, anchor, false);
}

function passes(img: HTMLImageElement, anchor: Element | undefined, known: boolean): boolean {
  const reason = skipReason(img, anchor, known);
  if (reason) debug("PICTURE skipped", reason);
  return !reason;
}

function fetchBlob(url: string): Promise<Blob> {
  return fetch(url, { credentials: "omit", cache: "force-cache" }).then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.blob();
  });
}

async function toJpeg(blob: Blob): Promise<string> {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  } finally {
    bitmap.close();
  }
}

/** One shared observer; an element's callback runs once, the first time it is in or near the viewport. */
function viewportWatcher(): (el: Element, cb: () => void) => () => void {
  const waiting = new Map<Element, () => void>();
  let observer: IntersectionObserver | undefined;
  return (el, cb) => {
    if (typeof IntersectionObserver !== "function") {
      cb();
      return () => {};
    }
    observer ??= new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const run = waiting.get(entry.target);
        waiting.delete(entry.target);
        observer?.unobserve(entry.target);
        run?.();
      }
    }, { rootMargin: "200px 0px" });
    waiting.set(el, cb);
    observer.observe(el);
    return () => {
      waiting.delete(el);
      observer?.unobserve(el);
    };
  };
}

function later(fn: () => void, ms: number): () => void {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
}

interface Candidate {
  img: HTMLImageElement;
  mediaIndex: number;
  area: number;
}

export function createPictureWatcher(sink: ScraperSink, deps: PictureDeps = {}): {
  watch(item: FeedItem, anchor: HTMLElement): void;
  forget(itemId: string): void;
  stop(): void;
} {
  const read = deps.fetchBlob ?? fetchBlob;
  const reduce = deps.toJpeg ?? toJpeg;
  const inView = deps.inView ?? viewportWatcher();
  const now = deps.now ?? Date.now;
  const wait = deps.later ?? later;

  /** per item: what to undo when the item goes away. A new set per `watch`, so a timer of an older watch does nothing. */
  const watched = new Map<string, Set<() => void>>();
  /** `${itemId}#${mediaIndex}` of every picture a fetch was started for: each picture is sent at most once. */
  const started = new Set<string>();
  let webPictures = 0;

  function candidatesOf(item: FeedItem, anchor: HTMLElement): Candidate[] {
    const id = item.id.replace(/["\\]/g, "\\$&");
    const elements = new Set<HTMLImageElement>(anchor.querySelectorAll<HTMLImageElement>("img"));
    for (const part of document.querySelectorAll(`[${DOM_MARKS.part}="${id}"]`)) {
      if (part.localName === "img") elements.add(part as HTMLImageElement);
      for (const img of part.querySelectorAll<HTMLImageElement>("img")) elements.add(img);
    }
    for (const el of document.querySelectorAll<HTMLImageElement>(`img[${DOM_MARKS.media}^="${id}#"]`)) elements.add(el);

    const byIndex = new Map<number, Candidate>();
    for (const img of elements) {
      const mediaIndex = indexOf(img, item);
      // An <img> that is no media entry of the item (an emoji in the marked text block, an avatar) stops here.
      if (mediaIndex === undefined || !passes(img, anchor, true)) continue;
      const size = pictureSize(img);
      const area = size ? size.width * size.height : 0;
      const known = byIndex.get(mediaIndex);
      if (!known || area > known.area) byIndex.set(mediaIndex, { img, mediaIndex, area });
    }
    // The budget counts per item, not per look: a picture that was already taken keeps its place among the four.
    return [...byIndex.values()].sort((a, b) => b.area - a.area).slice(0, PER_ITEM)
      .filter((candidate) => !started.has(`${item.id}#${candidate.mediaIndex}`));
  }

  function indexOf(img: HTMLImageElement, item: FeedItem): number | undefined {
    const mark = img.getAttribute(DOM_MARKS.media);
    // A mark of another item is left over from a recycled list row: the address decides then.
    if (mark?.startsWith(`${item.id}#`)) {
      const index = Number(mark.slice(item.id.length + 1));
      return Number.isInteger(index) && item.media[index]?.type === "image" ? index : undefined;
    }
    const address = pictureAddress(img);
    if (!address) return;
    const wanted = samePicture(address);
    const index = item.media.findIndex((ref) => ref.type === "image" && samePicture(ref.url) === wanted);
    if (index < 0) return;
    img.setAttribute(DOM_MARKS.media, `${item.id}#${index}`);
    return index;
  }

  function send(item: FeedItem, candidate: Candidate, undo: Set<() => void>) {
    const { img, mediaIndex } = candidate;
    const alive = () => watched.get(item.id) === undo;
    // A fetch that is under way outlives a second `watch` of the same item (a recycled list row), but not `forget` or `stop`.
    const wanted = () => watched.has(item.id) && sink.networkAllowed?.() !== false;
    const firstAsk = now();
    let asked = 0;

    const ask = () => {
      if (!alive()) return;
      if (sink.networkAllowed?.() === false) return; // Local mode: never fetch
      if (!sink.wantsPicture) return;
      if (sink.wantsPicture(item.id, mediaIndex) === true) return void load();
      const next = ASK_AGAIN_MS[asked++];
      if (next === undefined) return;
      const cancel = wait(() => {
        undo.delete(cancel);
        ask();
      }, Math.max(0, next - (now() - firstAsk)));
      undo.add(cancel);
    };

    const load = async () => {
      const key = `${item.id}#${mediaIndex}`;
      if (started.has(key) || !sink.onPicture) return;
      const address = pictureAddress(img);
      if (!/^https?:\/\//.test(address)) return;
      const web = item.platform === "web";
      if (web && webPictures >= PER_WEB_PAGE) return debug("PICTURE page budget used up");
      started.add(key);
      if (web) webPictures++;

      const site = newsSiteFor(location.hostname);
      const url = new URL(address);
      const source = site?.smallImage && site.host.test(url.hostname) ? site.smallImage(url) : address;
      try {
        const blob = await read(source);
        if (blob.size > MAX_BYTES || !blob.type.startsWith("image/")) return debug("PICTURE refused", item.id, mediaIndex);
        const image = await reduce(blob);
        if (wanted()) sink.onPicture({ itemId: item.id, mediaIndex, image });
      } catch (error) {
        debug("PICTURE not readable", item.id, mediaIndex, error instanceof Error ? error.name : "error");
        // "Check this page" on a site whose picture host sends no CORS header: the picture model loads it by address, as before.
        // Never for feeds, never on a host with an adapter (bytes are readable there).
        if (!web || site || !address.startsWith("https://") || address.length > MAX_ADDRESS) return;
        if (!wanted()) return;
        debug("PICTURE by address", item.id, mediaIndex);
        sink.onPicture({ itemId: item.id, mediaIndex, image: address });
      }
    };

    // Without an IntersectionObserver the callback runs at once, before `inView` has returned.
    let leave: (() => void) | undefined;
    const unwatch = () => leave?.();
    undo.add(unwatch);
    leave = inView(img, () => {
      undo.delete(unwatch);
      ask();
    });
  }

  function forget(itemId: string) {
    const undo = watched.get(itemId);
    if (!undo) return;
    watched.delete(itemId);
    for (const cancel of undo) cancel();
    undo.clear();
  }

  function look(item: FeedItem, anchor: HTMLElement, undo: Set<() => void>): boolean {
    const candidates = candidatesOf(item, anchor);
    for (const candidate of candidates) send(item, candidate, undo);
    return candidates.length > 0;
  }

  return {
    watch(item, anchor) {
      // Local mode: no picture leaves the browser, so none is looked for (no candidate search, no late looks, no rectangle
      // read). An earlier watch of the same item is let go. A post reported again after a switch to Cloud is watched as usual.
      if (sink.networkAllowed?.() === false) return forget(item.id);
      if (!sink.onPicture || item.kind === "draft" || item.kind === "selection") return;
      if (!item.media.some((ref) => ref.type === "image")) return;
      forget(item.id);
      const undo = new Set<() => void>();
      watched.set(item.id, undo);
      if (look(item, anchor, undo)) return;
      const lookLater = (n: number) => {
        const ms = LATE_LOOKS_MS[n];
        if (ms === undefined) return;
        const cancel = wait(() => {
          undo.delete(cancel);
          if (watched.get(item.id) !== undo || !anchor.isConnected) return;
          if (look(item, anchor, undo)) debug("PICTURE found late", item.id);
          else lookLater(n + 1);
        }, ms);
        undo.add(cancel);
      };
      lookLater(0);
    },
    forget,
    stop() {
      for (const id of [...watched.keys()]) forget(id);
    },
  };
}

/** A picture the reader asked about may be the large file of a viewer: a higher ceiling than the watcher's `MAX_BYTES`. */
const MAX_HAND_BYTES = 12_000_000;

/**
 * ONE picture the reader asked about ("Check for AI" on a picture): returns a reduced copy (data URL, longest edge 1024 px),
 * else the picture's own https address (at most `MAX_ADDRESS` characters), else undefined. Fetched in the page, credentials
 * omitted; nothing is written into the page and nothing is logged.
 * DELIBERATELY different from the watcher's rule above ("Never for feeds, never on a host with an adapter"): the reader asked
 * about this one picture, and a viewer or slideshow picture can come from a host that sends no CORS header. On a host with a
 * news adapter the adapter's reduced copy is asked for when the picture lies on the adapter's own host (as `load` does).
 */
export async function pictureCopy(img: HTMLImageElement, deps: Pick<PictureDeps, "fetchBlob" | "toJpeg"> = {}): Promise<string | undefined> {
  const address = pictureAddress(img);
  if (!/^(https?:|data:image\/|blob:)/i.test(address)) return undefined;
  try {
    let source = address;
    if (/^https?:/i.test(address)) {
      const site = newsSiteFor(location.hostname);
      const url = new URL(address);
      source = site?.smallImage && site.host.test(url.hostname) ? site.smallImage(url) : address;
    }
    const blob = await (deps.fetchBlob ?? fetchBlob)(source);
    if (blob.size > MAX_HAND_BYTES || !blob.type.startsWith("image/")) throw new Error("not a picture");
    return await (deps.toJpeg ?? toJpeg)(blob);
  } catch {
    return address.startsWith("https://") && address.length <= MAX_ADDRESS ? address : undefined;
  }
}
