/**
 * The AI-picture badge: a small label on the corner of a picture / video. Three honest states, never a percentage
 * (the models' false-alarm rate was never measured):
 *   fact      the platform (or content credentials) labels it as AI: said as what the platform states
 *   said      someone we can name SAYS it is AI-made (the post itself, a Community Note, a picture caption, a label read from the
 *             page, a generator's mark a model read in the picture): always with who says it and the quote
 *   estimate  a detector or vision model sees possible signs: "an estimate", it can be wrong on real photos. A badge only behind the
 *             reader's experimental switch and only when a second look agreed.
 * "No signs found" and "not checked" never get a badge; the focus panel lists them as lines (ui/index.ts calls the helpers here).
 * Wording rule: "signs of", never a verdict; every badge names who said so.
 *
 * Contra never changes how a post looks: a badge is a box in the page's layer (ui/layer.ts, a child of <html>), placed over the
 * picture by the layer. NOTHING is written into the post: no node, no style, no class. Finding the picture is a read.
 *
 * Live budget: finding the picture needs element sizes. All reads of one frame run first, then all writes
 * (one queue per page), so many posts finishing at once cause at most one layout per frame.
 */
import { DOM_MARKS, MEDIA_TIER_RANK, mediaTier, type MediaSaid, type MediaTier, type MediaVerdict } from "@contracts";
import { CLOSE, esc } from "./html";
import { t, type Lang, type StrKey } from "./i18n";
import type { Layer } from "./layer";
import { themeCss, type ThemeId } from "./theme";

/** The three states that can get a badge. */
export type MediaKind = "fact" | "said" | "estimate";
/** Every state a verdict can have for the reader; "none" (no signs found) and "unchecked" only show in the focus panel. */
export type MediaState = MediaTier;
type Tiered = Pick<MediaVerdict, "label" | "provider" | "said">;
type Looked = Tiered & Pick<MediaVerdict, "looks" | "second">;

/**
 * What a verdict means is decided in ONE place, `mediaTier` of contracts (ai, glue and ui all call it). The PROVIDER decides first:
 * only the platform's own label is a fact; a detector or vision model can only estimate, whatever label or score its verdict
 * arrives with, so the old "likely AI-generated" can never come back through the wire.
 */
export function mediaState(v: Tiered): MediaState {
  return mediaTier(v);
}

export function mediaKind(v: Tiered): MediaKind | undefined {
  const s = mediaState(v);
  return s === "fact" || s === "said" || s === "estimate" ? s : undefined;
}

export const providerLabel = (p: MediaVerdict["provider"], lang: Lang) => t(lang, `provider.${p}` as const);

/** Who says it, per `MediaSaid.by`: the short badge, the first line of the card, the source name, the note(s) under it. */
type By = MediaSaid["by"];
const SAID: Record<By, { badge: StrKey; line: StrKey; by: StrKey; notes: StrKey[] }> = {
  author: { badge: "badge.said", line: "media.said.author", by: "media.by.author", notes: ["media.said.note"] },
  "community-note": { badge: "badge.said.note", line: "media.said.note1", by: "media.by.note", notes: ["media.said.note"] },
  caption: { badge: "badge.said.caption", line: "media.said.caption", by: "media.by.caption", notes: ["media.said.note"] },
  "page-label": { badge: "badge.said.label", line: "media.said.label", by: "media.by.label", notes: ["media.said.labelNote"] },
  "visible-mark": { badge: "badge.said.mark", line: "media.said.mark", by: "media.by.mark", notes: ["media.said.note", "media.said.markNote"] },
};
/** An unknown `by` (a newer analyzer) behaves like "author". */
const saidRow = (v: Pick<MediaVerdict, "said">) => (v.said && Object.hasOwn(SAID, v.said.by) ? SAID[v.said.by] : SAID.author);

/**
 * Label for any verdict, including the quiet ones (the focus panel lists those too). Never a number.
 * An estimate says how many checks saw signs: two different tools, two looks by AI models of one provider (the same model asked
 * twice, or a cheaper and a stronger one; also when the second is unknown), or one check (also a verdict that does not say).
 */
