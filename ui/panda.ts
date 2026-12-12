/**
 * The panda buddy (prototype, 2026-12-10): a small panda that peeks over the top edge of the Contra card under the pill
 * (<fedo-hud> in pin mode) and reacts to the post in view. Off unless the reader switches it on in the dashboard
 * (UiPrefs.pandaBuddy, not stored = off). PANDA_ON = false takes it out everywhere: no panda, no dashboard card.
 *
 * R1 holds: everything lives in the card's own shadow root (one <style data-panda>, one <div class="pb">); nothing of the page is
 * touched. Every part has pointer-events: none, the panda is aria-hidden and nothing in it is focusable: it never takes a click or
 * a key. It is positioned absolutely against the card's host and no rule of its CSS selects the host or the card: the card keeps
 * its size and its place.
 * Room: the head needs 68 x 42 px above the card. It peeks only where that box is inside the window, at least PANDA.clear px from
 * the pill, and where none of its 5 x 4 points lies on a field of the page or on a control in the page's own bars (the pill's own
 * rule, ui/top-pill.ts `avoids`, handed in by ui/index.ts as `hit`). Else it stays behind the card (data-room="0") and rises again
 * when there is room. Ordinary page text and content links under the head are covered to the eye, as under the card itself, and
 * keep their clicks.
 * It looks at its room again only after the page did something, with the pill's delays: the end of a scroll, a resize, a click
 * (passive listeners, nothing is cancelled); and when the pill moves or hides the card (its inline style) or the card changes its
 * size (observers). At most one look per frame.
 * Motion is finite and tied to events: it rises once when it appears (the card shows, the switch goes on, room comes back). A post
 * must stay in view PANDA.holdMs before the panda reacts (a fast scroll changes nothing); then its pose follows the post's level
 * (a transition) and, for another post, it nods, glances and blinks once (at most once per PANDA.calmMs). It looks down while the
 * card is open; a covered post leaves it calm. Every animation runs once. No interval and no frame loop: its few timers are
 * one-shot and end with destroy(). With prefers-reduced-motion it stands still in its end pose.
 * Not on the Details panel under a post: that panel's top edge is the post's bottom edge (ui/layer.ts TAB.inside = 2 px), so a
 * head there would lie on the post's own action row (reply, repost, like).
 * A leaf: type imports only, so the dashboard can import PANDA_ON and the head's art without pulling in the overlay.
 */
import type { OverlayState } from "@contracts";
import type { UiPrefs } from "./prefs";
import type { Box } from "./top-pill";

/** The kill switch in code: false = no panda anywhere and no dashboard card, whatever the reader stored. */
export const PANDA_ON: boolean = true;

/**
 * Size and place (px), from the card's top-left corner. left: past the card's round 20 px corner (the paws need its straight edge)
 * · width: the head; the paws stay inside it · peek: how much of the head shows above the card's top edge · below: how far the
 * paws hang onto the card (its brand line starts 13 px down) · clear: the least gap to the pill.
 * The card is 340 px wide and shares its right edge with the pill: the panda ends 88 px from the card's left edge, so a pill up to
 * 248 px wide leaves room; a wider one keeps the panda behind the card (`pandaRoom`).
 * Timing (ms): holdMs: a post in view this long before the panda reacts · calmMs: the least time between two nods · beatMs: the
 * nod's attribute is cleared this long after it (longer than its longest animation, 0.9 s; shorter than calmMs) · look: when the
 * room is looked at again after the page did something (ui/top-pill.ts TOP.settle, TOP.resizeMs, TOP.recheck).
 * grid: the points looked at in the box above the card (16 x 12.7 px apart: any 16 x 16 px control in it is found).
 */
export const PANDA = {
  left: 20, width: 68, peek: 42, below: 9, clear: 4,
  holdMs: 350, calmMs: 1500, beatMs: 1000,
  look: { settle: 400, resize: 200, recheck: [250, 900] },
  grid: { cols: 5, rows: 4, inset: 2 },
} as const;

