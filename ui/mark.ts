/**
 * Marks in the post: the phrases a technique was found in, shown in the post's own text.
 * CSS Custom Highlight API only: `CSS.highlights` + `Highlight` + `Range` change ZERO nodes of the page. The page's text is never
 * wrapped in spans and never rewritten (the site's framework owns those nodes). No support → no marks, no error.
 *
 * Two generations live here:
 *  - round 1 (`squash`, `findSpans`, `indexText`, `rangesFor`, `pageCss`, `setMarks`, `setActive`, `clearMarks`): one highlight per
 *    technique group, first-hit whitespace-free search. Kept so old callers and tests keep working.
 *  - Contra round 2 (`fold`, `indexRoots`, `locate`, `rangeOf`, `verify`, `hitTest`, `MARK_CSS`, `legendHtml`): exact words or
 *    nothing, word boundaries, three looks (fill / wavy line / dotted line). The controller is `ui/marks.ts`.
 *
 * A LEAF: imports only `ui/i18n`, `@contracts` and the colour helpers of `ui/theme` (which `ui/i18n` loads anyway), so the popup can
 * import `legendHtml` without pulling in the overlay.
 *
 * UNVERIFIED in a browser: (1) a strict page CSP may refuse the inline `<style>` fallback; (2) `CSS.highlights` and
 * `document.adoptedStyleSheets` from the content script's world in Firefox / Safari. Everything is in try/catch, the installed
 * sheet is asked for its rule count (0 → "off", no range is registered), and the first use logs one line:
 * `[fedo:ui] marks: sheet | style | off`.
 * Highlight names are global to the page: they keep the `fedo-` prefix, and `CSS.highlights.clear()` is never called.
 */
import { catColor, GROUPS, mutedColor, type AnyGroup, type ThemeId } from "./theme";
import { t, type Lang } from "./i18n";
import type { SignalKey } from "@contracts";

// ── pure text matching ───────────────────────────────────────────────────────────────

/** whitespace, emoji (also skin tones, flags, keycaps), variation selectors, joiners, zero-width characters, soft hyphens */
const DROP = /[\s\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}️​-‍⃣­]/u;
/** One code point, squashed: "" (dropped), a plain quote for a typographic one, else lower case. */
function squashCp(cp: string): string {
  if (DROP.test(cp)) return "";
  if (cp === "’" || cp === "‘") return "'";
  if (cp === "“" || cp === "”" || cp === "„") return '"';
  return cp.toLowerCase();
}
/** lower-case; drop all whitespace, emoji (\p{Extended_Pictographic}, U+FE0F, U+200D); ’‘ → ' and “”„ → " */
export function squash(s: string): string {
  let out = "";
  for (const cp of s) out += squashCp(cp);
  return out;
}