export function mediaLabel(v: Looked, lang: Lang): string {
  const s = mediaState(v);
  if (s !== "estimate") return t(lang, `media.${s}` as const);
  if (v.looks !== 2) return t(lang, "media.oneLook");
  return t(lang, v.second && v.second !== v.provider ? "media.estimate2" : "media.estimate2same");
}

/** Who said so. Nothing for "not checked": nobody looked, so no source is named. */
export function mediaSource(v: Looked, lang: Lang): string | undefined {
  const s = mediaState(v);
  if (s === "unchecked") return undefined;
  if (s === "said") return t(lang, saidRow(v).by);
  const first = providerLabel(v.provider, lang);
  return s === "estimate" && v.looks === 2 && v.second && v.second !== v.provider ? `${first}, ${providerLabel(v.second, lang)}` : first;
}

/**
 * A number or a word of certainty in a model's free text ("87 % likely AI", "confidence 0.9", "wahrscheinlich KI")
 * would bring the percentage and the old "likely" back as prose.
 */
const CERTAINTY = /[\p{Nd}%％]|likely|probabl|certain|definite|percent|confiden|wahrscheinlich|sicher|eindeutig|prozent/iu;

/**
 * A model's reason is shown only when it names a visible feature ("six fingers"). ai/vision.ts drops everything else
 * where the text is produced; this is the backstop for older or foreign results.
 */
export const visibleSign = (text: unknown): string | undefined =>
  typeof text === "string" && text.trim() && !CERTAINTY.test(text) ? text : undefined;

const QUOTE_MAX = 160;
/** Someone's words in the reader's quotation marks („…“ in German, “…” else), at most 160 characters. */
function quoted(quote: string, lang: Lang | undefined): string {
  const flat = quote.replace(/\s+/g, " ").trim();
  const cut = flat.length > QUOTE_MAX ? `${flat.slice(0, QUOTE_MAX - 1).trimEnd()}…` : flat;
  return lang === "de" ? `„${cut}“` : `“${cut}”`;
}

/**
 * What stands under a verdict: for "said" the quote (it is someone's statement, shown as it was written); for an estimate the
 * visible feature a model named. A platform label needs no reason: it would repeat the headline.
 */
export function mediaReason(v: Tiered & Pick<MediaVerdict, "reason">, lang?: Lang): string | undefined {
  const s = mediaState(v);
  if (s === "said") return quoted(v.said!.quote, lang);
  return s === "estimate" ? visibleSign(v.reason) : undefined;
}

/** Which verdict to mention first: fact > said > estimate > the quiet ones, then the higher score. */
export const strongestFirst = (a: MediaVerdict, b: MediaVerdict) =>
  MEDIA_TIER_RANK[mediaState(b)] - MEDIA_TIER_RANK[mediaState(a)] || b.aiScore - a.aiScore;

/** A verdict from the wire is only used when its index can really point into `FeedItem.media`. */
export const validVerdict = (v: MediaVerdict | null | undefined): v is MediaVerdict =>
  !!v && Number.isSafeInteger(v.mediaIndex) && v.mediaIndex >= 0 && typeof v.aiScore === "number" && Number.isFinite(v.aiScore);

/**
 * Does this verdict get a badge on the picture?
 *   fact: always · said by the post, a Community Note, a caption, a label on the page: always
 *   said by a mark a MODEL read in the picture: only with the reader's experimental switch (shop signs and posters carry such words too)
 *   estimate: only with the switch AND two looks AND not on a news page
 */
function badged(v: MediaVerdict, opts: { estimateBadge?: boolean; itemId?: string }): boolean {
  const s = mediaState(v);
  if (s === "fact") return true;
  if (s === "said") return v.said!.by !== "visible-mark" || opts.estimateBadge === true;
  return s === "estimate" && opts.estimateBadge === true && v.looks === 2 && !opts.itemId?.startsWith("web:");
}