/** What the panda reacts to: "idle" = no post in view, "wait" = the post is being analysed, else the post's overall level. */
export type PandaLevel = "idle" | "wait" | "none" | "low" | "medium" | "high";
/** calm (half-closed eyes, a small tilt) · attentive (eyes open, leaning in) · alert (wide eyes, brows and ears up, paws grip) */
export type PandaPose = "calm" | "attentive" | "alert";
/** The post in view (its id), its level, and whether the reader has the card open. */
export interface PandaView { id?: string; level: PandaLevel; open: boolean }

/** On for this reader: the dashboard switch (not stored = off), never with PANDA_ON false. */
export const pandaOn = (p: Pick<UiPrefs, "pandaBuddy">): boolean => PANDA_ON && p.pandaBuddy === true;

/** The level of a post's state. An error, too little text or a result without a level count as "none". */
export function pandaLevel(s: OverlayState | undefined): PandaLevel {
  if (!s) return "idle";
  if (s.status === "pending") return "wait";
  if (s.status === "error") return "none";
  const l = s.result.overall?.level;
  return l === "low" || l === "medium" || l === "high" ? l : "none";
}
/** calm at none and low (and with no post), attentive while Contra analyses and at medium, wide eyes at high */
export const poseOf = (l: PandaLevel): PandaPose => (l === "high" ? "alert" : l === "medium" || l === "wait" ? "attentive" : "calm");
/**
 * What the panda shows for the post in view. A covered post (the reader's filter, a link cover) counts as "none": like the card
 * and the pill, the panda never shows anything of a covered post (ui/CLAUDE.md, content filter).
 */
export const pandaView = (id: string | undefined, s: OverlayState | undefined, open: boolean, covered = false): PandaView =>
  ({ id, level: covered ? "none" : pandaLevel(s), open });

/**
 * One nod when ANOTHER post has settled in view: never at the first look (the rise plays) or after "no post" (nothing to turn
 * away from), never for the same post, never twice within PANDA.calmMs.
 */
export function beatFor(prev: PandaView | undefined, next: PandaView, now: number, lastAt: number | undefined): boolean {
  if (!prev?.id || !next.id || prev.id === next.id) return false;
  return lastAt === undefined || now - lastAt >= PANDA.calmMs;
}

/** The box above the card that the head needs (window coordinates). */
export const pandaPatch = (card: Box): Box => ({ left: card.left + PANDA.left, top: card.top - PANDA.peek, right: card.left + PANDA.left + PANDA.width, bottom: card.top });
/** The points looked at in a box: PANDA.grid.cols x rows, PANDA.grid.inset px inside its edges, row by row. */
export function pandaPoints(b: Box): [number, number][] {
  const { cols, rows, inset } = PANDA.grid;
  const out: [number, number][] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      out.push([b.left + inset + (i * (b.right - b.left - 2 * inset)) / (cols - 1), b.top + inset + (j * (b.bottom - b.top - 2 * inset)) / (rows - 1)]);
    }
  }
  return out;
}
/** Is a field of the page, or a control in the page's own bars, at this window point? */
export type PandaHit = (x: number, y: number) => boolean;
/**
 * The page's element at a point (our own FEDO-* hosts skipped), asked `blocks` (ui/index.ts: top-pill.ts `avoids`). A browser
 * without elementsFromPoint, or a point that cannot be read, counts as free (as in top-pill.ts probeBox).
 */
export function pandaHit(doc: Document, blocks: (el: Element) => boolean): PandaHit {
  return (x, y) => {
    if (typeof doc.elementsFromPoint !== "function") return false;
    try {
      const el = doc.elementsFromPoint(x, y).find((e) => !(e.tagName ?? "").toUpperCase().startsWith("FEDO-"));
      return !!el && blocks(el);
    } catch {
      return false;
    }
  };
}
const near = (a: Box, b: Box, m: number): boolean => a.left < b.right + m && b.left - m < a.right && a.top < b.bottom + m && b.top - m < a.bottom;
/**
 * May the panda peek? Not above the window's top, not within PANDA.clear of the pill, not where one of its grid points hits a
 * field or a bar control of the page (stops at the first hit). A card that was not measured (hidden, or no layout engine) counts
 * as room: the panda looks again when the card shows.
 */