const ONLY_TAGS = /^(?:\s*#[\p{L}\p{N}_]+)+\s*$/u;
const TAG = /#[\p{L}\p{N}_]+/gu;
/**
 * quote → parts (split on "…"; a part that is only #tags → one part per tag); parts shorter than 3 squashed chars are ignored;
 * the first occurrence of each part in `flat` (a squashed text). Not found → [].
 */
export function findSpans(flat: string, quote: string): [start: number, end: number][] {
  const out: [number, number][] = [];
  const seen = new Set<string>();
  for (const part of quote.split(/…|\.{3,}/)) {
    const pieces = ONLY_TAGS.test(part) ? part.match(TAG) ?? [] : [part];
    for (const piece of pieces) {
      const q = squash(piece);
      if (q.length < 3) continue;
      const at = flat.indexOf(q);
      const id = `${at}:${q.length}`;
      if (at < 0 || seen.has(id)) continue;
      seen.add(id);
      out.push([at, at + q.length]);
    }
  }
  return out;
}

/** `at[i]` = where the squashed character `flat[i]` comes from: its text node and the offsets of the original character in it. */
export interface TextIndex { flat: string; at: { node: Text; start: number; end: number }[] }

const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA"]);
/**
 * The text under one element (or several: the parts of an article), squashed, with the way back to the text nodes.
 * Skips script / style / noscript / textarea and our own hosts (`fedo-*`); a root inside another root is read once;
 * stops after `limit` text nodes. Reads only, changes nothing.
 */
export function indexText(root: HTMLElement | readonly HTMLElement[], limit = 4000): TextIndex {
  const roots: readonly HTMLElement[] = Array.isArray(root) ? root : [root as HTMLElement];
  let flat = "";
  const at: TextIndex["at"] = [];
  let seen = 0;
  const add = (node: Text) => {
    let off = 0;
    for (const cp of node.data ?? "") {
      const sq = squashCp(cp);
      for (let i = 0; i < sq.length; i++) at.push({ node, start: off, end: off + cp.length });
      flat += sq;
      off += cp.length;
    }
  };
  const walk = (n: Node) => {
    for (let c = n.firstChild; c && seen < limit; c = c.nextSibling) {
      if (c.nodeType === 3) { seen++; add(c as Text); continue; }
      if (c.nodeType !== 1) continue;
      const tag = ((c as Element).tagName ?? "").toUpperCase();
      if (SKIP.has(tag) || tag.startsWith("FEDO-")) continue;
      walk(c);
    }
  };
  for (const r of roots) {
    if (!r || roots.some((o) => o !== r && typeof o.contains === "function" && o.contains(r))) continue;
    walk(r);
  }
  return { flat, at };
}

/** Spans of the squashed text → DOM ranges over the original characters. A span that cannot be mapped is left out. */
export function rangesFor(ix: TextIndex, spans: readonly (readonly [number, number])[]): Range[] {
  const out: Range[] = [];
  for (const [s, e] of spans) {
    const a = ix.at[s], b = ix.at[e - 1];
    if (!a || !b) continue;
    try {
      const r = document.createRange();
      r.setStart(a.node, a.start);
      r.setEnd(b.node, b.end);
      out.push(r);
    } catch { /* the node changed meanwhile, or no Range support: no mark */ }
  }
  return out;
}

// ── the page side ────────────────────────────────────────────────────────────────────

export const canMark = (): boolean => typeof CSS !== "undefined" && !!CSS && "highlights" in CSS && typeof Highlight === "function";

/** Colour-blind themes: hue alone must not carry the meaning, so every group gets its own underline style. */
const DECO: Record<AnyGroup, string> = { political: "solid", rhetoric: "wavy", credibility: "dashed", synthetic: "dotted", other: "double" };
const hl = (g: AnyGroup) => `fedo-${g}`;
const ACTIVE = "fedo-active";

/**
 * The page-level rules for the marks: a tint plus a 2 px underline in the technique's colour (`::highlight()` allows no
 * outline or border), and a stronger one for the phrase of the technique row the reader clicked.
 */
export function pageCss(theme: ThemeId): string {
  const cb = theme.endsWith("-cb");
  const rule = (g: AnyGroup) => {
    const c = catColor(theme, g);
    return `::highlight(${hl(g)}){background-color:${c}47;text-decoration-line:underline;text-decoration-color:${c};text-decoration-thickness:2px;text-decoration-style:${cb ? DECO[g] : "solid"};}`;
  };
  return [...GROUPS, "other" as const].map(rule).join("") +
    `::highlight(${ACTIVE}){background-color:${mutedColor(theme)}73;text-decoration-line:underline;text-decoration-thickness:3px;}`;
}

export type StylePath = "sheet" | "style" | "off";
const sheets = new Map<string, CSSStyleSheet>();
const styleEls = new Map<string, HTMLStyleElement>();
/**
 * Puts `css` into the page. "off" also when the sheet ended up with NO rule: a page CSP that refuses the inline `<style>` (its
 * `sheet` is then missing) or a browser that drops the rules must not leave marks that are registered, hit-testable and invisible.
 */
function install(name: string, css: string): StylePath {
  try {
    const have = sheets.get(name);
    if (have && [...document.adoptedStyleSheets].includes(have)) { have.replaceSync(css); return have.cssRules.length ? "sheet" : "off"; }
    if (typeof CSSStyleSheet === "function" && "adoptedStyleSheets" in document) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      if (!sheet.cssRules.length) return "off";
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      sheets.set(name, sheet);
      return "sheet";
    }
  } catch { /* constructed sheets are not usable from this world (Firefox content scripts before 153): fall back to a <style> */ }
  try {
    const rootEl = document.documentElement;
    let el: HTMLStyleElement | null = null;
    for (const s of rootEl.querySelectorAll<HTMLStyleElement>("style[data-fedo-style]")) if (s.getAttribute("data-fedo-style") === name) { el = s; break; }
    if (!el) {
      el = document.createElement("style");
      el.setAttribute("data-fedo-style", name);
      el.textContent = css; // the text BEFORE the element goes into the page: an element inserted empty can stay unstyled (Mozilla 1706787)
      rootEl.appendChild(el);
    } else if (el.textContent !== css) el.textContent = css;
    styleEls.set(name, el);
    return (el.sheet?.cssRules.length ?? 0) > 0 ? "style" : "off";
  } catch { return "off"; }
}
/**
 * One page-level sheet per name: a constructed sheet in `document.adoptedStyleSheets` when that works, else
 * `<style data-fedo-style="name">` on `document.documentElement`. Calling it again replaces the text. Never throws.
 * Returns how the rules got in; "off" = the page has none of them.
 */
