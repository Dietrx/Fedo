/**
 * The hover tip of a mark (Contra round 2): what kind of mark this is, what the wording does to the reader, and that it can be wrong.
 *
 * Highlights have no element and no events, so the tip is found by a hit test: ONE passive `pointermove` listener on `document`,
 * only while at least one mark is registered, one test per animation frame. Nothing here calls `preventDefault`, and there is no
 * click or touch listener on page text: a click on marked text still opens the post. The tip is a visual aid for pointer users;
 * touch, keyboard and screen-reader users get the same information in the panel of the post (it lists the same quotes).
 *
 * The tip is ONE `<fedo-tip>` host with a shadow root inside `<fedo-layer>`: outside every post, `pointer-events: none`, and
 * `position: absolute` in the layer's own coordinates (the layer host has `contain: layout`, which makes it the containing block
 * also of `position: fixed` children: a fixed tip would sit off by the scroll offset on every scrolled page).
 */
import { signalEffect, type SignalKey } from "@contracts";
import { t, techniqueLabel, type Lang } from "./i18n";
import { getLayer } from "./layer";
import { hitTest, rectAt, verify, type MarkKind, type Placed } from "./mark";
import { hostIsDark, resolveTheme, themeCss, type ThemeId } from "./theme";

const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ── what the tip says ────────────────────────────────────────────────────────────────────────────────

export interface TipBlock {
  kind: MarkKind;
  /** the technique; missing for the claim sentence and for advertising evidence */
  key?: SignalKey;
  /** rules = a word list matched these words · model = an AI model pointed at them (an estimate) */
  provider: "rules" | "model";
  /** the thin line: a whole sentence was rated, the exact words are not known */
  thin?: boolean;
  /** a technique below the display line */
  weak?: boolean;
  /** shown instead of the technique's name (advertising: the name of the advertising notice) */
  label?: string;
  /** claim only: a `factual_claim` cue (a number, "studies show") lies inside the marked sentence */
  cue?: boolean;
}

/**
 * Up to two blocks (a wording mark inside a claim sentence: wording first). Per block: kind · technique, what it does to the
 * reader, and the note that says where the mark comes from and that it can be wrong. Every text is escaped.
 */
export function tipHtml(blocks: readonly TipBlock[], o: { lang: Lang; factCheck: boolean }): string {
  const { lang } = o;
  return blocks.slice(0, 2).map((b) => {
    const name = b.label ?? (b.key ? techniqueLabel(b.key, lang) : undefined);
    const title = [b.weak ? t(lang, "weak.title") : undefined, t(lang, `mark.${b.kind}` as const), name].filter(Boolean).join(" · ");
    const effect = b.kind === "claim"
      ? (b.cue ? signalEffect("factual_claim", lang) : undefined) ?? t(lang, "mark.claim.plain")
      : signalEffect(b.key ?? "commercial_persuasion", lang);
    const lines = [
      `<div class="h">${esc(title)}</div>`,
      effect ? `<div class="fx">${esc(effect)}</div>` : "",
      b.thin ? `<div class="fx">${esc(t(lang, "mark.sentence"))}</div>` : "",
      b.kind === "claim" && o.factCheck ? `<div class="fx">${esc(t(lang, "mark.claim.how"))}</div>` : "",
      `<div class="n">${esc(t(lang, b.provider === "model" ? "mark.note.model" : "mark.note"))}</div>`,
    ];
    return `<div class="b" data-kind="${b.kind}">${lines.join("")}</div>`;
  }).join("");
}

// ── the element ──────────────────────────────────────────────────────────────────────────────────────

export interface Tip { show(at: DOMRect, html: string): void; hide(): void; destroy(): void }

const TIP_CSS = `${themeCss(":host")}
.tip{box-sizing:border-box;max-width:300px;padding:8px 10px;border-radius:var(--radius-sm);border:1px solid var(--hairline);background:var(--surface);color:var(--ink);box-shadow:var(--shadow-card);font:12px/1.4 var(--font-sans);text-align:left;letter-spacing:normal;text-transform:none;white-space:normal}
.b+.b{margin-top:8px;padding-top:8px;border-top:1px solid var(--hairline)}
.h{font-weight:600}
.fx{margin-top:2px}
.n{margin-top:4px;color:var(--ink-muted)}`;
/** distance between the mark's line and the tip, and between the tip and the edge of the window */
const GAP = 6;
const EDGE = 4;
/** `width: max-content`: the layer host is 0 px wide, so an absolutely positioned child would shrink to its longest word */
const BASE = "position:absolute!important;z-index:10!important;pointer-events:none!important;margin:0!important;width:max-content!important;max-width:300px!important;";
const HIDDEN = `${BASE}display:none!important;left:0!important;top:0!important;`;