export function pandaRoom(o: { card: Box; pill?: Box; hit: PandaHit }): boolean {
  if (!(o.card.right - o.card.left > 0)) return true;
  const p = pandaPatch(o.card);
  if (p.top < 0) return false;
  if (o.pill && o.pill.right - o.pill.left > 0 && near(p, o.pill, PANDA.clear)) return false;
  return !pandaPoints(p).some(([x, y]) => o.hit(x, y));
}

// ── the art: inline SVG, no image file, no font ──────────────────────────────────────────────────────────────────
/**
 * The head, 68 x 62 px, drawn 1:1 (the card's edge hides everything below y = 42): ears, face, blush on the outer cheeks, brows,
 * eye patches, eyes with lids, nose just above the edge. As drawn (no pose) the blush stays clear of the patches and of the paws.
 * Tune pass 2026-12-10 (seen in a real browser): the calm tilt is rotate(-2deg), not -4deg (at -4deg about 3 of the left blush's
 * 16 px² lay under the left paw; at -2deg about 0.2 px²). The alert pose no longer lifts or scales the head and lifts the ears by
 * .4 px only: with translateY(-2px) scale(1.04) the ears were cut off by the window's top edge, 4 px under the viewport's top.
 */
export const PANDA_HEAD_SVG =
  `<svg class="pb-svg" viewBox="0 0 68 62" width="68" height="62" focusable="false" aria-hidden="true">` +
  `<g class="pb-ear pb-ear-l"><circle class="pb-patch pb-stroke" cx="13.7" cy="15.1" r="9.1"/></g>` +
  `<g class="pb-ear pb-ear-r"><circle class="pb-patch pb-stroke" cx="54.3" cy="15.1" r="9.1"/></g>` +
  `<ellipse class="pb-fur pb-stroke" cx="34" cy="35.4" rx="26.6" ry="23.1"/>` +
  `<ellipse class="pb-blush" cx="13.4" cy="35.6" rx="2.9" ry="1.8"/><ellipse class="pb-blush" cx="54.6" cy="35.6" rx="2.9" ry="1.8"/>` +
  `<path class="pb-brow pb-brow-l" d="M19 20.6Q22.7 18.6 26.4 19.9"/><path class="pb-brow pb-brow-r" d="M41.6 19.9Q45.3 18.6 49 20.6"/>` +
  `<ellipse class="pb-patch" cx="24" cy="30" rx="5.8" ry="7.2" transform="rotate(28 24 30)"/>` +
  `<ellipse class="pb-patch" cx="44" cy="30" rx="5.8" ry="7.2" transform="rotate(-28 44 30)"/>` +
  `<g class="pb-eye pb-eye-l"><circle class="pb-white" cx="24.6" cy="29.9" r="3.9"/><g class="pb-look"><circle class="pb-pupil" cx="24.9" cy="30.3" r="2.65"/><circle class="pb-spark" cx="25.9" cy="29.2" r="1"/></g><path class="pb-lid" d="M20.3 29.9A4.3 4.3 0 0 1 28.9 29.9Z"/></g>` +
  `<g class="pb-eye pb-eye-r"><circle class="pb-white" cx="43.4" cy="29.9" r="3.9"/><g class="pb-look"><circle class="pb-pupil" cx="43.1" cy="30.3" r="2.65"/><circle class="pb-spark" cx="44.1" cy="29.2" r="1"/></g><path class="pb-lid" d="M39.1 29.9A4.3 4.3 0 0 1 47.7 29.9Z"/></g>` +
  `<path class="pb-nose" d="M30.8 37.2Q34 35.7 37.2 37.2Q36.2 40 34 40.4Q31.8 40 30.8 37.2Z"/>` +
  `</svg>`;
