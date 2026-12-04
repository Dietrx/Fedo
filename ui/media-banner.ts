/**
 * The AI-media pill: a small label in the corner of a picture/video that shows signs of AI generation.
 * Wording rule: "signs of", never "fake"; every pill names who said so and that it is a hint, not proof.
 * It never covers the picture (the opt-in "AI slop" cover in index.ts is a separate, older feature).
 *
 * Live budget: placing pills needs element sizes. All reads of one frame run first, then all writes
 * (one queue per page), so many posts finishing at once cause at most one layout per frame.
 */
import type { MediaVerdict } from "@contracts";
import { CLOSE, esc } from "./html";
import { pctL, t, type Lang } from "./i18n";
import type { ThemeId } from "./theme";

export type MediaKind = "likely" | "possible";

/** likely_ai only counts as "likely" from 0.8 up; below that it is shown as "possible" (honest numbers, M3). */
export function mediaKind(v: Pick<MediaVerdict, "label" | "aiScore">): MediaKind | undefined {
  if (v.label === "likely_ai") return v.aiScore >= 0.8 ? "likely" : "possible";
  if (v.label === "possible_ai") return "possible";
  return undefined;
}

export const providerLabel = (p: MediaVerdict["provider"], lang: Lang) => t(lang, `provider.${p}` as const);

/** Label for any verdict, including the quiet ones (the focus panel lists those too). */
export function mediaLabel(v: MediaVerdict, lang: Lang): string {
  const k = mediaKind(v);
  return k === "likely" ? t(lang, "media.likely") : k === "possible" ? t(lang, "media.possible") : v.label === "no_signs" ? t(lang, "media.none") : t(lang, "media.unknown");
}

/** A verdict from the wire is only used when its index can really point into `FeedItem.media`. */
export const validVerdict = (v: MediaVerdict | null | undefined): v is MediaVerdict =>
  !!v && Number.isSafeInteger(v.mediaIndex) && v.mediaIndex >= 0 && typeof v.aiScore === "number" && Number.isFinite(v.aiScore);

/** The verdicts that get a pill: likely/possible only, one per media index (the strongest), in media order. */
export function bannerVerdicts(vs: MediaVerdict[] | undefined): MediaVerdict[] {
  const best = new Map<number, MediaVerdict>();
  for (const v of vs ?? []) {
    if (!validVerdict(v) || !mediaKind(v)) continue;
    const cur = best.get(v.mediaIndex);
    if (!cur || v.aiScore > cur.aiScore) best.set(v.mediaIndex, v);
  }
  return [...best.values()].sort((a, b) => a.mediaIndex - b.mediaIndex);
}

/** Everything the reader sees when they open a pill. */
export function pillDetail(v: MediaVerdict, lang: Lang): string[] {
  return [
    `${mediaLabel(v, lang)} · ${pctL(v.aiScore, lang)}`,
    ...(v.reason ? [t(lang, "media.reason", { reason: v.reason })] : []),
    t(lang, "media.source", { provider: providerLabel(v.provider, lang) }),
    t(lang, "media.hint"),
  ];
}

// ── DOM ─────────────────────────────────────────────────────────────────────────────

/** Per-post state, kept by the overlay entry. */
export interface PillSet { sig: string; hosts: HTMLElement[]; dismissed: Set<number>; token: number }
export const newPillSet = (): PillSet => ({ sig: "", hosts: [], dismissed: new Set(), token: 0 });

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

export function clearPills(set: PillSet) {
  set.token++;
  for (const h of set.hosts) h.remove();
  set.hosts = [];
  set.sig = "";
}

/** Where a pill goes: the media element's parent, offset to the media's own top-left corner. */
interface Slot { el: HTMLElement; parent: HTMLElement; staticParent: boolean; top: number; left: number }
/**
 * The post's real pictures/videos in DOM order: avatars and emoji (small) are skipped, a video and its poster image count once.
 * Each slot carries the media's offset inside its parent, so two pictures in one container get two separate pills.
 */
function mediaSlots(anchor: HTMLElement): Slot[] {
  const out: (Slot & { r: DOMRect })[] = [];
  for (const el of anchor.querySelectorAll<HTMLElement>("img, video")) {
    const r = el.getBoundingClientRect();
    const parent = el.parentElement;
    if (r.width < 100 || r.height < 60 || !parent) continue;
    if (out.some((o) => Math.abs(o.r.left - r.left) < 4 && Math.abs(o.r.top - r.top) < 4 && Math.abs(o.r.width - r.width) < 4)) continue;
    const pr = parent.getBoundingClientRect();
    // absolute children are placed from the parent's padding box, the rects are border boxes
    const top = r.top - pr.top - (parent.clientTop || 0) + (parent.scrollTop || 0), left = r.left - pr.left - (parent.clientLeft || 0) + (parent.scrollLeft || 0);
    out.push({ el, r, parent, staticParent: getComputedStyle(parent).position === "static", top, left });
  }
  return out;
}