export function pageStyle(name: string, css: string): StylePath {
  return install(name, css);
}

/** owner (item id) → the ranges it put into the shared highlights */
const owned = new Map<string, { group: AnyGroup; range: Range }[]>();
let cssTheme: ThemeId | undefined;
let legacyPath: StylePath = "off";
let said = false;
function say(path: StylePath) {
  if (said) return;
  said = true;
  try { console.debug("[fedo:ui] marks:", path); } catch { /* no console */ }
}
function drop(owner: string) {
  const mine = owned.get(owner);
  if (!mine) return;
  owned.delete(owner);
  for (const { group, range } of mine) {
    const h = CSS.highlights.get(hl(group));
    if (!h) continue;
    h.delete(range);
    if (h.size === 0) CSS.highlights.delete(hl(group));
  }
}

/** Replace the marks of one post: its ranges go into the shared highlight of their group and are remembered per owner. */
export function setMarks(owner: string, marks: readonly { group: AnyGroup; ranges: readonly Range[] }[], theme: ThemeId): void {
  if (!canMark()) { say("off"); return; }
  try {
    drop(owner);
    if (cssTheme !== theme) { legacyPath = install("marks", pageCss(theme)); cssTheme = theme; say(legacyPath); }
    if (legacyPath === "off") return; // the page took none of our rules: a registered range would be invisible
    const mine: { group: AnyGroup; range: Range }[] = [];
    for (const m of marks) {
      if (!m.ranges.length) continue;
      let h = CSS.highlights.get(hl(m.group));
      if (!h) { h = new Highlight(); CSS.highlights.set(hl(m.group), h); }
      for (const range of m.ranges) { h.add(range); mine.push({ group: m.group, range }); }
    }
    if (mine.length) owned.set(owner, mine);
  } catch { say("off"); }
}

/** The phrase of the technique row the reader clicked: one extra highlight on top of the group's. An empty list removes it. */
export function setActive(ranges: readonly Range[]): void {
  if (!canMark()) return;
  try {
    CSS.highlights.delete(ACTIVE);
    if (!ranges.length) return;
    const h = new Highlight(...ranges);
    h.priority = 1;
    CSS.highlights.set(ACTIVE, h);
  } catch { /* no marks */ }
}

export function clearMarks(owner: string): void {
  if (!owned.has(owner)) return;
  try { drop(owner); } catch { owned.delete(owner); }
}

// ══ Contra round 2 ═══════════════════════════════════════════════════════════════════════════════════
// ── the matcher: exact words or nothing ──────────────────────────────────────────────────────────────

export type MarkKind = "wording" | "claim" | "advert";
/** Which look a technique gets. undefined = never marked in the text (slop phrases, the picture estimate, topics). */
export function markKindOf(key: SignalKey): MarkKind | undefined {
  if (key === "possible_ai_slop" || key === "synthetic_media" || key === "political_content") return undefined;
  if (key === "factual_claim") return "claim";
  if (key === "commercial_persuasion" || key === "engagement_bait") return "advert";
  return "wording";
}

export interface Needle { quote: string; before?: string; after?: string; precision: "phrase" | "sentence"; legacy?: boolean }
/**
 * The text of the roots, folded. `at[i]` = where `flat[i]` comes from (text node, offsets of the original character, index of its
 * root); `gap[i]` = a word cannot run across the place before `flat[i]`; `cased` = `flat` before lower-casing (same length).
 */
export interface TextIndex2 { flat: string; cased: string; at: { node: Text; start: number; end: number; root: number }[]; gap: boolean[]; roots: HTMLElement[] }
/** exact = the words as they are · context = one of several places, picked by the words around it · extended = a cut quote, run to the end of its word · prefix = the visible start of a sentence the page cut */
export interface Found { start: number; end: number; how: "exact" | "context" | "extended" | "prefix" }

/** dropped on both sides: whitespace (incl. NBSP), emoji (also skin tones, flags, keycaps), zero-width characters, soft hyphen, variation selectors */
const DROP2 = /[\s\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}​-‍⁠﻿­⃣︀-️\u{E0100}-\u{E01EF}]/u;
/** dropped characters that sit INSIDE a word (soft hyphen, joiners, variation selectors): no word boundary. "Wut" must not match in "Wut&shy;bürger". */
const INNER = /[‌‍⁠­⃣︀-️\u{E0100}-\u{E01EF}]/u;
const COMBINING = /\p{M}/u;
const PUNCT: Readonly<Record<string, string>> = {
  "’": "'", "‘": "'", "‚": "'", "′": "'",
  "“": '"', "”": '"', "„": '"', "«": '"', "»": '"', "″": '"',
  "‐": "-", "‑": "-", "‒": "-", "–": "-", "—": "-", "−": "-",
  "…": "...",
};
const punct = (s: string) => { let out = ""; for (const cp of s) out += PUNCT[cp] ?? cp; return out; };