/** One paw, 16 x 14 px: its own outer <svg> so it can tilt in 3D over the card's edge (5 px above it, 9 px on the card); a light knuckle arc above the edge, three toe lines on the card. */
const paw = (side: "l" | "r"): string =>
  `<svg class="pb-paw pb-paw-${side}" viewBox="0 0 16 14" width="16" height="14" focusable="false" aria-hidden="true">` +
  `<path class="pb-patch pb-stroke" d="M1.5 6C1.5 2.2 4.4 1 8 1s6.5 1.2 6.5 5v2.6c0 3.1-2.7 4.4-6.5 4.4s-6.5-1.3-6.5-4.4z"/>` +
  `<path class="pb-knuckle" d="M4 4.2C4.8 2.9 6.2 2.4 8 2.4s3.2.5 4 1.8"/><path class="pb-toes" d="M5.4 9.8v2M8 10.2v2M10.6 9.8v2"/></svg>`;
/** Inside <div class="pb">: the window above the card's edge with the head in it (wrappers: rise · nod · pose), then the two paws at the outer sides of the chin. */
export const PANDA_HTML = `<div class="pb-peek"><div class="pb-head"><div class="pb-nod"><div class="pb-tilt">${PANDA_HEAD_SVG}</div></div></div></div>${paw("l")}${paw("r")}`;

/**
 * The panda's colours for `scope` (`dark`: the same scope in a dark theme, colour-blind twin included), from the theme tokens of
 * ui/theme.ts. The blush and the shadow are its only own colours; none of its colours means anything.
 */
export const pandaArtCss = (scope: string, dark: string): string => /* css */ `
  ${scope} { --pb-fur: var(--surface); --pb-patch: var(--ink); --pb-line: var(--ink); --pb-pupil: var(--ink); --pb-blush: rgba(255, 128, 160, .42); --pb-shadow: rgba(0, 0, 0, .22); }
  ${dark} { --pb-fur: var(--ink); --pb-patch: var(--hairline); --pb-line: var(--ink-muted); --pb-pupil: var(--ground); --pb-shadow: rgba(0, 0, 0, .6); }
  ${scope} .pb-fur, ${scope} .pb-white, ${scope} .pb-spark { fill: var(--pb-fur); }
  ${scope} .pb-patch, ${scope} .pb-nose, ${scope} .pb-lid { fill: var(--pb-patch); }
  ${scope} .pb-pupil { fill: var(--pb-pupil); }
  ${scope} .pb-stroke { stroke: var(--pb-line); stroke-width: 1.4; }
  ${scope} .pb-blush { fill: var(--pb-blush); }
  ${scope} .pb-brow { fill: none; stroke: var(--pb-patch); stroke-width: 1.9; stroke-linecap: round; }
  ${scope} .pb-knuckle { fill: none; stroke: var(--pb-fur); stroke-opacity: .4; stroke-width: 1.1; stroke-linecap: round; }
  ${scope} .pb-toes { fill: none; stroke: var(--pb-fur); stroke-opacity: .55; stroke-width: 1.1; stroke-linecap: round; }
`;

