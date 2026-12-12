/**
 * Contra at the top right: ONE small fixed pill, "Contra ● 2 ˅", that shows the resting chip of the post in view (layout "strip").
 * A press pins the Contra card (the hud card of ui/index.ts) right under it; this file only says WHERE that card sits (`follow`).
 * ui/index.ts decides what the pill shows and when the card exists; this file draws the pill and keeps the card in its place.
 *
 * R1, the one rule: the page is never changed and nothing is taken from it. No click, key or scroll of the page is cancelled or
 * kept from the page; every listener on the page is passive. Only our own host keeps its own presses to itself (like <fedo-hud>).
 * Nothing moves by itself: no animation loop, no timer that runs forever; the chevron turns once when the card opens or closes.
 *
 * Where it sits and when it hides (`chooseSpot`, `avoids`, `hideReason`): it moves below the page's fields and the controls of
 * its header, nav and small fixed or sticky bars (ordinary content links never move it), and it steps aside in fullscreen,
 * under a visible dialog of the page, under a fixed layer over most of the window, in windows under 500 px, and where no free
 * place is left (it never lies on the page's controls). It stays hidden until its first look, one task after it is made. It
 * looks only after the page did something: a resize, the end of a scroll, a click, Enter/Escape/Space, fullscreen, the back button.
 *
 * Why a child of <body> and not a box in the page layer (ui/layer.ts): the layer's host has `contain: layout`, which turns
 * `position: fixed` inside it into "fixed to the layer". The pill and the card are fixed to the window, so both are direct
 * children of <body>, like the other fixed panels.
 */
import { OVERLAY_CSS } from "./styles";
import { GROUPS, type ThemeId } from "./theme";
import { t, type Lang } from "./i18n";
import { esc } from "./html";

/**
 * The pill's place and size (px). top / right: the first spot it tries; start: where it sits, hidden, until it has looked at
 * the page once (64 = already below X's 53 px search bar); gap: between the pill and the card under it; height: the pill's height when
 * it cannot be measured (no layout engine).
 * Placement: bottom: the bottom-right spot; step: the room left under something it must not cover; tries: spots tried from the
 * top (never below a third of the window); probeW: the least width it measures for (the pill grows with its chip); bar: a fixed
 * or sticky bar up to this height counts as the page's own bar (its controls are kept free).
 * Hiding: minWidth: narrower windows get no pill; cover: a fixed layer over this share of the window hides it.
 * When it looks again (ms): settle after the last scroll; resizeMs after the last resize; recheck after a click (twice) or a key.
 */
export const TOP = {
  top: 12, start: 64, right: 16, gap: 6, height: 28,
  bottom: 16, step: 8, tries: 4, probeW: 140, minWidth: 500, bar: 160, cover: 0.6, settle: 400, resizeMs: 200, recheck: [250, 900],
} as const;

/** Where the pill sits: measured from the top or from the bottom of the window, always from its right edge. */
export interface Spot { top?: number; bottom?: number; right: number }
/** What the pill shows: the resting chip's html, its accessible name and the group that colours its dot. */
export interface TopView { html: string; label: string; group: string }
export interface TopPillOptions {
  /** a press on the pill (mouse, touch, Enter, Space) */
  onPress(): void;
  /** the keyboard chord (Alt+Shift+C) anywhere on the page, unless the reader is typing in a field */
  onChord?(): void;
  /** put the pill right before this element (the card), so Tab goes from the pill into the card */
  before?: Element;
  doc?: Document;
  win?: Window;
}
export interface TopPill {
  host: HTMLElement;
  root: ShadowRoot;
  /** the pill's place now */
  spot: Spot;
  /**
   * why the pill is hidden right now (undefined = shown); the card under it hides with it. A HideReason, or "start" (not looked
   * at the page yet) or "nofree" (no free place without the page's fields and controls).
   */
  hidden?: string;
  /** What the pill shows. Writes nothing when nothing changed; reads no layout. */
  update(s: { view?: TopView; pinned: boolean; lang: Lang; theme: ThemeId }): void;
  /** The card under the pill (undefined = none): its inline place follows the pill's. */
  follow(card?: HTMLElement): void;
  /** Look at the page again: hide or show the pill, choose its spot, and put the card under it (hidden with the pill). */
  refresh(): void;
  /** The keyboard to the pill, without scrolling the page. */
  focus(): void;
  destroy(): void;
}

