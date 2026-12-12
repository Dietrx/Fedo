/**
 * Contra: which picture the reader has in front of them, for "Check for AI" on a picture (asked by the glue's
 * extension/src/picture-hand.ts). READS ONLY: nothing here writes into the page (no attribute, class, style or node),
 * listens to anything, scrolls or logs an address.
 *
 * What is assumed about X's photo viewer is general knowledge of X's markup, UNVERIFIED on the live site (no logged-in
 * capture exists): a div with role "dialog" (aria-modal "true") inside `#layers`, the close button top left, a fold button
 * top right, the photos of a post side by side (only one inside the window), the post itself in a side column with its
 * replies, the address `/<account>/status/<id>/photo/<n>` while it is open, and the visible <img> possibly drawn with
 * opacity 0 over a background-image of the same picture. No X test id is used: the rules below rest on the dialog role,
 * the rendered size, the share of the window and the address only. Fixture: test/fixtures/x-lightbox.html (hand-written).
 */
import { DOM_MARKS } from "@contracts";
import { pictureAddress, pictureSize, qualifies, samePicture } from "./pictures";

/** A viewer picture: rendered at least this large, and its part inside the window covers at least this share of the window. */
export const LIGHTBOX_MIN = { width: 240, height: 180, viewShare: 0.12 } as const;
/** A picture the pointer rests on (news pages): rendered at least this large. Teasers (286 × 191 in web-front.html) stay quiet. */
export const HOVER_MIN = { width: 300, height: 200 } as const;

const VIEWER = '[role="dialog"][aria-modal="true"] img, dialog[open] img';
const X_PHOTOS = 'img[src*="pbs.twimg.com/media/"]';
/** An avatar or an emoji is never the viewer's picture. A data: address passes. */
const NOT_THE_PICTURE = /\/(profile_images|emoji)\//;
const PHOTO_ROUTE = /^\/[^/]+\/status\/(\d+)\/photo\/(\d+)/;

interface View {
  width: number;
  height: number;
}

/** `el.matches(selector)`; an engine or test DOM that does not know the pseudo-class counts as false. */
function matches(el: Element, selector: string): boolean {
  try {
    return el.matches(selector);
  } catch {
    return false;
  }
}

/** Does `el` or one of its ancestors match `around` and, at the same time, `state`? */
function insideOpen(el: Element, around: string, state: string): boolean {
  try {
    for (let box = el.closest(around); box; box = box.parentElement ? box.parentElement.closest(around) : null) {
      if (matches(box, state)) return true;
    }
  } catch {
    /* an engine without `closest`: nothing known */
  }
  return false;
}

/**
 * The browser's top layer (a native <dialog> opened with showModal(), an open popover) paints above every z-index, and a
 * modal dialog makes everything outside it inert: nothing of Contra can be shown or clicked there, so such a picture gets
 * nothing. A dialog nested in a modal one is inside the top layer too, hence every enclosing dialog / popover is asked.
 */
export function inTopLayer(el: Element): boolean {
  return insideOpen(el, "dialog", ":modal") || insideOpen(el, "[popover]", ":popover-open");
}

function windowOf(doc: Document): View {
  try {
    const win = doc.defaultView ?? (globalThis as { innerWidth?: number; innerHeight?: number });
    return { width: win.innerWidth || 0, height: win.innerHeight || 0 };
  } catch {
    return { width: 0, height: 0 };
  }
}

/** The picture's rectangle cut to the window: its area, 0 when it is smaller than `LIGHTBOX_MIN` or lies outside. */
function visibleArea(img: HTMLImageElement, view: View): number {
  let rect: { left: number; top: number; width: number; height: number } | undefined;
  try {
    rect = typeof img.getBoundingClientRect === "function" ? img.getBoundingClientRect() : undefined;
  } catch {
    return 0;
  }
  if (!rect || !(rect.width >= LIGHTBOX_MIN.width) || !(rect.height >= LIGHTBOX_MIN.height)) return 0;
  const width = Math.min(view.width, rect.left + rect.width) - Math.max(0, rect.left);
  const height = Math.min(view.height, rect.top + rect.height) - Math.max(0, rect.top);
  return width > 0 && height > 0 ? width * height : 0;
}

/** Among `imgs`: the one with the largest visible area that passes the viewer floor; `extra` = one more condition. */
function largest(imgs: Iterable<HTMLImageElement>, view: View, extra?: (img: HTMLImageElement) => boolean): HTMLImageElement | undefined {
  const floor = LIGHTBOX_MIN.viewShare * view.width * view.height;
  let best: HTMLImageElement | undefined;
  let bestArea = 0;
  for (const img of imgs) {
    if (inTopLayer(img)) continue;
    const address = pictureAddress(img);
    if (!address || NOT_THE_PICTURE.test(address)) continue;
    const area = visibleArea(img, view);
    if (area <= 0 || area < floor || area <= bestArea) continue;
    if (extra && !extra(img)) continue;
    best = img;
    bestArea = area;
  }
  return best;
}