/** The panda on the card: its place, its parts, its poses and its motion. Every animation runs once; transitions only follow a change. */
export const PANDA_CSS = /* css */ `
  ${pandaArtCss(".pb", ':host([data-theme^="dark"]) .pb')}
  .pb { position: absolute; left: ${PANDA.left}px; top: -${PANDA.peek}px; width: ${PANDA.width}px; height: ${PANDA.peek + PANDA.below}px; margin: 0; padding: 0; z-index: 1; pointer-events: none; user-select: none; perspective: 120px; perspective-origin: 50% ${PANDA.peek}px; }
  .pb * { pointer-events: none; }
  .pb[data-room="0"] { display: none; }
  .pb-peek { position: absolute; left: 0; top: 0; width: ${PANDA.width}px; height: ${PANDA.peek}px; overflow: hidden; }
  .pb-peek::after { content: ""; position: absolute; left: 9px; right: 9px; bottom: 0; height: 6px; border-radius: 5px 5px 0 0; background: linear-gradient(to top, var(--pb-shadow), transparent); animation: pb-shade .5s ease-out .3s 1 both; }
  .pb-head { position: absolute; left: 0; top: 0; width: 68px; height: 62px; transform-origin: 50% 100%; animation: pb-rise .7s cubic-bezier(.2, .8, .25, 1.15) .05s 1 both; }
  .pb-nod, .pb-tilt { width: 68px; height: 62px; }
  .pb-nod { transform-origin: 50% 68%; }
  .pb-tilt { transform-origin: 50% 80%; transform: perspective(140px) translateY(0px) rotateY(-6deg) rotateX(0deg) rotate(-2deg) scale(1); transition: transform .35s cubic-bezier(.3, 1.4, .5, 1); }
  .pb-svg { display: block; width: 68px; height: 62px; overflow: visible; }
  .pb-ear, .pb-eye, .pb-look, .pb-lid, .pb-brow { transform-box: fill-box; transition: transform .3s cubic-bezier(.3, 1.5, .5, 1); }
  .pb-ear { transform-origin: 50% 100%; }
  .pb-eye, .pb-brow { transform-origin: 50% 50%; }
  .pb-lid { transform-origin: 50% 0; }
  .pb-look { transform: translateX(-.6px); }
  .pb-paw { position: absolute; top: ${PANDA.peek - 5}px; width: 16px; height: 14px; overflow: visible; transform-origin: 50% 5px; transform: rotateX(6deg); filter: drop-shadow(0 2px 1.5px var(--pb-shadow)); transition: transform .3s cubic-bezier(.3, 1.5, .5, 1); animation: pb-grab .5s cubic-bezier(.3, 1.5, .5, 1) .5s 1 both; }
  .pb-paw-l { left: 0; }
  .pb-paw-r { left: ${PANDA.width - 16}px; }

  /* poses: calm = the resting state above (none, low, a covered post, no post; no post = sleepier lids) · attentive (analysing, medium) · alert (high) */
  .pb[data-pose="calm"] .pb-brow-l { transform: translateY(.8px) rotate(-6deg); }
  .pb[data-pose="calm"] .pb-brow-r { transform: translateY(.8px) rotate(6deg); }
  .pb[data-level="idle"] .pb-lid { transform: scaleY(1.5); }
  .pb[data-pose="attentive"] .pb-tilt { transform: perspective(140px) translateY(0px) rotateY(-6deg) rotateX(-10deg) rotate(0deg) scale(1); }
  .pb[data-pose="attentive"] .pb-lid, .pb[data-pose="alert"] .pb-lid { transform: scaleY(0); }
  .pb[data-pose="attentive"] .pb-paw { transform: rotateX(10deg); }
  .pb[data-pose="alert"] .pb-tilt { transform: perspective(140px) translateY(1px) rotateY(-3deg) rotateX(-14deg) rotate(0deg) scale(1); }
  .pb[data-pose="alert"] .pb-eye { transform: scale(1.25); }
  .pb[data-pose="alert"] .pb-brow { transform: translateY(-2.4px); }
  .pb[data-pose="alert"] .pb-ear-l { transform: translateY(-.4px) rotate(-6deg); }
  .pb[data-pose="alert"] .pb-ear-r { transform: translateY(-.4px) rotate(6deg); }
  .pb[data-pose="alert"] .pb-paw { transform: rotateX(18deg); }
  /* the reader opened the card: the panda looks down into it */
  .pb[data-open="1"] .pb-look { transform: translate(-.6px, 1.2px); }
  /* another post stayed in view: one nod toward the feed, one glance, one blink (data-beat is cleared again after PANDA.beatMs) */
  .pb[data-beat="nod"] .pb-nod { animation: pb-nod .6s ease-in-out 1; }
  .pb[data-beat="nod"] .pb-look { animation: pb-look .9s ease-in-out 1; }
  .pb[data-beat="nod"] .pb-eye { animation: pb-blink .3s ease-in-out .15s 1; }

  @keyframes pb-rise { from { transform: perspective(140px) translateY(48px) rotateX(-30deg); } 70% { transform: perspective(140px) translateY(-3px) rotateX(6deg); } }
  @keyframes pb-grab { from { opacity: 0; transform: rotateX(-88deg); } 25% { opacity: 1; } 70% { transform: rotateX(16deg); } }
  @keyframes pb-shade { from { opacity: 0; } }
  @keyframes pb-nod { 35% { transform: perspective(140px) rotateY(-14deg) rotateX(-10deg) translateY(1.5px); } 70% { transform: perspective(140px) rotateY(-4deg) rotateX(3deg) translateY(0px); } }
  @keyframes pb-look { 30%, 65% { transform: translate(-2px, .4px); } }
  @keyframes pb-blink { 50% { transform: scaleY(.1); } }
  @media (prefers-reduced-motion: reduce) { .pb *, .pb-peek::after { animation: none !important; transition: none !important; } }
`;