export interface PillOpts { theme: ThemeId; lang: Lang; css: string }

/** Create, move or remove the pills of one post. Cheap when nothing changed (signature check, no DOM work). */
export function renderMediaPills(set: PillSet, anchor: HTMLElement, verdicts: MediaVerdict[] | undefined, o: PillOpts) {
  const vs = bannerVerdicts(verdicts).filter((v) => !set.dismissed.has(v.mediaIndex));
  const sig = `${o.theme}|${o.lang}|${vs.map((v) => `${v.mediaIndex}:${v.label}:${v.aiScore}:${v.provider}:${v.reason ?? ""}`).join(",")}`;
  if (sig === set.sig && set.hosts.every((h) => h.isConnected)) return;
  clearPills(set);
  set.sig = sig;
  if (!vs.length) return;
  const token = set.token;
  schedule(() => {
    if (token !== set.token || !anchor.isConnected) return;
    const slots = mediaSlots(anchor);
    return () => {
      if (token !== set.token) return;
      const top: MediaVerdict[] = [];
      /** spots already taken, per parent element */
      const used = new Map<HTMLElement, Set<string>>();
      for (const v of vs) {
        const slot = slots[v.mediaIndex];
        // two pills on the same spot would be ambiguous: the second goes to the labelled row at the top of the post
        const spot = slot ? `${Math.round(slot.top)}:${Math.round(slot.left)}` : "";
        const taken = slot ? used.get(slot.parent) ?? new Set<string>() : undefined;
        if (!slot || !taken || !slot.parent.isConnected || taken.has(spot)) { top.push(v); continue; }
        taken.add(spot);
        used.set(slot.parent, taken);
        if (slot.staticParent) slot.parent.style.position = "relative";
        const host = pillHost([v], "media", set, anchor, o);
        host.style.top = `${Math.round(slot.top) + 8}px`;
        host.style.left = `${Math.round(slot.left) + 8}px`;
        slot.parent.appendChild(host);
        set.hosts.push(host);
      }
      // no matching element (not loaded, different DOM): one row at the top of the post instead
      if (top.length) { const host = pillHost(top, "top", set, anchor, o); anchor.prepend(host); set.hosts.push(host); }
    };
  });
}

function pillHost(vs: MediaVerdict[], place: "media" | "top", set: PillSet, anchor: HTMLElement, o: PillOpts): HTMLElement {
  const host = document.createElement("fedo-media");
  host.dataset.place = place;
  host.dataset.theme = o.theme;
  // taps on the pill must not open the post underneath
  for (const ev of ["click", "mousedown", "pointerdown", "touchstart"]) host.addEventListener(ev, (x) => x.stopPropagation());
  const root = host.attachShadow({ mode: "open" });
  const cb = o.theme.endsWith("-cb");
  root.innerHTML = `<style>${o.css}</style>${vs.map((v) => {
    const kind = mediaKind(v)!;
    const label = mediaLabel(v, o.lang), p = pctL(v.aiScore, o.lang);
    const lines = pillDetail(v, o.lang);
    return `<div class="mp" data-kind="${esc(kind)}" data-i="${esc(String(v.mediaIndex))}">
      <span class="mrow"><button class="mpill" aria-expanded="false" aria-label="${esc(t(o.lang, "media.open", { label, pct: p }))}"><span class="mk" aria-hidden="true">${cb ? (kind === "likely" ? "■" : "□") : ""}</span>${esc(label)} <b>${esc(p)}</b></button><button class="mx" aria-label="${esc(t(o.lang, "media.close"))}">${CLOSE}</button></span>
      <div class="mpop" hidden>${lines.map((line, i) => `<p${i === 0 ? ' class="h"' : i === lines.length - 1 ? ' class="hint"' : ""}>${esc(line)}</p>`).join("")}</div>
    </div>`;
  }).join("")}`;
  root.querySelectorAll<HTMLElement>(".mp").forEach((mp) => {
    const btn = mp.querySelector<HTMLButtonElement>(".mpill")!, pop = mp.querySelector<HTMLElement>(".mpop")!;
    const toggle = (open = pop.hidden) => { pop.hidden = !open; btn.setAttribute("aria-expanded", String(open)); };
    btn.addEventListener("click", (ev) => { ev.stopPropagation(); toggle(); });
    mp.addEventListener("keydown", (ev) => { if ((ev as KeyboardEvent).key === "Escape" && !pop.hidden) { ev.stopPropagation(); toggle(false); btn.focus(); } });
    mp.querySelector(".mx")!.addEventListener("click", (ev) => {
      ev.stopPropagation();
      set.dismissed.add(Number(mp.dataset.i));
      mp.remove();
      if (!root.querySelector(".mp")) { host.remove(); set.hosts = set.hosts.filter((h) => h !== host); }
      anchor.focus?.({ preventScroll: true });
    });
  });
  return host;
}
