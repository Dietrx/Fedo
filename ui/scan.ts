/**
 * The outline on a post: a quiet pulse while it is being analysed, one flash (about a second) in the colour of what was found.
 * Web Animations API on the post element itself, `outline` with a NEGATIVE `outline-offset`:
 *   - an outline never takes part in layout, so nothing on the page moves
 *   - the negative offset draws inside the post's own box, so `overflow: hidden` on the post or an ancestor cannot clip it
 *   - a finished or cancelled animation leaves nothing behind: no element, no attribute, no inline style
 * Not drawn on `body` / `html`, on a post collapsed behind the scam-link bar, or where `element.animate` is missing.
 * Reduced motion: no pulse (a standing dashed ring while pending) and a standing ring that is gone after a second.
 */
import { DOM_MARKS } from "@contracts";

export interface Scan {
  /** the running "analysing now" pulse */
  pending?: Animation;
  /** the running result flash */
  flash?: Animation;
  /** the result flash was shown at least once for this post */
  shown?: boolean;
}

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const can = (el: HTMLElement) =>
  typeof el.animate === "function" && el !== document.body && el !== document.documentElement && !el.hasAttribute(DOM_MARKS.collapsed);

const ring = (px: number, style: "solid" | "dashed", color: string): Keyframe => ({ outlineStyle: style, outlineWidth: `${px}px`, outlineOffset: `-${px}px`, outlineColor: color });
const stop = (a: Animation | undefined) => { try { a?.cancel(); } catch { /* an animation of a detached element */ } };

/** "Analysing now": 2 px, transparent ↔ `color`. Does nothing when a pulse already runs. */
export function scanPending(el: HTMLElement, s: Scan, color: string): void {
  if (s.pending || !can(el)) return;
  try {
    s.pending = reduced()
      ? el.animate([ring(2, "dashed", color), ring(2, "dashed", color)], { duration: 1000, iterations: Infinity })
      : el.animate([ring(2, "solid", "transparent"), ring(2, "solid", color)], { duration: 900, direction: "alternate", iterations: Infinity, easing: "ease-in-out" });
  } catch { s.pending = undefined; }
}

/** The result: cancels the pulse, then `width` px in `color` fading out within a second. */
export function scanFlash(el: HTMLElement, s: Scan, color: string, width = 3): void {
  stop(s.pending); s.pending = undefined;
  if (!can(el)) return;
  stop(s.flash);
  try {
    // reduced motion: steps(1, end) keeps the ring standing for the whole second, then it is gone (no fade)
    const a = el.animate([ring(width, "solid", color), ring(width, "solid", "transparent")], { duration: 1000, easing: reduced() ? "steps(1, end)" : "ease-out" });
    s.flash = a;
    s.shown = true;
    const done = () => { if (s.flash === a) s.flash = undefined; };
    a.onfinish = done;
    a.oncancel = done;
  } catch { s.flash = undefined; }
}

/** Cancel both (post removed, overlay cleared, analysis failed, post collapsed). */
export function scanStop(s: Scan): void {
  stop(s.pending); s.pending = undefined;
  stop(s.flash); s.flash = undefined;
}
