/**
 * "Check for AI" on a picture: the small pill on the picture and its Details card. The view only; the glue decides on which
 * picture and when (extension/src/picture-hand.ts), and creates the view itself (it is not part of `createOverlay`).
 *
 * ONE `<fedo-picture>` host with an open shadow root inside `<fedo-layer>` (ui/layer.ts), as ui/tip.ts does it: absolutely
 * positioned in the layer's own coordinates (the layer has `contain: layout`), at the top centre of the picture, 10 px below its
 * top edge. Nothing is written to the picture or to any other page element, the page is never scrolled, nothing moves by itself
 * (the countdown changes one text node), and the view adds NO listener to the document or the window.
 *
 * Our clicks stay ours: the host stops click, mousedown, pointerdown, touchstart and wheel from bubbling on into the page (the
 * default of a wheel still scrolls the page as always). Only a click the browser reports as the reader's own starts a check.
 *
 * Keyboard and screen readers: "Check for AI" stays the same button while it counts down (`aria-disabled`, not `disabled`, so it
 * keeps the focus); a focus that is on OUR pill or card stays inside it when the content changes (on "Details" after a result, on
 * "Details" again when the card closes), never moved from the page and never scrolled to. The outcome is announced through one
 * status region that exists from the start and is only filled in.
 */
import type { PictureAnswer } from "@contracts";
import { CLOSE, esc } from "./html";
import { resolveLang, t, type Lang } from "./i18n";
import { getLayer } from "./layer";
import { PICTURE_SECONDS, answerLines, canRetry, failureText, headlineKey, lineText } from "./picture-lines";
import { loadPrefs, onStorageChange, type UiPrefs } from "./prefs";
import { hostIsDark, resolveTheme, themeCss, type ThemeId } from "./theme";

export type PictureViewState =
  | { phase: "ready" }
  | { phase: "running"; seconds: number }
  /** `postRead`: the post (or article) that owns the picture was read; only then does the card say "no label, no statement" */
  | { phase: "done"; answer: PictureAnswer; byAddress?: boolean; postRead?: boolean }
  | { phase: "failed"; why: NonNullable<PictureAnswer["why"]>; seconds?: number };

export interface PictureCheckView {
  /** the pill on this picture in this state; the same picture and a running state with another number changes only that number */
  show(target: HTMLElement, state: PictureViewState): void;
  /** follow the picture (scroll, resize, the viewer moved it): reads first, then one write */
  place(): void;
  /** nothing on screen, nothing current */
  hide(): void;
  readonly target: HTMLElement | undefined;
  /** the Details card is open */
  readonly open: boolean;
  closeCard(): void;
  /** is this node ours (the host or anything in its shadow root)? The glue ignores its own document listeners' events for these. */
  contains(node: unknown): boolean;
  destroy(): void;
}

export interface PictureCheckViewOptions {
  /** the reader pressed "Check for AI" or "Try again" (a trusted click only) */
  onCheck(): void;
  /** the reader pressed × on the pill */
  onDismiss(): void;
  /** fixed language / theme (tests, the playground); missing = the reader's prefs, followed while the view lives */
  lang?: Lang;
  theme?: ThemeId;
  /** is this click the reader's own? Default: the browser's `isTrusted` (tests pass their own) */
  trusted?: (ev: Event) => boolean;
}