/** The theme our other hosts in the layer show (they carry `data-theme`); none there yet → the reader's default: follow the page. */
function readerTheme(layerHost: HTMLElement, colorBlind: boolean): ThemeId {
  try {
    for (let c = layerHost.firstElementChild; c; c = c.nextElementSibling) {
      const th = c.getAttribute("data-theme");
      if (th && c.tagName.toUpperCase() !== "FEDO-TIP") return th as ThemeId;
    }
  } catch { /* no layer children */ }
  return resolveTheme("system", colorBlind, hostIsDark());
}
const frame = (cb: () => void) => { if (typeof requestAnimationFrame === "function") requestAnimationFrame(cb); else cb(); };

/**
 * ONE `<fedo-tip>` host with a shadow root, appended to `getLayer().host`, `position: absolute`, `pointer-events: none`.
 * Its theme is the reader's (our own surface), not the page's brightness; `colorBlind` only matters while no other host of ours is in the layer.
 */
export function createTip(o: { colorBlind?: () => boolean } = {}): Tip {
  const host = document.createElement("fedo-tip");
  host.setAttribute("style", HIDDEN);
  host.setAttribute("aria-hidden", "true"); // the panel is the accessible form of the same information
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `<style>${TIP_CSS}</style><div class="tip" role="tooltip"></div>`;
  const box = shadow.querySelector(".tip") as HTMLElement;
  let dead = false;
  try { getLayer().host.appendChild(host); } catch { /* no document yet: show() appends it */ }

  function place(at: DOMRect, html: string, again: boolean): void {
    if (dead) return;
    const layer = getLayer();
    const lh = layer.host;
    if (!lh.parentNode) {
      // the page removed the layer: the layer puts itself back with its next sync; try once more after it
      if (again) return;
      layer.sync();
      frame(() => place(at, html, true));
      return;
    }
    if (host.parentNode !== lh) lh.appendChild(host);
    host.setAttribute("data-theme", readerTheme(lh, !!o.colorBlind?.()));
    box.innerHTML = html;
    host.setAttribute("style", `${BASE}display:block!important;visibility:hidden!important;left:0!important;top:0!important;`);
    // reads: the layer's origin (the same rule as every box in the layer) and our own size
    const origin = lh.getBoundingClientRect();
    const me = host.getBoundingClientRect();
    const w = me.width || 0, h = me.height || 0;
    const vw = (typeof window !== "undefined" && window.innerWidth) || document.documentElement.clientWidth || 0;
    const vh = (typeof window !== "undefined" && window.innerHeight) || document.documentElement.clientHeight || 0;
    // everything below is in the layer host's coordinates; the window's edges there are -origin.left, -origin.top, vw - origin.left, vh - origin.top
    let left = at.left - origin.left;
    if (vw) left = Math.min(left, vw - origin.left - w - EDGE);
    left = Math.max(left, -origin.left + EDGE);
    let top = at.top - origin.top - h - GAP; // above the line
    if (top < -origin.top + EDGE) top = at.bottom - origin.top + GAP; // no room: below it
    if (vh) top = Math.min(top, Math.max(-origin.top + EDGE, vh - origin.top - h - EDGE));
    host.setAttribute("style", `${BASE}display:block!important;left:${Math.round(left)}px!important;top:${Math.round(top)}px!important;`);
  }

  return {
    show(at, html) { try { place(at, html, false); } catch { /* no layout: no tip */ } },
    hide() {
      if (dead) return;
      box.innerHTML = "";
      host.setAttribute("style", HIDDEN);
    },
    destroy() {
      dead = true;
      box.innerHTML = "";
      host.remove();
    },
  };
}

// ── when it shows ────────────────────────────────────────────────────────────────────────────────────