/** index.ts's CHEVRON (an up chevron): the pill turns it down while the card is not pinned. */
const CHEV = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 10l4.5-4.5 4.5 4.5"/></svg>`;

/** The pill: one quiet line of text, the chip's dot and number as under the post, no motion except the chevron's one turn. */
export const TOP_PILL_CSS = /* css */ `
  :host(.ctop) { position: fixed; top: 64px; right: 16px; z-index: 2147483000; margin: 0; animation: none; display: block; }
  .lp { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 8px; height: 28px; max-width: 260px; padding: 0 10px 0 12px; border-radius: var(--radius-pill); background: var(--surface); color: var(--ink); border: 1px solid var(--hairline); box-shadow: 0 1px 3px rgba(0,0,0,.22); font: 700 13px/16px var(--font-sans); white-space: nowrap; cursor: pointer; }
  .lp:hover { border-color: var(--ink-muted); }
  .lp:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .lp[aria-expanded="true"] { border-color: var(--ink); }
  .ls { display: inline-flex; align-items: center; gap: 5px; min-width: 0; overflow: hidden; font: 500 13px/14px var(--font-sans); color: var(--ink-muted); }
  .ls .lw { font-weight: 600; color: var(--ink); }
  .lp .glyph { flex: none; margin: 0; font-size: 10px; line-height: 14px; }
  .lp .qd.busy { animation: none; opacity: .45; }
  .lc svg { display: block; width: 12px; height: 12px; transition: transform .15s ease; }
  .lp[aria-expanded="false"] .lc svg { transform: rotate(180deg); }
  @media (prefers-reduced-motion: reduce) { .lc svg { transition: none; } }
  @media (pointer: coarse) { .lp { height: 36px; padding: 0 14px; } }
  ${[...GROUPS, "other" as const].map((g) => `.lp[data-group="${g}"] .qd.on { background: var(--cat-${g}); } .lp[data-group="${g}"] .glyph { color: var(--cat-${g}-ink); }`).join("\n  ")}
`;

/** The card under the pill (pin mode only): the one-time line. Added to the card's own style tag by ui/index.ts. */
export const TOP_CARD_CSS = /* css */ `
  .hud .toptip { display: flex; align-items: flex-start; gap: var(--space-2); margin: var(--space-2) var(--space-4) 0; padding: 8px 10px; border-radius: var(--radius-sm); background: var(--surface-sunken); font: 400 12px/17px var(--font-sans); color: var(--ink); }
  .hud .toptip p { margin: 0; flex: 1; }
  .hud .toptip .btn { background: var(--surface); color: var(--ink); border: 1px solid var(--hairline); }
  .hud .toptip .btn:hover { background: var(--action); color: var(--on-action); }
`;

/** The one-time line in the card the first time it is pinned, with its "Got it" button (`[data-tip-ok]`). */
export const tipHtml = (lang: Lang): string =>
  `<div class="toptip" role="note"><p>${esc(t(lang, "top.tip"))}</p><button type="button" class="btn small ghost" data-tip-ok>${esc(t(lang, "top.tip.ok"))}</button></div>`;

/** Alt+Shift+C: no Ctrl or Meta, not a held key. Matched on the key's place (`code`), so it works on every keyboard layout. */
export function isChord(ev: Pick<KeyboardEvent, "altKey" | "shiftKey" | "ctrlKey" | "metaKey" | "code" | "key" | "repeat">): boolean {
  return ev.altKey && ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.repeat && (ev.code === "KeyC" || (!ev.code && (ev.key ?? "").toLowerCase() === "c"));
}