/**
 * The large picture of an open picture viewer, or undefined.
 * (1) Every <img> inside a `[role="dialog"][aria-modal="true"]` or a `dialog[open]` that is not in the browser's top layer
 * (a non-modal dialog counts, a modal native one does not): rendered at least 240 × 180, its visible part at least 12 % of
 * the window, its address no avatar or emoji; the one with the largest visible part wins.
 * (2) Nothing found AND the address is X's photo route (`/<account>/status/<id>/photo/<n>`): the same choice among the
 * pbs.twimg.com/media pictures of the whole document that are `uncovered` (a viewer without the dialog role).
 */
export function lightboxPicture(
  doc: Document = document,
  view: View = { width: innerWidth, height: innerHeight },
  path: string = location.pathname,
): HTMLImageElement | undefined {
  const inViewer = largest(doc.querySelectorAll<HTMLImageElement>(VIEWER), view);
  if (inViewer || !PHOTO_ROUTE.test(path)) return inViewer;
  return largest(doc.querySelectorAll<HTMLImageElement>(X_PHOTOS), view, (img) => uncoveredIn(img, doc, view));
}

/** Contra's own elements (`<fedo-layer>` and every other FEDO- host) are never the page. */
const ours = (el: Element) => typeof el.tagName === "string" && el.tagName.toUpperCase().startsWith("FEDO-");

/**
 * The picture under a point (a click, the resting pointer): the first <img> among `doc.elementsFromPoint(x, y)` (Contra's
 * own FEDO- elements skipped) that `qualifies`, is not in the browser's top layer and, with `min`, is rendered at least
 * that large. Undefined when there is none or the browser has no `elementsFromPoint`.
 */
export function pictureAt(x: number, y: number, doc: Document = document, min?: { width: number; height: number }): HTMLImageElement | undefined {
  if (typeof doc.elementsFromPoint !== "function") return undefined;
  let hits: Element[];
  try {
    hits = doc.elementsFromPoint(x, y);
  } catch {
    return undefined;
  }
  for (const el of hits) {
    if (ours(el) || el.localName !== "img") continue;
    const img = el as HTMLImageElement;
    if (!qualifies(img) || inTopLayer(img)) continue;
    if (min) {
      const size = pictureSize(img);
      if (!size || size.width < min.width || size.height < min.height) continue;
    }
    return img;
  }
  return undefined;
}

function uncoveredIn(img: HTMLImageElement, doc: Document, view: View): boolean {
  if (typeof doc.elementsFromPoint !== "function") return false;
  try {
    const rect = img.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    if (!(x >= 0) || !(y >= 0) || (view.width && x >= view.width) || (view.height && y >= view.height)) return false;
    const top = doc.elementsFromPoint(x, y).find((el) => !ours(el));
    if (!top) return false;
    return top === img || !!img.parentElement?.contains(top) || top.contains(img);
  } catch {
    return false;
  }
}

/**
 * Is the picture the topmost page element at the centre of its rectangle? True when the first non-FEDO element there is
 * the picture, lies inside the picture's parent (a sibling drawn over it), or contains the picture (its own link).
 * A centre outside the window, or a browser without `elementsFromPoint`, gives false: nothing can be told then.
 */
export function uncovered(img: HTMLImageElement, doc: Document = document): boolean {
  return uncoveredIn(img, doc, windowOf(doc));
}

/**
 * Which post a picture belongs to. (1) The scraper's mark `DOM_MARKS.media` ("<itemId>#<index>", split at the LAST #, an
 * item id may contain #) gives both. (2) X's photo route `/<account>/status/<id>/photo/<n>` gives the post and the photo's
 * number (1-based). Else nothing.
 */
export function pictureOwner(img: HTMLImageElement, path: string = location.pathname): { itemId?: string; mediaIndex?: number; photo?: number } {
  const mark = img.getAttribute(DOM_MARKS.media);
  if (mark) {
    const at = mark.lastIndexOf("#");
    const index = mark.slice(at + 1);
    if (at > 0 && /^\d+$/.test(index)) return { itemId: mark.slice(0, at), mediaIndex: Number(index) };
  }
  const route = PHOTO_ROUTE.exec(path);
  if (route) return { itemId: `x:${route[1]}`, photo: Number(route[2]) };
  return {};
}

/**
 * The picture's place among the post's media: the image entry with the same address (`samePicture`: X names one picture with
 * different query strings and with or without an extension); else `photo - 1` when that entry is an image; else the only
 * image entry when there is exactly one; else undefined.
 */
export function mediaIndexOf(img: HTMLImageElement, media: readonly { type: string; url?: string }[], photo?: number): number | undefined {
  const wanted = samePicture(pictureAddress(img));
  if (wanted) {
    const index = media.findIndex((ref) => ref.type === "image" && typeof ref.url === "string" && samePicture(ref.url) === wanted);
    if (index >= 0) return index;
  }
  if (photo !== undefined && Number.isInteger(photo) && photo >= 1 && media[photo - 1]?.type === "image") return photo - 1;
  const images = media.flatMap((ref, index) => (ref.type === "image" ? [index] : []));
  return images.length === 1 ? images[0] : undefined;
}

/** The key of the page's memory of answers: one picture, whatever size or query string it is shown with. "" = no address. */
export const pictureKey = (img: HTMLImageElement): string => samePicture(pictureAddress(img)) || "";