/** The verdicts that get a badge, one per media index (the strongest tier), in media order. The buddy speaks about exactly these. */
export function bannerVerdicts(vs: MediaVerdict[] | undefined, opts?: { estimateBadge?: boolean; itemId?: string }): MediaVerdict[] {
  const o = opts ?? {};
  const best = new Map<number, MediaVerdict>();
  for (const v of Array.isArray(vs) ? vs : []) {
    if (!validVerdict(v) || !badged(v, o)) continue;
    const cur = best.get(v.mediaIndex);
    if (!cur || strongestFirst(v, cur) < 0) best.set(v.mediaIndex, v);
  }
  return [...best.values()].sort((a, b) => a.mediaIndex - b.mediaIndex);
}

/** The line under a state: what the platform's label covers (fact), that a statement was not checked (said), or that an estimate can be wrong. */
export const mediaNote = (state: MediaState, lang: Lang): string | undefined =>
  state === "fact" ? t(lang, "media.factNote") : state === "said" ? t(lang, "media.said.note") : state === "unchecked" ? undefined : t(lang, "media.hint");

/**
 * Everything the reader sees when they open a badge.
 *   fact: the label (worded for the POST when it has several media: the platform's label is a flag of the post), source, note
 *   said: who says it with the quote (that line names the speaker, so no separate source line), the note(s) for that speaker
 *   estimate: how many checks, the visible feature a model named, source, "can be wrong"
 */
export function pillDetail(v: MediaVerdict, lang: Lang, mediaCount?: number): string[] {
  const state = mediaState(v);
  if (state === "said") {
    const row = saidRow(v);
    return [t(lang, row.line, { quote: quoted(v.said!.quote, lang) }), ...row.notes.map((k) => t(lang, k))];
  }
  const head = state === "fact" && v.provider === "platform-label" && (mediaCount ?? 0) > 1 ? t(lang, "media.fact.post") : mediaLabel(v, lang);
  const reason = mediaReason(v, lang), source = mediaSource(v, lang), note = mediaNote(state, lang);
  return [
    head,
    ...(reason ? [t(lang, "media.reason", { reason })] : []),
    ...(source ? [t(lang, "media.source", { provider: source })] : []),
    ...(note ? [note] : []),
  ];
}

/** Under this picture width the estimate badge shows only "AI?" (the long form needs about 110 px). */
const NARROW = 140;
/** The short text ON the picture; the full phrase is the badge's title, its aria-label and the head of its card. */
function badgeText(v: MediaVerdict, lang: Lang, pictureWidth: number): string {
  const kind = mediaKind(v);
  if (kind === "fact") return t(lang, "badge.fact");
  if (kind === "said") return t(lang, saidRow(v).badge);
  return t(lang, pictureWidth < NARROW ? "badge.estimate.short" : "badge.estimate");
}

// ── DOM ─────────────────────────────────────────────────────────────────────────────

/**
 * The badge's own look. It sits in the layer over ANY page, so the pill and the card carry their own opaque background and text
 * colour from the theme tokens. Shape tells the tier: filled dot + solid border (fact), hollow dot + solid border (said),
 * dashed border and no dot (estimate); the colour-blind themes use ■ ◆ □ instead of the dots.
 */