/**
 * Walks `s` in clusters (a base character with its combining marks) and reports each folded piece: NFC, then NFKC, typographic
 * quotes / dashes / "…" to their plain form, the DROP class removed. `gapBefore` = something that ends a word was dropped since the
 * last piece.
 */
function foldEach(s: string, emit: (lower: string, cased: string, start: number, end: number, gapBefore: boolean) => void): boolean {
  let gap = false;
  const n = s.length;
  let i = 0;
  while (i < n) {
    const code = s.charCodeAt(i);
    if (code < 0x80 && (i + 1 >= n || s.charCodeAt(i + 1) < 0x300)) { // plain ASCII with no combining mark after it: the common case
      const ch = s[i]!;
      if (code <= 0x20) gap = true; // every ASCII character up to the space is whitespace or a control character
      else { emit(ch.toLowerCase(), ch, i, i + 1, gap); gap = false; }
      i++;
      continue;
    }
    const start = i;
    i += code >= 0xd800 && code <= 0xdbff && i + 1 < n ? 2 : 1;
    while (i < n) {
      const cp = String.fromCodePoint(s.codePointAt(i)!);
      if (!COMBINING.test(cp)) break;
      i += cp.length;
    }
    let cased = "";
    for (const cp of punct(punct(s.slice(start, i).normalize("NFC")).normalize("NFKC"))) {
      if (DROP2.test(cp)) { if (!INNER.test(cp)) gap = true; continue; }
      cased += cp;
    }
    if (!cased) continue;
    const lower = cased.toLowerCase();
    emit(lower, lower.length === cased.length ? cased : lower, start, i, gap);
    gap = false;
  }
  return gap;
}
/**
 * The form both sides are compared in: per base character with its combining marks NFC, then NFKC, lower case; no whitespace
 * (incl. NBSP), zero-width characters, soft hyphens, variation selectors, emoji; ’‘‚′ → '  “”„«»″ → "  ‐‑‒–—− → -  … → ...
 */
export function fold(s: string): string {
  let out = "";
  foldEach(s ?? "", (lower) => { out += lower; });
  return out;
}
/** `fold` without the lower-casing (same length as `fold` of the same text). */
function foldCased(s: string): string {
  let out = "";
  foldEach(s ?? "", (_l, cased) => { out += cased; });
  return out;
}

/** elements that end a word and a line of thought; inline elements (SPAN, A, B, I, EM, STRONG, MARK) do not: "f<b>act now</b>adays" */
const BREAK = new Set(["BR", "IMG", "P", "DIV", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "TR", "TD"]);
/** how often the page text was walked (tests count it: a post that comes back on screen must not be walked again) */
export const markStats = { walks: 0 };

/**
 * The text under the roots, in document order, folded, with the way back to the text nodes. Skips script / style / noscript /
 * textarea and our own hosts (`fedo-*`); a root inside another root is read once; stops after `limit` text nodes. Reads only.
 */
export function indexRoots(roots: readonly HTMLElement[], limit = 4000): TextIndex2 {
  markStats.walks++;
  const list: HTMLElement[] = [];
  for (const r of roots) {
    if (!r || list.includes(r)) continue;
    if (roots.some((o) => o && o !== r && typeof o.contains === "function" && o.contains(r))) continue;
    list.push(r);
  }
  try { list.sort((a, b) => (typeof a.compareDocumentPosition === "function" && a.compareDocumentPosition(b) & 2 ? 1 : -1)); } catch { /* keep the given order */ }
  const ix: TextIndex2 = { flat: "", cased: "", at: [], gap: [], roots: list };
  let pending = true;
  let seen = 0;
  const walk = (n: Node, root: number) => {
    for (let c = n.firstChild; c && seen < limit; c = c.nextSibling) {
      if (c.nodeType === 3) {
        seen++;
        const node = c as Text;
        const trailing = foldEach(node.data ?? "", (lower, cased, start, end, gapBefore) => {
          for (let i = 0; i < lower.length; i++) { ix.at.push({ node, start, end, root }); ix.gap.push(i === 0 && (pending || gapBefore)); }
          ix.flat += lower;
          ix.cased += cased;
          pending = false;
        });
        if (trailing) pending = true;
        continue;
      }
      if (c.nodeType !== 1) continue;
      const tag = ((c as Element).tagName ?? "").toUpperCase();
      if (SKIP.has(tag) || tag.startsWith("FEDO-")) { pending = true; continue; }
      const brk = BREAK.has(tag);
      if (brk) pending = true;
      walk(c, root);
      if (brk) pending = true;
    }
  };
  list.forEach((r, i) => { pending = true; walk(r, i); });
  return ix;
}