const PC_CSS = `${themeCss(":host")}
.pc{position:relative;box-sizing:border-box;color:var(--ink);font:600 13px/18px var(--font-sans);text-align:left;letter-spacing:normal;text-transform:none;white-space:nowrap}
.pill{display:inline-flex;align-items:center;gap:2px;box-sizing:border-box;max-width:min(360px, calc(100vw - 16px));min-height:28px;padding:3px 4px 3px 10px;font:600 13px/18px var(--font-sans);background:var(--surface);color:var(--ink);border:1.5px solid var(--hairline);border-radius:var(--radius-pill);box-shadow:0 1px 4px rgba(0,0,0,.4)}
.pc[data-outcome="yes"] .pill{border:1.5px solid var(--cat-synthetic)}
.pc[data-outcome="probably"] .pill{border:1.5px dashed var(--cat-synthetic)}
.dot{display:inline-block;width:8px;height:8px;margin-right:6px;border-radius:50%;background:var(--cat-synthetic);vertical-align:1px}
:host([data-theme$="-cb"]) .dot{width:auto;height:auto;border-radius:0;background:none;color:var(--cat-synthetic-ink);font-size:9px}
:host([data-theme$="-cb"]) .dot::before{content:"■"}
.v{min-width:0;padding-right:6px;white-space:normal}
button{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;flex:none;min-height:22px;padding:0 6px;border-radius:var(--radius-pill);font:inherit;color:inherit;cursor:pointer}
button:hover:not([aria-disabled="true"]){background:var(--surface-sunken)}
button:focus-visible{outline:2px solid var(--focus);outline-offset:1px}
button[aria-disabled="true"]{cursor:default}
.go:first-child{margin:-3px 0 -3px -10px;min-height:28px;padding:3px 8px 3px 10px}
.go:only-child{margin-right:-4px;padding-right:12px}
.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.n{font-variant-numeric:tabular-nums}
.more{text-decoration:underline;text-underline-offset:2px}
.x,.cx{width:22px;padding:0}
.x svg,.cx svg{width:12px;height:12px}
.card{position:absolute;top:calc(100% + 6px);left:0;box-sizing:border-box;width:320px;max-width:calc(100vw - 16px);max-height:min(60vh, 420px);overflow:auto;overscroll-behavior:contain;padding:10px 12px;border-radius:var(--radius-md);background:var(--surface);color:var(--ink);border:1px solid var(--hairline);box-shadow:var(--shadow-card);font:12px/1.45 var(--font-sans);white-space:normal;cursor:auto}
.card[hidden]{display:none}
.hd{display:flex;align-items:flex-start;gap:8px}
.hd strong{flex:1;font-size:13px;font-weight:700;line-height:20px}
.l{margin:8px 0 0}
.l.fact{font-weight:600}
.note{margin:2px 0 0;color:var(--ink-muted)}
.foot{margin:10px 0 0;padding-top:8px;border-top:1px solid var(--hairline);color:var(--ink-muted)}`;

/** `width: max-content`: the layer host is 0 px wide, so an absolutely positioned child would shrink to its longest word */
const BASE = "position:absolute!important;z-index:11!important;margin:0!important;width:max-content!important;pointer-events:auto!important;";
const HIDDEN = `${BASE}display:none!important;left:0!important;top:0!important;`;
/** shown but not seen, so that our own size can be read before the one write of the position */
const MEASURE = `${BASE}display:block!important;visibility:hidden!important;left:0!important;top:0!important;`;
const at = (left: number, top: number) => `${BASE}display:block!important;left:${Math.round(left)}px!important;top:${Math.round(top)}px!important;`;
/** distance to the window's edges · the pill below the picture's top edge · the card's width · room beside the picture for the card */
const EDGE = 8;
const BELOW_TOP = 10;
const CARD_W = 320;
const BESIDE_ROOM = 340;

type Box = { left: number; top: number; width: number; height: number; right: number; bottom: number };
const NO_BOX: Box = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
function rectOf(el: Element): Box {
  const r = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : undefined;
  return r ? { left: r.left || 0, top: r.top || 0, width: r.width || 0, height: r.height || 0, right: r.right || 0, bottom: r.bottom || 0 } : NO_BOX;
}
const viewportWidth = () => (typeof window !== "undefined" && window.innerWidth) || document.documentElement?.clientWidth || 0;
const connected = (el: Node) => (typeof el.isConnected === "boolean" ? el.isConnected : !!el.ownerDocument?.documentElement?.contains(el));
/**
 * Is the empty space right of the picture the viewer's own backdrop? The first element at that point that is not ours must
 * CONTAIN the picture (a backdrop around it), not be other content of the page. Read-only.
 */
function backdropAt(x: number, y: number, target: Element): boolean {
  const doc = target.ownerDocument ?? document;
  if (typeof doc.elementsFromPoint !== "function") return false;
  for (const el of doc.elementsFromPoint(x, y)) {
    if (/^fedo-/i.test(el.tagName)) continue;
    return el !== target && el.contains(target);
  }
  return false;
}
const seconds = (n: unknown) => Math.max(0, Math.round(Number(n) || 0));
const outcomeOf = (s: PictureViewState): string =>
  s.phase === "done"
    ? ({ yes: "yes", probably: "probably", cannot_tell: "cannot", not_checked: "failed" } as const)[s.answer.outcome] ?? "failed"
    : s.phase;