/** Is the reader typing in a field of the page (input, textarea, select, contenteditable)? Then the chord is theirs. */
export function typing(doc: Document): boolean {
  try {
    let a: Element | null | undefined = doc.activeElement;
    // a field inside a web component: the document only knows the component's host (open shadow roots only)
    for (let i = 0; i < 20 && a?.shadowRoot?.activeElement; i++) a = a.shadowRoot.activeElement;
    if (!a) return false;
    return a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT" || (a as HTMLElement).isContentEditable === true;
  } catch {
    return false;
  }
}

// ── where the pill sits and when it hides: everything is read from the page, nothing is written to it ──

/** A box in window coordinates (px). */
export interface Box { left: number; top: number; right: number; bottom: number }
/** Can the pill sit on this box? undefined = free; else the lowest bottom edge of what it must not cover there. */
export type Probe = (b: Box) => number | undefined;

/** The pill's box at a spot: anchored at the right; a top spot is measured from the window's top, a bottom spot from its bottom. */
export const rectOf = (s: Spot, w: number, h: number, vw: number, vh: number): Box => {
  const right = vw - s.right;
  const top = s.top !== undefined ? s.top : vh - (s.bottom ?? 0) - h;
  return { left: right - w, top, right, bottom: top + h };
};

/**
 * Where the pill goes. Top 12 whenever it is free (so the pill goes back up once what pushed it down is gone). Else a current
 * spot that is still free stays (no jumping between lower spots). Else from top 12 down: below what is in the way plus 8 px, at
 * most 4 tries and never lower than a third of the window. Else bottom right; if even that is taken, bottom right with
 * `fallback` set (refresh() then hides the pill rather than cover the page's own controls).
 */
export function chooseSpot({ vw, vh, w, h, current, probe }: { vw: number; vh: number; w: number; h: number; current?: Spot; probe: Probe }): { spot: Spot; fallback: boolean } {
  const free = (s: Spot) => probe(rectOf(s, w, h, vw, vh)) === undefined;
  let top: number = TOP.top;
  for (let i = 0; i < TOP.tries; i++) {
    const below = probe(rectOf({ top, right: TOP.right }, w, h, vw, vh));
    if (below === undefined) return { spot: { top, right: TOP.right }, fallback: false };
    // top 12 is taken: a current spot that is still free stays
    if (i === 0 && current && free(current)) return { spot: current, fallback: false };
    const next = Math.ceil(below) + TOP.step;
    // no progress (what is in the way ends above this spot), or the next spot would be too low: stop going down
    if (!Number.isFinite(next) || next <= top || next + h > vh / 3) break;
    top = next;
  }
  const low: Spot = { bottom: TOP.bottom, right: TOP.right };
  return { spot: low, fallback: !free(low) };
}

/** A field of the page (the reader types there): the pill never sits on one. */
export const FIELD = 'input:not([type="hidden"]),textarea,select,[contenteditable=""],[contenteditable="true"],[role="searchbox"],[role="textbox"],[role="combobox"],[role="search"]';
/** Something the reader presses. Kept free only inside the page's own bars (BARS, or a fixed or sticky bar up to TOP.bar high). */
export const CONTROL = 'a[href],button,summary,label,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="switch"],[role="checkbox"]';
/** The page's header, navigation, toolbars, tab lists and dialogs. */
export const BARS = 'header,nav,[role="banner"],[role="navigation"],[role="toolbar"],[role="tablist"],[role="dialog"]';
/** How the page's layout is read (getComputedStyle and getBoundingClientRect in the browser; a stand-in in tests). */
export interface Look { position(el: Element): string; height(el: Element): number }

/** our own hosts (<fedo-top>, <fedo-hud>, …): never something to avoid, never a page layer */
const ours = (el: Element): boolean => (el.tagName ?? "").toUpperCase().startsWith("FEDO-");

/**
 * What the pill must not cover at a point of the page, starting from the element there: a field; a control in the page's
 * header, nav, toolbar, tab list or dialog; a control in a fixed or sticky bar up to TOP.bar high (the walk starts at the
 * control itself). Ordinary content links, also in a tall fixed or sticky column, are not in the way: undefined.
 */