const WORD = /[\p{L}\p{N}]/u;
const cpAt = (s: string, i: number) => (i >= 0 && i < s.length ? String.fromCodePoint(s.codePointAt(i)!) : "");
const cpBefore = (s: string, i: number) => {
  if (i <= 0) return "";
  const lo = s.charCodeAt(i - 1);
  return lo >= 0xdc00 && lo <= 0xdfff && i >= 2 ? s.slice(i - 2, i) : s[i - 1]!;
};
/** Which text roots (by index in `TextIndex2.roots`) a needle may be found in. undefined = all. */
export type RootFilter = (root: number) => boolean;
/**
 * Words written entirely in capitals (two capital letters or more, no small one): there the shouting IS the finding, so the page
 * must show capitals too. Seen on a real news page: "ROMAN" from an all-caps kicker was marked on "Roman" in the headline.
 */
function shouted(cased: string): boolean {
  if (cased === cased.toLowerCase() || cased !== cased.toUpperCase()) return false;
  let caps = 0;
  for (const cp of cased) if (cp !== cp.toLowerCase() && ++caps >= 2) return true;
  return false;
}
/** The place `i` shows the needle's own letter case (`qc` = the needle folded without lower-casing). */
const sameCase = (ix: TextIndex2, i: number, qc: string) => ix.cased.startsWith(qc, i);
/**
 * Every place of the folded needle `q` that (1) does not start or end inside a word, (2) lies in ONE root and (3) lies in a root the
 * needle may be found in. `openEnd`: the needle was cut in the middle of a word, so its end is not tested.
 */
function candidates(ix: TextIndex2, q: string, openEnd = false, allow?: RootFilter): number[] {
  const out: number[] = [];
  if (!q) return out;
  const head = WORD.test(cpAt(q, 0)), tail = WORD.test(cpBefore(q, q.length));
  for (let i = ix.flat.indexOf(q); i >= 0; i = ix.flat.indexOf(q, i + 1)) {
    const end = i + q.length;
    if (head && i > 0 && !ix.gap[i] && WORD.test(cpBefore(ix.flat, i))) continue;
    if (!openEnd && tail && end < ix.flat.length && !ix.gap[end] && WORD.test(cpAt(ix.flat, end))) continue;
    if (ix.at[i]!.root !== ix.at[end - 1]!.root) continue;
    if (allow && !allow(ix.at[i]!.root)) continue;
    out.push(i);
  }
  return out;
}
const commonSuffix = (a: string, b: string) => { let n = 0; while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++; return n; };
const commonPrefix = (a: string, b: string) => { let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++; return n; };
/**
 * Several places: the one written in the same letter case, then the one whose surroundings fit `before` / `after` best, else the first.
 * A needle in capitals is only found where the page shows capitals (see `shouted`): otherwise it is not found at all.
 */
function pick(ix: TextIndex2, found: readonly number[], q: string, needle: Pick<Needle, "quote" | "before" | "after">): { at: number; how: "exact" | "context" } | undefined {
  const qc = foldCased(needle.quote);
  const cands = qc.length === q.length && shouted(qc) ? found.filter((i) => sameCase(ix, i, qc)) : found;
  if (!cands.length) return undefined;
  if (cands.length === 1) return { at: cands[0]!, how: "exact" };
  let pool = qc.length === q.length ? cands.filter((i) => ix.cased.startsWith(qc, i)) : [];
  if (!pool.length) pool = [...cands];
  const b = fold(needle.before ?? ""), a = fold(needle.after ?? "");
  if (pool.length === 1 || (!b && !a)) return { at: pool[0]!, how: "exact" };
  let best = pool[0]!, bestScore = 0;
  for (const i of pool) {
    const score = commonSuffix(ix.flat.slice(Math.max(0, i - b.length), i), b) + commonPrefix(ix.flat.slice(i + q.length, i + q.length + a.length), a);
    if (score > bestScore) { best = i; bestScore = score; }
  }
  return { at: best, how: bestScore > 0 ? "context" : "exact" };
}