// ── the panda on a card ──────────────────────────────────────────────────────────────────────────────────────────
export interface PandaUi {
  /** the card host it sits on (ui/index.ts makes a new panda for a new card) */
  readonly host: HTMLElement;
  /** the <div class="pb"> in the card's shadow root */
  readonly el: HTMLElement;
  /**
   * What it shows now. The first look and the reader's open card show at once; a new level of the post on show shows at once;
   * another post (the first one after "no post" too, without a nod) shows only after PANDA.holdMs in view, then with one nod (at
   * most once per PANDA.calmMs). Writes an attribute
   * only when its value changes.
   */
  update(v: PandaView): void;
  /** The panda, its style, its listeners, observers and timers go; the card is left as it was. */
  destroy(): void;
}
export interface PandaOptions {
  /** the card's shadow root and its host (<fedo-hud> in pin mode) */
  root: ShadowRoot;
  host: HTMLElement;
  /** the pill at the top right, read when the panda looks for room (undefined = no pill) */
  pill(): Element | undefined;
  /** a field or a bar control of the page at a point (pandaHit with top-pill.ts avoids) */
  hit: PandaHit;
  /** the window whose resize makes it look again (default: the global window) */
  win?: Window;
  /** the clock (tests) */
  now?: () => number;
  /** a one-shot timer that returns its cancel (tests; default setTimeout / clearTimeout) */
  wait?: (fn: () => void, ms: number) => () => void;
}