export function avoids(hit: Element, look: Look): Element | undefined {
  try {
    const field = hit.closest(FIELD);
    if (field) return field;
    const control = hit.closest(CONTROL);
    if (!control) return undefined;
    if (control.closest(BARS)) return control;
    let el: Element | null = control;
    for (let i = 0; i < 20 && el; i++, el = el.parentElement) {
      const pos = look.position(el);
      if ((pos === "fixed" || pos === "sticky") && look.height(el) <= TOP.bar) return control;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * Is this box free? Five points (each corner 3 px inside, and the centre); at each, the page's element there (our own hosts
 * skipped) is asked `avoids`. Returns the lowest bottom edge of what is in the way, or undefined (free). A browser without
 * `elementsFromPoint` finds everything free.
 */
export function probeBox(doc: Document, box: Box, look: Look): number | undefined {
  if (typeof doc.elementsFromPoint !== "function") return undefined;
  const x = [box.left + 3, box.right - 3], y = [box.top + 3, box.bottom - 3];
  const points: [number, number][] = [[x[0]!, y[0]!], [x[1]!, y[0]!], [x[0]!, y[1]!], [x[1]!, y[1]!], [(box.left + box.right) / 2, (box.top + box.bottom) / 2]];
  let low: number | undefined;
  for (const [px, py] of points) {
    try {
      const hit = doc.elementsFromPoint(px, py).find((el) => !ours(el));
      const hard = hit ? avoids(hit, look) : undefined;
      if (!hard) continue;
      const b = hard.getBoundingClientRect().bottom;
      if (Number.isFinite(b) && (low === undefined || b > low)) low = b;
    } catch { /* a point that cannot be read counts as free */ }
  }
  return low;
}

/** Why the pill (and the card under it) is hidden right now. */
export type HideReason = "fullscreen" | "narrow" | "modal" | "cover";

/**
 * Should the pill step aside? "fullscreen": a video or page in fullscreen. "narrow": a window under TOP.minWidth (phones: the
 * chips under the posts stay). "modal": a visible dialog of the page (`dialog[open]`, `[aria-modal="true"]`; a box that cannot
 * be measured counts as visible). "cover": a fixed layer at the window's centre that covers at least TOP.cover of the window (a
 * photo viewer, a cookie wall). undefined = shown. Reads only; a rule that throws does not hide.
 */
export function hideReason(doc: Document, win: Window, look: Look): HideReason | undefined {
  const safe = <T>(f: () => T): T | undefined => { try { return f(); } catch { return undefined; } };
  const fs = doc as Document & { webkitFullscreenElement?: Element | null };
  if (safe(() => fs.fullscreenElement || fs.webkitFullscreenElement)) return "fullscreen";
  const vw = safe(() => win.innerWidth || doc.documentElement.clientWidth || 0) ?? 0;
  const vh = safe(() => win.innerHeight || doc.documentElement.clientHeight || 0) ?? 0;
  if (vw > 0 && vw < TOP.minWidth) return "narrow";
  const modal = safe(() => [...doc.querySelectorAll('dialog[open], [aria-modal="true"]')].some((el) => {
    if (ours(el)) return false;
    try { const r = el.getBoundingClientRect(); return r.width * r.height > 0; } catch { return true; }
  }));
  if (modal) return "modal";
  const cover = safe(() => {
    if (typeof doc.elementsFromPoint !== "function" || vw <= 0 || vh <= 0) return false;
    let el: Element | null | undefined = doc.elementsFromPoint(vw / 2, vh / 2).find((e) => !ours(e));
    for (let i = 0; i < 20 && el; i++, el = el.parentElement) {
      if (look.position(el) !== "fixed") continue;
      const r = el.getBoundingClientRect();
      if (r.width * r.height >= TOP.cover * vw * vh) return true;
    }
    return false;
  });
  return cover ? "cover" : undefined;
}

/** Make the pill: a child of <body> (right before `before`, the card, when that is in the document), at its start spot. */
export function createTopPill(o: TopPillOptions): TopPill {
  const doc = o.doc ?? document;
  const host = doc.createElement("fedo-top");
  host.className = "ctop";
  if (o.before?.isConnected && o.before.ownerDocument === doc) o.before.before(host);
  else doc.body.appendChild(host);
  // our own presses stay with us (the page under the pill never sees them); nothing of the page is touched
  for (const ev of ["click", "mousedown", "pointerdown", "touchstart", "wheel"]) host.addEventListener(ev, (x) => x.stopPropagation());
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>${OVERLAY_CSS}${TOP_PILL_CSS}</style><button class="lp" type="button" data-pill aria-expanded="false" aria-keyshortcuts="Alt+Shift+C"><span class="lb">Contra</span><span class="ls"></span><span class="lc" aria-hidden="true">${CHEV}</span></button>`;
  const button = root.querySelector<HTMLElement>("[data-pill]")!;
  const slot = root.querySelector<HTMLElement>(".ls")!;
  button.addEventListener("click", () => o.onPress());
  // the start spot, written inline (refresh() looks at the page one task later and moves it from here). Hidden until then, so
  // the pill (and a card under it) never shows for a frame at this spot, or over a dialog or fullscreen that is already open
  host.style.top = `${TOP.start}px`;
  host.style.right = `${TOP.right}px`;
  host.dataset.spot = `top:${TOP.start}`;
  host.style.display = "none";
  host.dataset.hide = "start";

  /** what the pill shows now (`update` writes only when this changes) and the card it carries */
  let sig: string | undefined;
  let card: HTMLElement | undefined;
  /** one inline property of the pill or the card, written only when its value changes */
  const put = (el: HTMLElement, prop: "top" | "bottom" | "right" | "display", value: string) => { if (el.style[prop] !== value) el.style[prop] = value; };
  const win = o.win ?? window;
  /** the page's layout, read only */
  const look: Look = { position: (el) => win.getComputedStyle(el).position, height: (el) => el.getBoundingClientRect().height };
  /** the start spot is not a chosen one: the first look starts from the top (TOP.top) */
  let chosen = false;
  /** "no free place" is said once per pill */
  let warned = false;

  /**
   * Choose the pill's spot (only while it is shown) and write it inline where it changed. true = no free place: the spot is left
   * as it was and refresh() hides the pill (it never lies on the page's fields or controls).
   */
  const place = (): boolean => {
    let w = 0, h = 0;
    try { const r = button.getBoundingClientRect(); w = r.width; h = r.height; } catch { /* no layout */ }
    const vw = win.innerWidth || doc.documentElement.clientWidth || 0;
    const vh = win.innerHeight || doc.documentElement.clientHeight || 0;
    const { spot, fallback } = chooseSpot({ vw, vh, w: Math.max(w || 0, TOP.probeW), h: h || TOP.height, current: chosen ? pill.spot : undefined, probe: (b) => probeBox(doc, b, look) });
    chosen = true;
    if (fallback) {
      if (!warned) {
        warned = true;
        try { console.debug("[fedo:ui] top pill: no free place, hidden until the next look"); } catch { /* no console */ }
      }
      return true;
    }
    pill.spot = spot;
    if (spot.top !== undefined) { put(host, "top", `${spot.top}px`); put(host, "bottom", "auto"); }
    else { put(host, "bottom", `${spot.bottom ?? TOP.bottom}px`); put(host, "top", "auto"); }
    put(host, "right", `${spot.right}px`);
    const where = spot.top !== undefined ? `top:${spot.top}` : `bottom:${spot.bottom ?? TOP.bottom}`;
    if (host.dataset.spot !== where) host.dataset.spot = where;
    return false;
  };

  /** One-shot looks, one per delay: a new event of the same kind moves its look later (after the last scroll, resize, click). */
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  const later = (ms: number) => {
    const old = timers.get(ms);
    if (old !== undefined) clearTimeout(old);
    timers.set(ms, setTimeout(() => { timers.delete(ms); try { pill.refresh(); } catch { /* the pill stays as it is */ } }, ms));
  };
  /** The page's events we listen to: all passive, each body in try/catch; nothing is cancelled or kept from the page. */
  const offs: (() => void)[] = [];
  const on = (target: EventTarget, type: string, fn: (ev: Event) => void, opts: AddEventListenerOptions) => {
    const h = (ev: Event) => { try { fn(ev); } catch { /* never in the page's way */ } };
    target.addEventListener(type, h, opts);
    offs.push(() => target.removeEventListener(type, h, opts));
  };

  const pill: TopPill = {
    host, root,
    spot: { top: TOP.start, right: TOP.right },
    hidden: "start",
    update({ view, pinned, lang, theme }) {
      const next = [view?.html ?? "", view?.label ?? "", view?.group ?? "", pinned, lang, theme].join("|");
      if (next === sig) return;
      sig = next;
      slot.innerHTML = view?.html ?? `<span class="qd none"></span>`;
      if (view?.group) button.setAttribute("data-group", view.group); else button.removeAttribute("data-group");
      button.setAttribute("aria-expanded", String(pinned));
      const ask = t(lang, pinned ? "top.pill.unpin" : "top.pill.pin");
      button.setAttribute("aria-label", view ? `${view.label}. ${ask}` : `Contra. ${t(lang, "hud.idle")} ${ask}`);
      button.setAttribute("title", t(lang, pinned ? "top.pill.unpin" : "top.pill.title"));
      host.dataset.theme = theme;
    },
    follow(next) {
      card = next;
      if (!card) return;
      // the one layout read: the pill's height (36 px on touch screens); no layout engine = its CSS height
      let pillH: number = TOP.height;
      try { pillH = button.getBoundingClientRect().height || TOP.height; } catch { /* no layout */ }
      const s = pill.spot;
      if (s.top !== undefined) { put(card, "top", `${s.top + pillH + TOP.gap}px`); put(card, "bottom", "auto"); }
      else { put(card, "bottom", `${(s.bottom ?? 0) + pillH + TOP.gap}px`); put(card, "top", "auto"); }
      put(card, "right", `${s.right}px`);
      put(card, "display", pill.hidden ? "none" : "");
    },
    refresh() {
      // a pill the page took away has nothing to look at (ui/index.ts makes a new one on its next render)
      if (!host.isConnected) return;
      let reason: string | undefined = hideReason(doc, win, look);
      if (!reason) {
        // shown before it is measured (a hidden box has no size); nothing is painted before this task ends
        put(host, "display", "");
        try { if (place()) reason = "nofree"; } catch { /* the spot stays */ }
      }
      pill.hidden = reason;
      if (host.dataset.hide !== (reason ?? "")) host.dataset.hide = reason ?? "";
      put(host, "display", reason ? "none" : "");
      // the card under the pill: its place, and hidden or shown with the pill
      pill.follow(card);
    },
    focus() {
      try { button.focus({ preventScroll: true }); } catch { /* a button that cannot take the focus */ }
    },
    destroy() {
      for (const off of offs.splice(0)) off();
      for (const id of timers.values()) clearTimeout(id);
      timers.clear();
      host.remove();
      card = undefined;
    },
  };

  // when to look again: only after the page did something (no timer that runs forever)
  on(win, "resize", () => later(TOP.resizeMs), { passive: true });
  on(doc, "scroll", () => later(TOP.settle), { capture: true, passive: true });
  on(doc, "fullscreenchange", () => pill.refresh(), { passive: true });
  on(doc, "webkitfullscreenchange", () => pill.refresh(), { passive: true });
  // a click opens photo viewers, dialogs and menus: look shortly after it, and once more when they have settled
  on(doc, "click", () => { for (const ms of TOP.recheck) later(ms); }, { capture: true, passive: true });
  on(win, "keydown", (ev) => {
    const k = ev as KeyboardEvent;
    // Alt+Shift+C: the keyboard to the pill and the card pinned (ui/index.ts); never while the reader types in a field
    if (isChord(k) && !typing(doc)) o.onChord?.();
    if (k.key === "Enter" || k.key === "Escape" || k.key === " ") later(TOP.recheck[0]);
  }, { passive: true });
  on(win, "popstate", () => later(TOP.recheck[0]), { passive: true });
  // the first look, one task after the pill was made
  later(0);
  return pill;
}