const BADGE_CSS = /* css */ `
  ${themeCss(":host")}
  :host { all: initial; display: block; pointer-events: auto; }
  * { box-sizing: border-box; }
  .mp { position: relative; display: block; max-width: 100%; font: 12px/16px var(--font-sans); color: var(--ink); }
  .mrow { display: inline-flex; align-items: center; max-width: 100%; background: var(--surface); color: var(--ink);
          border: 1.5px solid var(--cat-synthetic); border-radius: var(--radius-pill); box-shadow: 0 1px 3px rgba(0,0,0,.35); }
  .mp[data-kind="estimate"] .mrow { border-style: dashed; }
  .mpill { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 5px; min-width: 0; min-height: 24px; padding: 2px 2px 2px 8px;
           border-radius: var(--radius-pill); cursor: pointer; font: 600 12px/16px var(--font-sans); color: var(--ink); white-space: nowrap; }
  .mt { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .mk { width: 8px; height: 8px; flex: none; border-radius: 50%; background: var(--cat-synthetic); }
  .mp[data-kind="said"] .mk { background: transparent; box-shadow: inset 0 0 0 2px var(--cat-synthetic); }
  .mp[data-kind="estimate"] .mk { display: none; }
  :host([data-theme$="-cb"]) .mk { display: inline; width: auto; height: auto; background: none; box-shadow: none; color: var(--cat-synthetic-ink); font-size: 9px; line-height: 16px; }
  .mx { all: unset; box-sizing: border-box; display: grid; place-items: center; flex: none; width: 22px; height: 22px; margin-right: 1px; border-radius: 50%; color: var(--ink-muted); cursor: pointer; }
  .mx svg { width: 9px; height: 9px; }
  .mx:hover { background: var(--surface-sunken); color: var(--ink); }
  .mpill:focus-visible, .mx:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .mpop { position: absolute; top: calc(100% + 6px); left: 0; width: max-content; max-width: 260px; padding: 10px 12px; border-radius: var(--radius-md);
          background: var(--surface); color: var(--ink); border: 1px solid var(--hairline); box-shadow: var(--shadow-card); white-space: normal; overflow-wrap: anywhere; }
  .mpop[hidden] { display: none; }
  .mpop p { margin: 0 0 4px; }
  .mpop .h { font-weight: 600; }
  .mpop .hint { margin: 6px 0 0; font-size: 11px; color: var(--ink-muted); }
`;

/** Per-post state, kept by the overlay entry. `keys` are this post's boxes in `layer`. */
export interface PillSet {
  sig: string; keys: string[]; layer?: Layer; dismissed: Set<number>; token: number;
  /** how often a picture that was not found (not laid out yet) is still looked for on the cheap path's calls */
  retry: number;
}
export const newPillSet = (): PillSet => ({ sig: "", keys: [], dismissed: new Set(), token: 0, retry: 0 });
/** A picture that is not laid out when the verdict arrives is looked for again on the next few calls (the overlay's 1 s ticker), then left alone. */
const RETRIES = 5;

type Job = () => (() => void) | void;
let queue: Job[] = [];
function schedule(job: Job) {
  queue.push(job);
  if (queue.length > 1) return; // a frame is already booked
  const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (cb: () => void) => setTimeout(cb, 16);
  raf(() => {
    const jobs = queue; queue = [];
    const writes = jobs.map((j) => j()); // all reads first …
    for (const w of writes) w?.();       // … then all writes
  });
}

/** Sets whose slot search is booked for the next frame: a second call before that frame must not start another one. */
const waiting = new WeakSet<PillSet>();

/** Take this post's badges out of the layer the set remembered. */
export function clearPills(set: PillSet) {
  set.token++;
  waiting.delete(set);
  for (const key of set.keys) set.layer?.drop(key);
  set.keys = [];
  set.sig = "";
}

/** The picture / video a badge follows, and its width when it was read. */
interface Slot { el: HTMLElement; width: number }
type Sized = Slot & { r: DOMRect };
/** One picture/video element, or nothing when it is too small to be the post's media (avatars, emoji, not laid out yet). A read. */
function slotOf(el: HTMLElement): Sized | undefined {
  const r = el.getBoundingClientRect();
  return r.width < 100 || r.height < 60 ? undefined : { el, r, width: r.width };
}
/**
 * Where each media entry is on the page (reads only). The element the scraper marked for entry i (`data-fedo-media="<itemId>#<i>"`,
 * also outside the anchor on news articles) wins; entries without a mark follow the DOM order of the post's real pictures / videos
 * (avatars and emoji are too small; a video and its poster image count once).
 */