/** Put the panda on a card: its style and its element go last into the card's shadow root, so the paws paint over the card's edge. */
export function createPanda(o: PandaOptions): PandaUi {
  const doc = o.host.ownerDocument;
  const style = doc.createElement("style");
  style.setAttribute("data-panda", "");
  style.textContent = PANDA_CSS;
  const el = doc.createElement("div");
  el.className = "pb";
  el.setAttribute("aria-hidden", "true");
  for (const [k, v] of [["room", "1"], ["pose", "calm"], ["level", "idle"], ["open", "0"], ["beat", ""]] as const) el.dataset[k] = v;
  el.innerHTML = PANDA_HTML;
  o.root.appendChild(style);
  o.root.appendChild(el);
  const now = o.now ?? (() => Date.now());
  const wait = o.wait ?? ((fn: () => void, ms: number): (() => void) => { const id = setTimeout(fn, ms); return () => clearTimeout(id); });
  let alive = true;
  /** one-shot timers by name: a new one replaces the old one of that name; destroy() ends them all */
  const timers = new Map<string, () => void>();
  const stop = (name: string) => { timers.get(name)?.(); timers.delete(name); };
  const once = (name: string, ms: number, fn: () => void) => {
    stop(name);
    timers.set(name, wait(() => { timers.delete(name); if (alive) fn(); }, ms));
  };
  /** one attribute of our own, written only when its value changes */
  const put = (k: "room" | "pose" | "level" | "open" | "beat", v: string) => { if (el.dataset[k] !== v) el.dataset[k] = v; };
  const boxOf = (x: Element | undefined): Box | undefined => {
    if (!x) return undefined;
    try { const r = x.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; } catch { return undefined; }
  };

  // ── room: one look per frame; layout reads only (the card, the pill, the grid), then one attribute of our own ──
  let booked = false;
  const place = () => {
    booked = false;
    if (!alive || !o.host.isConnected) return;
    const card = boxOf(o.host);
    if (!card) return;
    let room = false;
    try { room = pandaRoom({ card, pill: boxOf(o.pill()), hit: o.hit }); } catch { /* in doubt it stays behind the card */ }
    const next = room ? "1" : "0";
    if (el.dataset.room === next) return;
    // hidden or shown again: a nod that already played must not play again with the rise
    stop("beat");
    put("beat", "");
    put("room", next);
  };
  const book = () => {
    if (booked || !alive) return;
    booked = true;
    const raf: (cb: () => void) => unknown = typeof requestAnimationFrame === "function" ? (cb) => requestAnimationFrame(cb) : (cb) => wait(cb, 16);
    raf(place);
  };

  // ── when to look again: only after the page did something (passive, never in its way), with the pill's delays ──
  const offs: (() => void)[] = [];
  const on = (target: EventTarget | null | undefined, type: string, fn: () => void, capture: boolean) => {
    if (!target) return;
    const h = () => { try { fn(); } catch { /* never in the page's way */ } };
    const opts: AddEventListenerOptions = { capture, passive: true };
    try {
      target.addEventListener(type, h, opts);
      offs.push(() => target.removeEventListener(type, h, opts));
    } catch { /* no events here: it looks when the card moves and at each nod */ }
  };
  const lookLater = (ms: number) => once(`look${ms}`, ms, book);
  on(o.win ?? (typeof window !== "undefined" ? window : undefined), "resize", () => lookLater(PANDA.look.resize), false);
  on(doc, "scroll", () => lookLater(PANDA.look.settle), true);
  on(doc, "click", () => { for (const ms of PANDA.look.recheck) lookLater(ms); }, true);
  // the pill moved, hid or showed the card (its inline style), or the card changed its height (under a bottom spot its top edge moves)
  try {
    if (typeof MutationObserver === "function") { const mo = new MutationObserver(book); mo.observe(o.host, { attributes: true, attributeFilter: ["style"] }); offs.push(() => mo.disconnect()); }
    if (typeof ResizeObserver === "function") { const ro = new ResizeObserver(book); ro.observe(o.host); offs.push(() => ro.disconnect()); }
  } catch { /* without observers it looks after scrolls, resizes, clicks and nods */ }
  book();

  // ── what it shows ──
  /** what the panda shows now · the post that came into view and waits PANDA.holdMs · when it last nodded */
  let shown: PandaView | undefined;
  let coming: PandaView | undefined;
  let lastNod: number | undefined;
  const show = (v: PandaView, nod: boolean) => {
    put("level", v.level);
    put("pose", poseOf(v.level));
    shown = v;
    if (!nod) return;
    put("beat", "nod");
    lastNod = now();
    once("beat", PANDA.beatMs, () => put("beat", ""));
    book();
  };
  return {
    host: o.host,
    el,
    update(v) {
      // the reader's own press (the card opened or folded) shows at once
      put("open", v.open ? "1" : "0");
      // the first look: at once, the rise plays, no nod
      if (!shown) { show(v, false); return; }
      // the post on show: a new level shows at once (analysing -> done); a post that was coming is dropped
      if (v.id === shown.id) { coming = undefined; stop("hold"); show(v, false); return; }
      // the post that is coming: its newer state, the same wait
      if (coming && coming.id === v.id) { coming = v; return; }
      // another post: it must stay in view PANDA.holdMs (a fast scroll writes nothing)
      coming = v;
      once("hold", PANDA.holdMs, () => {
        const n = coming;
        coming = undefined;
        if (n) show(n, beatFor(shown, n, now(), lastNod));
      });
    },
    destroy() {
      alive = false;
      for (const cancel of timers.values()) cancel();
      timers.clear();
      for (const off of offs.splice(0)) off();
      style.remove();
      el.remove();
    },
  };
}