const ELLIPSIS = /…|\.{3,}/;
/** old `evidence` strings: "a … b" = joined parts, a trailing "…" = cut in the middle of a word, "#a #b …" = a list of tags */
function locateLegacy(ix: TextIndex2, needle: Needle, allow?: RootFilter): Found[] {
  const quote = needle.quote.trim();
  const cutEnd = /(?:…|\.{3,})$/.test(quote);
  const parts = quote.split(/…|\.{3,}/);
  let last = -1;
  parts.forEach((p, i) => { if (p.trim()) last = i; });
  const out: Found[] = [];
  const seen = new Set<string>();
  parts.forEach((part, idx) => {
    const tags = ONLY_TAGS.test(part);
    for (const piece of tags ? part.match(TAG) ?? [] : [part]) {
      const q = fold(piece);
      if (q.length < 3) continue;
      const cut = cutEnd && !tags && idx === last;
      const p = pick(ix, candidates(ix, q, cut, allow), q, { quote: piece });
      if (!p) continue;
      let end = p.at + q.length;
      const root = ix.at[p.at]!.root;
      if (cut) while (end < ix.flat.length && !ix.gap[end] && ix.at[end]!.root === root && WORD.test(cpAt(ix.flat, end))) end += cpAt(ix.flat, end).length;
      const id = `${p.at}:${end}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ start: p.at, end, how: end > p.at + q.length ? "extended" : p.how });
    }
  });
  return out;
}
/** share and length a visible start of a cut sentence must have */
const PREFIX_SHARE = 0.6;
const PREFIX_MIN = 20;
/**
 * A sentence the page cut ("Show more"): its longest start that ends at a word boundary, is at least 60 % of the sentence and
 * 20 folded characters long, AND ends exactly where its root ends (a closing "…" of the page is allowed after it).
 */
function locatePrefix(ix: TextIndex2, quote: string, q: string, allow?: RootFilter): Found[] {
  const min = Math.max(PREFIX_MIN, Math.ceil(q.length * PREFIX_SHARE));
  const qc = foldCased(quote);
  const caps = qc.length === q.length && shouted(qc);
  const lens: number[] = [];
  let len = 0;
  const words = quote.trim().split(/\s+/);
  for (const w of words.slice(0, -1)) { len += fold(w).length; if (len > 0 && len < q.length && lens[lens.length - 1] !== len) lens.push(len); }
  for (let k = lens.length - 1; k >= 0; k--) {
    const n = lens[k]!;
    if (n < min) break;
    for (const at of candidates(ix, q.slice(0, n), false, allow)) {
      if (caps && !sameCase(ix, at, qc.slice(0, n))) continue;
      const end = at + n, root = ix.at[at]!.root;
      let rest = end;
      while (rest < ix.flat.length && ix.at[rest]!.root === root) rest++;
      if (/^\.{0,3}$/.test(ix.flat.slice(end, rest))) return [{ start: at, end, how: "prefix" }];
    }
  }
  return [];
}
/**
 * Where the needle is in the indexed text. [] = not found (a normal, silent outcome). No edit distance, no "closest phrase", no
 * sentence guessed for a phrase. An old-style quote (`legacy`) may give several places. `allow` = the text roots the needle may be
 * found in (a span that names its field is only looked for where that field is shown).
 */
export function locate(ix: TextIndex2, needle: Needle, allow?: RootFilter): Found[] {
  try {
    if (!ix.flat || typeof needle?.quote !== "string") return [];
    if (needle.legacy) {
      const got = locateLegacy(ix, needle, allow);
      if (got.length || needle.precision !== "sentence" || ELLIPSIS.test(needle.quote)) return got;
      return locatePrefix(ix, needle.quote, fold(needle.quote), allow);
    }
    const q = fold(needle.quote);
    if (q.length < 2) return [];
    const p = pick(ix, candidates(ix, q, false, allow), q, needle);
    if (p) return [{ start: p.at, end: p.at + q.length, how: p.how }];
    return needle.precision === "sentence" ? locatePrefix(ix, needle.quote, q, allow) : [];
  } catch { return []; }
}

/** A place in the folded text → a live DOM range over the original characters. undefined when it cannot be built. */
export function rangeOf(ix: TextIndex2, f: Pick<Found, "start" | "end">): Range | undefined {
  const a = ix.at[f.start], b = ix.at[f.end - 1];
  if (!a || !b) return undefined;
  try {
    const r = document.createRange();
    r.setStart(a.node, a.start);
    r.setEnd(b.node, b.end);
    return r;
  } catch { return undefined; } // the node changed meanwhile, or no Range support: no mark
}

/**
 * Asked before every registration and before the tip shows: does the range still hold exactly these words, and are they visible?
 * `quote` = the words that were matched (the needle, or the matched part of a cut or old-style quote). Text clipped by a line
 * clamp still has rectangles, but outside its root's box: that counts as not visible. Without layout (the test DOM has no
 * `getClientRects`) only the words are compared.
 */
export function verify(range: Range, quote: string, root: HTMLElement): boolean {
  try {
    if (fold(String(range.toString())) !== fold(quote)) return false;
    if (typeof range.getClientRects !== "function") return true;
    const rects = range.getClientRects();
    if (!rects || !rects.length) return false;
    const box = typeof root.getBoundingClientRect === "function" ? root.getBoundingClientRect() : undefined;
    if (!box || (!box.width && !box.height)) return true; // a root without a box of its own (display: contents): cannot tell
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i]!;
      if (Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top) > 1 && Math.min(r.right, box.right) - Math.max(r.left, box.left) > 0) return true;
    }
    return false;
  } catch { return false; }
}

/** One registered mark: what the hit test and the tip need. `quote` = the words the ranges were verified against. */
export interface Placed { owner: string; kind: MarkKind; thin: boolean; key?: string; quote: string; provider: "rules" | "model"; root: HTMLElement; ranges: Range[] }
const HIT_ORDER: readonly MarkKind[] = ["wording", "advert", "claim"];
/**
 * Highlights have no events: which mark is under the pointer? Only marks of the post under the pointer are looked at; the pointer
 * must be ON the text block the mark was matched in and inside its visible box (clipped text has rectangles where a picture is drawn).
 */
export function hitTest(x: number, y: number, target: EventTarget | null, placed: readonly Placed[]): Placed | undefined {
  try {
    const node = target as (Node & { closest?: Element["closest"]; parentElement?: Element | null }) | null;
    const el = (node && typeof node.closest === "function" ? node : node?.parentElement) as Element | null | undefined;
    if (!el || typeof el.closest !== "function" || !placed.length) return undefined;
    const post = el.closest("[data-fedo-id]")?.getAttribute("data-fedo-id");
    const part = el.closest("[data-fedo-part]")?.getAttribute("data-fedo-part");
    if (!post && !part) return undefined;
    for (const kind of HIT_ORDER) {
      for (const m of placed) {
        if (m.kind !== kind || (m.owner !== post && m.owner !== part)) continue;
        if (!m.root.contains(el)) continue;
        const box = m.root.getBoundingClientRect();
        if ((box.width || box.height) && (x < box.left || x > box.right || y < box.top || y > box.bottom)) continue;
        if (rectAt(m, x, y)) return m;
      }
    }
  } catch { /* a detached node, no layout: nothing under the pointer */ }
  return undefined;
}
/** The line rectangle of the mark that holds the point (the tip is placed next to it). */
export function rectAt(m: Pick<Placed, "ranges">, x: number, y: number): DOMRect | undefined {
  for (const range of m.ranges) {
    if (typeof range.getClientRects !== "function") continue;
    const rects = range.getClientRects();
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i]!;
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return r;
    }
  }
  return undefined;
}

// ── the look: ONE constant sheet for all themes, the theme picks the highlight NAME ──────────────────

export type MarkWhat = "w" | "w-thin" | "claim" | "advert" | "active";
/** l / d = a light / dark PAGE, lc / dc = the same for colour-blind readers */
export type MarkTheme = "l" | "d" | "lc" | "dc";
const WHATS: readonly MarkWhat[] = ["w", "w-thin", "claim", "advert", "active"];
const THEMES: readonly MarkTheme[] = ["l", "d", "lc", "dc"];
/** [wording, claim, advert wash, advert line, active] */
const INK: Record<MarkTheme, readonly [string, string, string, string, string]> = {
  l: ["#ea5f22", "#636366", "#bf8700", "#7a5600", "#0b0b0f"],
  d: ["#ff8a4c", "#9a9aa0", "#ffc940", "#ffd262", "#f5f5f7"],
  lc: ["#d55e00", "#636366", "#c28500", "#8a5f00", "#0b0b0f"],
  dc: ["#ff8a3d", "#9a9aa0", "#f5c542", "#ffd76a", "#f5f5f7"],
};
/**
 * The declarations of one look. Longhands only, never `color`, nothing outside background-color / text-decoration-*: a highlight
 * can never move a glyph or recolour the page's text. Every look has a background-color, so a browser that drops the line style
 * still shows something. Light fills are 20 %, not more: X's link blue inside a stronger fill becomes unreadable.
 */
function look(what: MarkWhat, th: MarkTheme): string {
  const dark = th.startsWith("d");
  const [w, claim, adWash, adLine, active] = INK[th];
  const line = (style: string, color: string, px: string) => `text-decoration-line:underline;text-decoration-style:${style};text-decoration-color:${color};text-decoration-thickness:${px};`;
  switch (what) {
    case "w": return `background-color:${w}${dark ? "5c" : "33"};`;
    case "w-thin": return `background-color:${w}${dark ? "1f" : "14"};${line("solid", w, "2px")}`;
    case "claim": return `background-color:${claim}${dark ? "1f" : "14"};${line("wavy", claim, "1.5px")}text-decoration-skip-ink:none;`;
    case "advert": return `background-color:${adWash}${dark ? "24" : "1f"};${line("dotted", adLine, "2px")}`;
    default: return `background-color:${active}${dark ? "2e" : "26"};`;
  }
}
export const markName = (what: MarkWhat, th: MarkTheme) => `fedo-${what}-${th}`;
export const markTheme = (dark: boolean, cb: boolean): MarkTheme => `${dark ? "d" : "l"}${cb ? "c" : ""}` as MarkTheme;
/** 20 rules: 5 looks × 4 themes. */
export const MARK_CSS: string = WHATS.map((what) => THEMES.map((th) => `::highlight(${markName(what, th)}){${look(what, th)}}`).join("")).join("");
/** a wording phrase inside a claim sentence shows the fill AND the wavy line; the phrase the reader clicked is on top */
const PRIORITY: Record<MarkWhat, number> = { claim: 0, advert: 1, w: 2, "w-thin": 2, active: 3 };

const MARKS_SHEET = "marks2";
let markPath: StylePath | undefined;
/**
 * Can a mark be painted on this page? Installs `MARK_CSS` on first use. "off" = no Highlight API, or the page took none of our
 * rules (then nothing is registered and the panel behaves as in a browser without the API).
 */
export function markStyle(): StylePath {
  if (!canMark()) { say("off"); return "off"; }
  try {
    // the page threw our rules out (a rebuilt <html>, a reset of the adopted sheets): put them back before anything is registered
    if (markPath === "style" && styleEls.get(MARKS_SHEET)?.isConnected === false) markPath = undefined;
    if (markPath === "sheet" && !sheets.has(MARKS_SHEET)) markPath = undefined;
    if (markPath === "sheet" && ![...document.adoptedStyleSheets].includes(sheets.get(MARKS_SHEET)!)) markPath = undefined;
  } catch { markPath = undefined; }
  if (markPath === undefined) { markPath = install(MARKS_SHEET, MARK_CSS); say(markPath); }
  return markPath;
}
/** Forget what `markStyle` found (tests; a page that replaced its document). */
export function forgetMarkStyle(): void { markPath = undefined; }

/** Put one range into the shared highlight of its look. Returns the highlight's name, undefined when marks are off. */
export function addMark(what: MarkWhat, th: MarkTheme, range: Range): string | undefined {
  try {
    if (markStyle() === "off") return undefined;
    const name = markName(what, th);
    let h = CSS.highlights.get(name);
    if (!h) { h = new Highlight(); h.priority = PRIORITY[what]; CSS.highlights.set(name, h); }
    h.add(range);
    return name;
  } catch { return undefined; }
}
/** Take one range out again; an empty highlight is unregistered. Only our own names are touched. */
export function removeMark(name: string, range: Range): void {
  try {
    if (!canMark() || !name.startsWith("fedo-")) return;
    const h = CSS.highlights.get(name);
    if (!h) return;
    h.delete(range);
    if (h.size === 0) CSS.highlights.delete(name);
  } catch { /* nothing registered */ }
}

// ── the legend ───────────────────────────────────────────────────────────────────────────────────────

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/**
 * Three samples styled exactly like the marks + the sentence `mark.legend`. Self-contained HTML (inline styles only), safe in a
 * shadow root and in the popup. `dark` = the brightness of the page the marks are painted on.
 */
export function legendHtml(lang: Lang, dark: boolean, cb: boolean): string {
  const th = markTheme(dark, cb);
  const sample = (what: MarkWhat, name: string) =>
    `<span style="white-space:nowrap;margin-right:12px"><span aria-hidden="true" style="${look(what, th)}padding:0 3px;border-radius:2px">Aa</span> ${esc(name)}</span>`;
  return `<span data-fedo-legend="" style="display:block;line-height:1.6">` +
    sample("w", t(lang, "mark.wording")) + " " + sample("claim", t(lang, "mark.claim")) + " " + sample("advert", t(lang, "mark.advert")) +
    `<span style="display:block;opacity:.8">${esc(t(lang, "mark.legend"))}</span></span>`;
}