function mediaSlots(anchor: HTMLElement, itemId: string | undefined, indices: readonly number[]): { slots: (Slot | undefined)[]; marked: number } {
  const out: Sized[] = [];
  /** one layout read per element, also when it is found both in DOM order and by its mark */
  const seen = new Map<HTMLElement, Sized | undefined>();
  const read = (el: HTMLElement) => { if (!seen.has(el)) seen.set(el, slotOf(el)); return seen.get(el); };
  for (const el of anchor.querySelectorAll<HTMLElement>("img, video")) {
    const s = read(el);
    if (!s) continue;
    if (out.some((o) => Math.abs(o.r.left - s.r.left) < 4 && Math.abs(o.r.top - s.r.top) < 4 && Math.abs(o.r.width - s.r.width) < 4)) continue;
    out.push(s);
  }
  const slots: (Slot | undefined)[] = [...out];
  let marked = 0;
  if (itemId) for (const i of indices) {
    let el: HTMLElement | null = null;
    try { el = document.querySelector<HTMLElement>(`[${DOM_MARKS.media}="${cssEscape(`${itemId}#${i}`)}"]`); } catch { el = null; }
    if (el) { slots[i] = read(el); marked++; }
  }
  return { slots, marked };
}
const cssEscape = (s: string) => (typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(s) : s.replace(/["\\]/g, "\\$&"));

export interface PillOpts {
  theme: ThemeId; lang: Lang;
  /** ignored since round 2 (the badge carries its own CSS); kept so older callers compile */
  css?: string;
  /** the item id: names the boxes in the layer, and lets a badge sit on the picture the scraper marked for that media entry */
  itemId?: string;
  /** the page's layer (ui/layer.ts): badges are boxes in it. Without a layer nothing is drawn. */
  layer?: Layer;
  /** the reader's experimental switch "AI? badge on pictures" */
  estimateBadge?: boolean;
  /** how many media entries the post has (a platform label is a flag of the post, not of one picture) */
  mediaCount?: number;
}

let saidNoLayer = false;
/** Posts rendered without an item id still need box names that do not collide. */
let anon = 0;
const anonIds = new WeakMap<PillSet, string>();
function ownerOf(set: PillSet, itemId: string | undefined): string {
  if (itemId) return itemId;
  let id = anonIds.get(set);
  if (!id) anonIds.set(set, (id = `anon${++anon}`));
  return id;
}
const keyOf = (owner: string, mediaIndex: number) => `badge:${owner}#${mediaIndex}`;

/** Only ONE card is open per page: opening one closes the other. */
let closeOpenCard: (() => void) | undefined;

/**
 * Create, re-place or remove the badges of one post. Called again every second for posts on screen, so the usual call is the cheap
 * path: same verdicts, same layer, every badge still in the layer → return at once, no DOM work.
 * When the layer dropped a badge (the page replaced the picture element) only that badge is put again, on the element found now.
 */
export function renderMediaPills(set: PillSet, anchor: HTMLElement, verdicts: MediaVerdict[] | undefined, o: PillOpts) {
  const layer = o.layer;
  if (!layer) {
    // never write into the post: without a layer there is nowhere to draw
    clearPills(set);
    if (!saidNoLayer) { saidNoLayer = true; console.debug("[fedo:ui] badges: no layer"); }
    return;
  }
  const owner = ownerOf(set, o.itemId);
  const vs = bannerVerdicts(verdicts, { estimateBadge: o.estimateBadge, itemId: o.itemId }).filter((v) => !set.dismissed.has(v.mediaIndex));
  const sig = `${o.theme}|${o.lang}|${o.mediaCount ?? ""}|${vs.map((v) =>
    [v.mediaIndex, v.label, v.aiScore, v.provider, v.reason ?? "", v.said?.by ?? "", v.said?.quote ?? "", v.looks ?? "", v.second ?? ""].join(":")).join(",")}`;
  const same = sig === set.sig && set.layer === layer;
  if (same) {
    if (waiting.has(set)) return; // the search for these verdicts is booked
    const all = set.keys.every((k) => layer.has(k));
    // a picture that was not found is looked for a few more times, then left alone until something changes
    if (all && (set.keys.length === vs.length || set.retry <= 0)) return;
    if (all) set.retry--;
    set.token++;
    set.keys = set.keys.filter((k) => layer.has(k));
  } else {
    clearPills(set);
    set.sig = sig;
    set.layer = layer;
    set.retry = RETRIES;
  }
  if (!vs.length) return;
  const token = set.token;
  waiting.add(set);
  schedule(() => {
    if (token !== set.token) return;
    waiting.delete(set);
    if (!anchor.isConnected) return;
    const { slots, marked } = mediaSlots(anchor, o.itemId, vs.map((v) => v.mediaIndex));
    return () => {
      if (token !== set.token) return;
      /** one badge per picture element: the stronger tier takes it */
      const taken = new Set<HTMLElement>();
      let put = 0, none = 0;
      for (const v of [...vs].sort(strongestFirst)) {
        const slot = slots[v.mediaIndex], key = keyOf(owner, v.mediaIndex);
        if (!slot || !slot.el.isConnected) { none++; continue; }
        if (taken.has(slot.el)) continue;
        taken.add(slot.el);
        if (set.keys.includes(key)) continue; // still in the layer, untouched
        const spec = { kind: "badge" as const, target: slot.el, owner, post: anchor };
        const host = badgeHost(v, set, key, o, slot.width, (open) => layer.put(key, host, open ? { ...spec, z: 3 } : spec));
        layer.put(key, host, spec);
        set.keys.push(key);
        put++;
      }
      // which path was taken (the real X photo grid was never seen by a builder)
      console.debug("[fedo:ui] badges", owner, { verdicts: vs.length, put, marked, noElement: none });
    };
  });
}

function badgeHost(v: MediaVerdict, set: PillSet, key: string, o: PillOpts, pictureWidth: number, raise: (open: boolean) => void): HTMLElement {
  const host = document.createElement("fedo-media");
  host.dataset.layer = "badge";
  host.dataset.theme = o.theme;
  // the host lives in the layer under <html>, outside every page link: page listeners must not see our events,
  // and the default action is never cancelled
  for (const ev of ["click", "mousedown", "pointerdown", "touchstart"]) host.addEventListener(ev, (x) => x.stopPropagation());
  const root = host.attachShadow({ mode: "open" });
  const cb = o.theme.endsWith("-cb");
  const kind = mediaKind(v)!;
  const label = mediaLabel(v, o.lang);
  const lines = pillDetail(v, o.lang, o.mediaCount);
  const shape = kind === "fact" ? "■" : kind === "said" ? "◆" : "□";
  root.innerHTML = `<style>${BADGE_CSS}</style><div class="mp" data-kind="${esc(kind)}" data-i="${esc(String(v.mediaIndex))}">
    <span class="mrow"><button class="mpill" type="button" aria-expanded="false" aria-label="${esc(t(o.lang, "media.open", { label }))}" title="${esc(label)}"><span class="mk" aria-hidden="true">${cb ? shape : ""}</span><span class="mt">${esc(badgeText(v, o.lang, pictureWidth))}</span></button><button class="mx" type="button" aria-label="${esc(t(o.lang, "media.close"))}">${CLOSE}</button></span>
    <div class="mpop" hidden>${lines.map((line, i) => `<p${i === 0 ? ' class="h"' : i === lines.length - 1 ? ' class="hint"' : ""}>${esc(line)}</p>`).join("")}</div>
  </div>`;
  const mp = root.querySelector<HTMLElement>(".mp")!;
  const btn = mp.querySelector<HTMLButtonElement>(".mpill")!, pop = mp.querySelector<HTMLElement>(".mpop")!;
  const close = () => toggle(false);
  function toggle(open = pop.hidden) {
    if (open === !pop.hidden) return;
    if (open) { closeOpenCard?.(); closeOpenCard = close; } else if (closeOpenCard === close) closeOpenCard = undefined;
    pop.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    raise(open); // an open card paints above the neighbouring badges
  }
  btn.addEventListener("click", (ev) => { ev.stopPropagation(); toggle(); });
  mp.addEventListener("keydown", (ev) => { if ((ev as KeyboardEvent).key === "Escape" && !pop.hidden) { ev.stopPropagation(); toggle(false); btn.focus(); } });
  mp.querySelector(".mx")!.addEventListener("click", (ev) => {
    ev.stopPropagation();
    if (closeOpenCard === close) closeOpenCard = undefined;
    set.dismissed.add(v.mediaIndex);
    set.layer?.drop(key);
    set.keys = set.keys.filter((k) => k !== key);
  });
  return host;
}