export function createPictureCheckView(o: PictureCheckViewOptions): PictureCheckView {
  const host = document.createElement("fedo-picture");
  host.setAttribute("style", HIDDEN);
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `<style>${PC_CSS}</style><div class="pc" data-outcome="ready"><span class="sr" role="status"></span><div class="pill"></div><div class="card" id="card" role="dialog" hidden></div></div>`;
  const root = shadow.querySelector(".pc") as HTMLElement;
  /** the status region: there from the start and only filled in, so that a screen reader announces the outcome */
  const status = shadow.querySelector(".sr") as HTMLElement;
  const pill = shadow.querySelector(".pill") as HTMLElement;
  const card = shadow.querySelector(".card") as HTMLElement;

  // Our clicks, presses and wheel turns end at our host: the page's own handlers never see them (no click on the picture behind).
  for (const ev of ["click", "mousedown", "pointerdown", "touchstart", "wheel"]) host.addEventListener(ev, (x) => x.stopPropagation(), { passive: true });
  // A press on OUR host does not take the keyboard focus from the page: Esc and the arrow keys keep reaching X's picture viewer.
  // The only place where Contra stops a default, and it is our own element.
  host.addEventListener("mousedown", (e) => e.preventDefault());

  let dead = false;
  let target: HTMLElement | undefined;
  let state: PictureViewState | undefined;
  let open = false;
  /** the host has a box on screen (its last position was written) */
  let shown = false;
  const navLang = () => (typeof navigator !== "undefined" ? navigator.language : undefined);
  const pageDark = () => { try { return hostIsDark(); } catch { return false; } };
  let lang: Lang = o.lang ?? resolveLang("auto", navLang());
  let theme: ThemeId = o.theme ?? resolveTheme("system", false, pageDark());
  host.setAttribute("data-theme", theme);
  let unsubscribe: () => void = () => {};
  if (!o.lang || !o.theme) {
    const apply = (p: UiPrefs) => {
      if (dead) return;
      const nextLang = o.lang ?? resolveLang(p.lang, navLang());
      const nextTheme = o.theme ?? resolveTheme(p.theme, p.colorBlind, pageDark());
      if (nextLang === lang && nextTheme === theme) return;
      lang = nextLang;
      theme = nextTheme;
      host.setAttribute("data-theme", theme);
      if (state) { render(); place(); }
    };
    loadPrefs().then(apply, () => { /* no storage: the browser's language and the page's brightness */ });
    try { unsubscribe = onStorageChange((c) => { if (c.prefs) apply(c.prefs); }); } catch { /* no storage events */ }
  }

  // ── content ────────────────────────────────────────────────────────────────────────────────────
  const xButton = () => `<button class="x" type="button" aria-label="${esc(t(lang, "pc.dismiss"))}">${CLOSE}</button>`;
  function failedHtml(why: NonNullable<PictureAnswer["why"]>, secs?: number): string {
    const again = canRetry(why) ? `<button class="go" type="button">${esc(t(lang, "pc.again"))}</button>` : "";
    return `<span class="v">${esc(failureText(why, lang, secs ?? PICTURE_SECONDS))}</span>${again}${xButton()}`;
  }
  /** the countdown's content: the number is one text node of its own (`tick` changes only that) */
  function runningInner(n: number): string {
    const [before = "", after = ""] = t(lang, "pc.running").split("{n}");
    return `${esc(before)}<span class="n" aria-hidden="true">${n}</span>${esc(after)}`;
  }
  function pillHtml(s: PictureViewState): string {
    // × from the start: an offered pill the reader does not want goes away for this picture
    if (s.phase === "ready") return `<button class="go" type="button" aria-label="${esc(t(lang, "pc.check.aria"))}">${esc(t(lang, "pc.check"))}</button>${xButton()}`;
    if (s.phase === "running") {
      const n = seconds(s.seconds);
      return `<button class="go" type="button" aria-disabled="true" aria-busy="true" aria-label="${esc(t(lang, "pc.running.aria", { n }))}">${runningInner(n)}</button>`;
    }
    if (s.phase === "failed") return failedHtml(s.why, s.seconds);
    const key = headlineKey(s.answer);
    if (!key) return failedHtml(s.answer.why ?? "no-answer");
    const dot = s.answer.outcome === "yes" ? `<span class="dot" aria-hidden="true"></span>` : "";
    return `<span class="v">${dot}${esc(t(lang, key))}</span>`
      + `<button class="more" type="button" aria-expanded="false" aria-controls="card">${esc(t(lang, "pc.details"))}</button>${xButton()}`;
  }
  /** what the status region says: the outcome or the reason, nothing while offered or counting down */
  function spoken(s: PictureViewState): string {
    if (s.phase === "failed") return failureText(s.why, lang, s.seconds ?? PICTURE_SECONDS);
    if (s.phase !== "done") return "";
    const key = headlineKey(s.answer);
    return key ? t(lang, key) : failureText(s.answer.why ?? "no-answer", lang);
  }
  /** The card: the headline again, the lines of `answerLines`, and what was sent (only when a model looked). Every text escaped. */
  function cardHtml(a: PictureAnswer, byAddress: boolean, postRead: boolean): string {
    const key = headlineKey(a);
    if (!key) return "";
    const head = `<div class="hd"><strong>${esc(t(lang, key))}</strong><button class="cx" type="button" aria-label="${esc(t(lang, "pc.details.close"))}">${CLOSE}</button></div>`;
    const body = answerLines(a, lang, postRead ? "post" : "no-post").map((line) => {
      const r = lineText(line, lang);
      return `<p class="l ${line.tone}">${esc(r.text)}</p>${r.note ? `<p class="note">${esc(r.note)}</p>` : ""}`;
    }).join("");
    const looked = (Array.isArray(a.looks) ? a.looks : []).some((l) => !!l && l.result !== "no_answer");
    const foot = looked ? `<p class="foot">${esc(t(lang, byAddress ? "pc.foot.address" : "pc.foot"))}</p>` : "";
    return head + body + foot;
  }
  /** the card's hidden state and the Details button's `aria-expanded` follow `open` */
  function syncCard(): void {
    if (open && card.firstChild) card.removeAttribute("hidden");
    else {
      open = false;
      card.setAttribute("hidden", "");
      card.removeAttribute("style");
    }
    pill.querySelector(".more")?.setAttribute("aria-expanded", open ? "true" : "false");
  }
  /** the keyboard focus is on one of OUR elements inside `box` (a focus in the page is never ours to move) */
  function ownFocus(box: Element): boolean {
    try {
      const active = (shadow as ShadowRoot & { activeElement?: Element | null }).activeElement;
      return !!active && box.contains(active);
    } catch {
      return false;
    }
  }
  /** a focus that was on our pill or card stays on our pill: "Details", else "Try again" / the countdown, else × */
  function keepFocus(): void {
    const next = pill.querySelector<HTMLElement>(".more") ?? pill.querySelector<HTMLElement>(".go") ?? pill.querySelector<HTMLElement>(".x");
    try { next?.focus({ preventScroll: true }); } catch { /* no focus here */ }
  }
  function say(text: string): void {
    if (status.textContent !== text) status.textContent = text;
  }
  function render(): void {
    if (!state) return;
    const focused = ownFocus(root);
    root.setAttribute("data-outcome", outcomeOf(state));
    card.setAttribute("aria-label", t(lang, "pc.card.title"));
    pill.innerHTML = pillHtml(state);
    card.innerHTML = state.phase === "done" ? cardHtml(state.answer, !!state.byAddress, !!state.postRead) : "";
    syncCard();
    say(spoken(state));
    if (focused) keepFocus();
  }
  /** "Check for AI" → the countdown on the same picture: the SAME button (it keeps a keyboard focus), × goes, the text changes */
  function toRunning(n: number): void {
    const go = pill.querySelector(".go");
    if (!go) { render(); return; }
    pill.querySelector(".x")?.remove();
    root.setAttribute("data-outcome", "running");
    go.setAttribute("aria-disabled", "true");
    go.setAttribute("aria-busy", "true");
    go.setAttribute("aria-label", t(lang, "pc.running.aria", { n }));
    go.innerHTML = runningInner(n);
    say("");
  }
  /** a running state on the same picture: one text node and the button's label, nothing else */
  function tick(n: number): void {
    const span = pill.querySelector(".n");
    const text = String(n);
    const node = span?.firstChild;
    if (node && node.nodeType === 3) { if ((node as Text).data !== text) (node as Text).data = text; }
    else if (span) span.textContent = text;
    pill.querySelector(".go")?.setAttribute("aria-label", t(lang, "pc.running.aria", { n }));
  }

  // ── placement ──────────────────────────────────────────────────────────────────────────────────
  /** our host in the layer; the page removed the layer → it puts itself back (ui/layer.ts), our host goes back into it */
  function attach(): HTMLElement {
    const layer = getLayer();
    if (!connected(layer.host)) layer.sync();
    if (host.parentNode !== layer.host) layer.host.appendChild(host);
    return layer.host;
  }
  function conceal(): void {
    if (shown || host.getAttribute("style") !== HIDDEN) host.setAttribute("style", HIDDEN);
    shown = false;
  }
  function placeNow(): void {
    const tgt = target;
    if (!tgt || !state) return;
    const lh = attach();
    if (!connected(tgt)) { conceal(); return; }
    if (!shown) host.setAttribute("style", MEASURE);
    // reads: the layer's origin, the picture, our own size, the window (and for an open card the point beside the picture)
    const origin = rectOf(lh);
    const r = rectOf(tgt);
    if (!(r.width > 0 && r.height > 0)) { conceal(); return; }
    const w = rectOf(host).width;
    const vw = viewportWidth();
    let left = r.left + r.width / 2 - w / 2;
    if (vw) left = Math.min(left, vw - w - EDGE);
    left = Math.max(left, EDGE);
    const top = Math.max(r.top + BELOW_TOP, EDGE);
    let cardStyle: string | undefined;
    if (open) {
      const cw = vw ? Math.min(CARD_W, vw - 2 * EDGE) : CARD_W;
      if (vw && vw - r.right >= BESIDE_ROOM && backdropAt(r.right + 170, r.top + 60, tgt)) {
        // beside the picture, on the viewer's own backdrop
        cardStyle = `left:${Math.round(r.right + 12 - left)}px;top:${Math.round(Math.max(r.top, EDGE) - top)}px`;
      } else {
        // centred under the pill, inside the window
        let cl = left + (w - cw) / 2;
        if (vw) cl = Math.min(cl, vw - cw - EDGE);
        cl = Math.max(cl, EDGE);
        cardStyle = `left:${Math.round(cl - left)}px`;
      }
    }
    // writes: the host's position in the layer's coordinates (only when it changed: scroll events of any scroller call this), and the card's offset
    const style = at(left - origin.left, top - origin.top);
    if (host.getAttribute("style") !== style) host.setAttribute("style", style);
    shown = true;
    if (cardStyle !== undefined && card.getAttribute("style") !== cardStyle) card.setAttribute("style", cardStyle);
  }
  function place(): void {
    if (dead) return;
    try { placeNow(); } catch { /* no layout: nothing to place */ }
  }
  function closeCard(): void {
    if (!open) return;
    const focused = ownFocus(card);
    open = false;
    syncCard();
    // the focus was in the card (its ×): back on "Details", not lost to the page's body
    if (focused) keepFocus();
  }

  // ── the reader's clicks (one listener on our own shadow root) ──────────────────────────────────
  const trusted = o.trusted ?? ((ev: Event) => ev.isTrusted !== false);
  shadow.addEventListener("click", (ev) => {
    if (dead) return;
    const btn = (ev.target as Element | null)?.closest?.("button");
    if (!btn) return;
    const is = (c: string) => btn.classList.contains(c);
    if (is("go")) {
      // the countdown: the same button, marked as not pressable (it keeps a keyboard focus, `disabled` would drop it)
      if (btn.getAttribute("aria-disabled") === "true") return;
      // A page script cannot start a paid check with a synthetic click (`element.click()` is not trusted): only the reader's own.
      if (!trusted(ev)) return;
      o.onCheck();
    } else if (is("more")) {
      open = !open;
      syncCard();
      if (open) place();
    } else if (is("x")) o.onDismiss();
    else if (is("cx")) closeCard();
  });

  return {
    show(next, s) {
      if (dead || !next || !s) return;
      try { attach(); } catch { /* no document yet */ }
      if (next === target && state?.phase === "running" && s.phase === "running") {
        state = s;
        tick(seconds(s.seconds));
        return;
      }
      if (next === target && state?.phase === "ready" && s.phase === "running") {
        state = s;
        toRunning(seconds(s.seconds));
        place(); // the pill's width changed
        return;
      }
      if (next !== target || s.phase !== "done") open = false;
      target = next;
      state = s;
      render();
      place();
    },
    place,
    hide() {
      if (dead) return;
      target = undefined;
      state = undefined;
      open = false;
      pill.innerHTML = "";
      card.innerHTML = "";
      syncCard();
      say("");
      root.setAttribute("data-outcome", "ready");
      conceal();
    },
    get target() { return target; },
    get open() { return open; },
    closeCard,
    contains(node) {
      if (!node || typeof node !== "object") return false;
      try { return node === host || host.contains(node as Node) || shadow.contains(node as Node); } catch { return false; }
    },
    destroy() {
      if (dead) return;
      dead = true;
      target = undefined;
      state = undefined;
      try { unsubscribe(); } catch { /* already gone */ }
      host.remove();
    },
  };
}