export interface Hover {
  /** the marks that are registered right now; an empty list takes the listeners off the page */
  set(placed: readonly Placed[]): void;
  destroy(): void;
}
export interface HoverOptions {
  /** the tip's content for the mark under the pointer (`second` = the claim sentence a wording mark lies in); undefined = no tip */
  html(first: Placed, second: Placed | undefined): string | undefined;
  /** default: one `createTip()`, made when the first tip is due */
  tip?: () => Tip;
}
/**
 * The pointer rests this long on the same mark before the tip shows. Long enough that a pointer passing over marked words while
 * the reader reads (or moves to a link) shows nothing; a tip up to five lines high over the text is for a reader who stops.
 */
export const TIP_DWELL_MS = 600;

/**
 * Drives the tip. Listeners exist only while at least one mark is registered: `pointermove` (passive, one hit test per animation
 * frame), `scroll`, `keydown` (Escape), `pointerout` (the pointer left the window) and `pointerdown` (passive, capture: a press
 * starts a click or a text selection, and no tip shows or stays during it). Never `preventDefault`, never `stopPropagation`.
 */
export function createHover(o: HoverOptions): Hover {
  let placed: readonly Placed[] = [];
  let on = false;
  let tip: Tip | undefined;
  let x = 0, y = 0;
  let target: EventTarget | null = null;
  let queued = false;
  let current: Placed | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let shown = false;
  /** a button is held (a click or a text selection is under way): no tip until the pointer moves without one */
  let held = false;

  function calm() {
    if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    if (shown) { tip?.hide(); shown = false; }
  }
  function leave() { current = undefined; calm(); }
  function reveal(hit: Placed) {
    timer = undefined;
    if (current !== hit || !placed.includes(hit)) return;
    // a tip must never describe words that changed under it
    if (!hit.ranges.length || !hit.ranges.every((r) => verify(r, hit.quote, hit.root))) return;
    const at = rectAt(hit, x, y);
    if (!at) return;
    const second = hit.kind === "wording" ? hitTest(x, y, target, placed.filter((p) => p.kind === "claim" && p.owner === hit.owner)) : undefined;
    const html = o.html(hit, second);
    if (!html) return;
    tip ??= (o.tip ?? createTip)();
    tip.show(at, html);
    shown = true;
  }
  function test() {
    queued = false;
    const hit = on && !held ? hitTest(x, y, target, placed) : undefined;
    if (hit === current) return;
    calm();
    current = hit;
    if (hit) timer = setTimeout(() => { try { reveal(hit); } catch { /* no tip */ } }, TIP_DWELL_MS);
  }
  const onMove = (ev: Event) => {
    const p = ev as PointerEvent;
    // a button is held: the reader drags (selects text). No tip until the press is over.
    held = !!p.buttons;
    if (held) { leave(); return; }
    x = p.clientX; y = p.clientY; target = p.target;
    if (queued) return;
    queued = true;
    frame(test);
  };
  const onScroll = () => leave();
  const onKey = (ev: Event) => { if ((ev as KeyboardEvent).key === "Escape") leave(); };
  const onOut = (ev: Event) => { if (!(ev as PointerEvent).relatedTarget) leave(); };
  const onDown = () => { held = true; leave(); };
  const PASSIVE = { passive: true } as const;
  const CAPTURE = { passive: true, capture: true } as const;
  function attach() {
    on = true;
    document.addEventListener("pointermove", onMove, PASSIVE);
    document.addEventListener("scroll", onScroll, CAPTURE);
    document.addEventListener("keydown", onKey, CAPTURE);
    document.addEventListener("pointerout", onOut, PASSIVE);
    document.addEventListener("pointerdown", onDown, CAPTURE);
  }
  function detach() {
    on = false;
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("scroll", onScroll, true);
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerout", onOut);
    document.removeEventListener("pointerdown", onDown, true);
  }

  return {
    set(next) {
      placed = next;
      try {
        if (next.length && !on) attach();
        else if (!next.length && on) detach();
      } catch { /* no document */ }
      if (current && !next.includes(current)) leave(); // the mark's ranges were removed
    },
    destroy() {
      placed = [];
      leave();
      try { if (on) detach(); } catch { /* no document */ }
      tip?.destroy();
      tip = undefined;
    },
  };
}
