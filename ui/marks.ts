/**
 * Marks in the post text, always on (Contra round 2): the controller.
 *
 * What it decides: which words of a result are worth a mark (`planMarks`), where they are in the page (`ui/mark.ts`: exact words or
 * nothing), how many a post may carry (`capMarks`), and when they are registered (only for posts on screen, never for a covered,
 * dimmed or pending post). What it never does: change the page. A mark is a `Range` in a named `Highlight`; no node, no attribute,
 * no style is written. A mark says "look at this wording", never "this is false", and nothing about the author.
 *
 * Three looks: a filled marker for exact loaded words, a wavy line for the claim that can be checked (the claim's whole sentence only
 * while the result is open), a dotted line for advertising or bait. A whole rated sentence gets only a thin line. Text roots are the elements the scraper marked with `data-fedo-part`;
 * without one, a post is only searched while the reader has its result open (never the whole post in always-on mode: names,
 * counters and the quoted post would be in the haystack).
 */
import type { AnalysisResult, FeatureFlags, Signal, SignalKey, SpanField } from "@contracts";
import { DOM_MARKS, adLabel } from "@contracts";
import { t, type Lang } from "./i18n";
import { loudTechniques, topClaim } from "./buddy-logic";
import { darkBehind } from "./theme";
import {
  addMark, canMark, fold, indexRoots, locate, markKindOf, markStyle, markTheme, rangeOf, removeMark, verify,
  type Found, type MarkKind, type MarkTheme, type Needle, type Placed, type RootFilter, type TextIndex2,
} from "./mark";
import { createHover, createTip, tipHtml, type Hover, type TipBlock } from "./tip";

/** why a technique's quote is not marked in the page (the panel prints one line for it) */
export type Missing = "notShown" | "inPicture" | "spoken" | "notInText";
export interface MarkerOptions {
  lang(): Lang;
  minScore(): number;
  /** the reader's setting; calm mode passes "open" */
  mode(): "always" | "open" | "off";
  colorBlind(): boolean;
  features(): FeatureFlags;
  cloud(): boolean;
}
export interface MarkerState {
  anchor: HTMLElement;
  /** undefined while pending or failed */
  result?: AnalysisResult;
  onScreen: boolean;
  /** the reader has this post's result open (panel, hud card, focus, buddy "why") */
  open: boolean;
  /** covered, dimmed, pending: never marked */
  blocked: boolean;
}
export interface Marker {
  /** the browser can paint marks AND the page accepted our style rules */
  can(): boolean;
  /** call after every render and whenever onScreen / open / blocked changes. Cheap when nothing changed. */
  update(itemId: string, s: MarkerState): void;
  drop(itemId: string): void;
  /**
   * the quote of this technique was looked for and is not in the visible text: why. undefined = found, or not looked for.
   * Call `update()` for the item first; a post that was not searched yet is searched here (once, cached).
   */
  missing(itemId: string, key: string): Missing | undefined;
  /** technique row clicked: its phrase gets the "active" highlight; undefined clears it. Returns the first range (to scroll to). */
  focus(itemId: string, key: string | undefined): Range | undefined;
  clear(): void;
}
export { legendHtml } from "./mark";

// ── the numbers (design choices, not measurements) ───────────────────────────────────────────────────

/**
 * A whole sentence a model rated may carry the thin line without a click. Why: in Cloud mode a technique found without a word-list
 * hit has only a sentence span; without this most flagged posts would show nothing in the text until clicked.
 */
export const SENTENCE_ALWAYS = true;
/** per post */
export const MAX_MARKS = 5;
export const MAX_WORDING = 3;
/** posts of this many words or fewer carry at most `SHORT_POST_MARKS` */
export const SHORT_POST_WORDS = 12;
export const SHORT_POST_MARKS = 2;
/** filled marks cover at most this share of their text block */
export const FILL_SHARE = 0.35;
/** a filled (or dotted) mark is a phrase of at most this many words */
export const PHRASE_WORDS = 6;
/** the always-on thin sentence: at most this long, and under this share of its text block */
export const SENTENCE_WORDS = 25;
export const SENTENCE_SHARE = 0.6;
/** whole-page articles (more than `POST_ROOTS` text blocks): per paragraph and per article */
export const ARTICLE_PER_ROOT = 2;
export const ARTICLE_TOTAL = 12;
const POST_ROOTS = 2;
/** after the page changed text under a mark: wait this long, then match again */
const REMATCH_MS = 100;
const REPORT_EVERY_MS = 5000;
const DARK_TTL_MS = 1000;
/** a text root whose marks were taken away by page changes this often within this time is left alone (no mark, no observer) */
const NOISY_MAX = 3;
const NOISY_MS = 5000;
const HEADING = "h1,h2,h3,h4,h5,h6,[role=heading]";
/** Is this text root a headline (the element itself, an ancestor or a descendant is a heading)? A `title` span is only looked for there. */
function isHeading(el: HTMLElement): boolean {
  try { return /^H[1-6]$/.test((el.tagName ?? "").toUpperCase()) || el.getAttribute("role") === "heading" || !!el.closest?.(HEADING) || !!el.querySelector?.(HEADING); }
  catch { return false; }
}

/** The offset in the item's text at which this text root's words begin (`data-fedo-at`, written by the scraper on web pages). */
function offsetOf(el: HTMLElement): number | undefined {
  try {
    const raw = el.getAttribute(DOM_MARKS.at);
    if (raw === null || !/^\d+$/.test(raw)) return undefined;
    return Number(raw);
  } catch { return undefined; }
}

// ── which marks a result gives ───────────────────────────────────────────────────────────────────────

export interface Planned {
  kind: MarkKind;
  /** the technique; missing for the claim sentence and for the advertising evidence */
  key?: SignalKey;
  score: number;
  provider: "rules" | "model";
  needle: Needle;
  field?: SpanField;
  /** where the words begin in their field (`TextSpan.start`): with the scraper's offset marks it names the one text root they came from */
  start?: number;
  /** not searched in the page text: why */
  skip?: Missing;
  /** a technique below the display line: only while the result is open, thin */
  weak?: boolean;
  /** the sentence of the claim the fact-check button belongs to */
  claimSentence?: boolean;
  /** the evidence of `result.ad` */
  ad?: boolean;
}

const FIELD_SKIP: Partial<Record<SpanField, Missing>> = { image: "inPicture", alt: "inPicture", captions: "spoken", spoken: "spoken", quoted: "notShown" };

/**
 * Pure. Wording / advert needles from the techniques at or above the threshold (their `spans`, else ONE old-style needle from
 * `evidence`), the strongest claim's sentence, the advertising evidence, and the weak signal. Strongest first within a kind.
 * `possible_ai_slop`, `synthetic_media` and topics never give a mark.
 */
export function planMarks(result: AnalysisResult, o: Pick<MarkerOptions, "minScore">): Planned[] {
  const out: Planned[] = [];
  const legacyProvider: Planned["provider"] = result.source === "local" || result.source === "mock" ? "rules" : "model";
  const claim = topClaim(result);
  const claimFold = claim ? fold(claim.text) : "";
  const seen = new Set<string>();
  const push = (p: Planned) => {
    const id = `${p.kind}|${p.weak ? "w" : ""}|${fold(p.needle.quote)}`;
    if (seen.has(id)) return;
    seen.add(id);
    out.push(p);
  };
  const fromSignal = (s: Signal, weak: boolean) => {
    const kind = markKindOf(s.key);
    if (!kind) return;
    const spans = Array.isArray(s.spans) ? s.spans.filter((sp) => sp && typeof sp.quote === "string" && sp.quote.trim()).slice(0, 3) : [];
    for (const sp of spans) {
      const skip = FIELD_SKIP[sp.field];
      if (kind === "claim" && !skip && claimFold && fold(sp.quote) === claimFold) continue; // the claim sentence itself: planned below
      push({
        kind, key: s.key, score: s.score, provider: sp.provider === "model" ? "model" : "rules", field: sp.field, skip, weak: weak || undefined,
        ...(Number.isInteger(sp.start) && sp.start! >= 0 ? { start: sp.start } : {}),
        needle: { quote: sp.quote, before: sp.before, after: sp.after, precision: sp.precision === "phrase" ? "phrase" : "sentence" },
      });
    }
    const ev = typeof s.evidence === "string" ? s.evidence.trim() : "";
    if (!spans.length && ev) push({ kind, key: s.key, score: s.score, provider: legacyProvider, weak: weak || undefined, needle: { quote: ev, precision: "sentence", legacy: true } });
  };
  const loud = loudTechniques(result, o.minScore()).filter((s) => s.key !== "possible_ai_slop");
  for (const s of loud) fromSignal(s, false);
  if (claim) push({ kind: "claim", score: claim.score, provider: "rules", claimSentence: true, needle: { quote: claim.text, precision: "sentence" } });
  const ad = result.ad;
  const adText = ad && typeof ad.evidence === "string" ? ad.evidence.trim() : "";
  if (ad && adText && (ad.kind === "hidden" || (ad.kind === "labelled" && ad.by === "author"))) {
    // a model's finding carries the commercial technique's old-style quote (a cut sentence): never a filled or always-on mark
    const model = ad.provider === "model";
    push({ kind: "advert", score: 1, provider: model ? "model" : "rules", ad: true, needle: model ? { quote: adText, precision: "sentence", legacy: true } : { quote: adText, precision: "phrase" } });
  }
  const weak = result.weakSignal;
  if (weak && !loud.some((s) => s.key === weak.key)) fromSignal(weak, true);
  return out;
}

// ── how many a post may carry ────────────────────────────────────────────────────────────────────────

/** the highlight a mark goes into (never "active": that is the reader's click) */
export type Draw = "w" | "w-thin" | "claim" | "advert";
export interface CapItem {
  what: Draw;
  key?: string;
  score: number;
  /** folded characters the mark covers */
  chars: number;
  /** index of its text block */
  root: number;
  claimSentence?: boolean;
  /** a claim phrase inside the claim sentence: rides along with it, not counted */
  inClaim?: boolean;
}
export interface CapText {
  /** words of the post's text */
  words: number;
  /** folded characters per text block */
  rootChars: readonly number[];
  /** a whole-page article: per-paragraph limits instead of the per-post ones */
  article?: boolean;
}

/**
 * Pure. Per post at most 5 marks: up to 3 wording (one per technique, a second for the strongest when room is left), 1 claim
 * sentence (+ its phrase spans inside that sentence), 1 advert; a post of 12 words or fewer: 2. Filled marks cover at most 35 % of
 * their text block (the weakest fill goes first). Articles: at most 2 per paragraph and 12 in all. Returns the kept ones in input order.
 */
export function capMarks<T extends CapItem>(cands: readonly T[], text: CapText): T[] {
  const byScore = (list: readonly T[]) => list.map((c, i) => ({ c, i })).sort((a, b) => b.c.score - a.c.score || a.i - b.i).map((x) => x.c);
  const claims = cands.filter((c) => c.what === "claim");
  const sentence = claims.find((c) => c.claimSentence);
  const riders = sentence ? claims.filter((c) => c !== sentence && c.inClaim) : [];
  const loose = byScore(claims.filter((c) => c !== sentence && !riders.includes(c)));
  let picked: T[] = [];
  if (text.article) {
    const perRoot = new Map<number, number>();
    for (const c of byScore(cands.filter((x) => !riders.includes(x)))) {
      if (picked.length >= ARTICLE_TOTAL) break;
      const n = perRoot.get(c.root) ?? 0;
      if (n >= ARTICLE_PER_ROOT) continue;
      perRoot.set(c.root, n + 1);
      picked.push(c);
    }
  } else {
    const wording = byScore(cands.filter((c) => c.what === "w" || c.what === "w-thin"));
    const firsts: T[] = [];
    const keys = new Set<string>();
    for (const w of wording) {
      const k = w.key ?? "";
      if (keys.has(k)) continue;
      keys.add(k);
      firsts.push(w);
    }
    const advert = byScore(cands.filter((c) => c.what === "advert"))[0];
    const max = text.words <= SHORT_POST_WORDS ? SHORT_POST_MARKS : MAX_MARKS;
    // the order in which a short post's two places are given out: the strongest wording, the claim, the advert, then more wording
    const order = [firsts[0], sentence ?? loose[0], advert, ...firsts.slice(1, MAX_WORDING)].filter((c): c is T => !!c);
    picked = order.slice(0, max);
    const strongest = firsts[0];
    const second = strongest ? wording.find((w) => w !== strongest && (w.key ?? "") === (strongest.key ?? "")) : undefined;
    if (second && picked.length < max && picked.filter((c) => c.what === "w" || c.what === "w-thin").length < MAX_WORDING) picked.push(second);
  }
  // coverage: a post painted over is no mark any more
  const roots = new Set(picked.map((c) => c.root));
  for (const root of roots) {
    const total = text.rootChars[root] ?? 0;
    if (!total) continue;
    for (;;) {
      const fills = picked.filter((c) => c.what === "w" && c.root === root);
      if (!fills.length || fills.reduce((n, c) => n + c.chars, 0) <= FILL_SHARE * total) break;
      const weakest = fills.reduce((a, b) => (b.score <= a.score ? b : a));
      picked = picked.filter((c) => c !== weakest);
    }
  }
  if (sentence && picked.includes(sentence)) picked.push(...riders);
  return cands.filter((c) => picked.includes(c));
}

// ── the controller ───────────────────────────────────────────────────────────────────────────────────

interface Hit { found: Found; /** the folded words that were matched (what `verify` compares with) */ part: string; root: number; words: number; chars: number; share: number }
interface Entry {
  p: Planned;
  hits: Hit[];
  searched: boolean;
  /** found, but not visible when it was to be registered (clipped by a line clamp, hidden): counts as not shown */
  hidden: boolean;
  /** lies inside the claim sentence */
  inClaim: boolean;
}
interface Sel extends CapItem { entry: Entry; e: number; h: number; hit: Hit }
interface Drawn extends Placed { name: string; entry: Entry; /** the look it was drawn in (what is behind ITS text root) */ th: MarkTheme }
interface Item {
  id: string;
  anchor: HTMLElement;
  result?: AnalysisResult;
  minScore: number;
  onScreen: boolean;
  open: boolean;
  blocked: boolean;
  /** signature of the needles: unchanged → no new search */
  sig: string;
  entries: Entry[];
  partial: boolean;
  flagged: boolean;
  /** the cached search: the index (with the text nodes), the raw text of each root when it was matched */
  ix?: TextIndex2;
  rootText: string[];
  rootChars: number[];
  words: number;
  rootsKind?: "parts" | "anchor" | "none";
  /** look for `data-fedo-part` elements again (the post came on screen, was opened, or changed) */
  lookAgain: boolean;
  /** compare the roots' text with the cached one before ranges are built from the cache */
  checkText: boolean;
  drawn: Drawn[];
  drawSig?: string;
  focusKey?: string;
  watch: Map<HTMLElement, MutationObserver>;
  /** how often the page changed text under a mark of this root lately · the roots that are left alone because of it (see NOISY_MAX) */
  noisy: Map<HTMLElement, { n: number; at: number }>;
  quiet: Set<HTMLElement>;
  timer?: ReturnType<typeof setTimeout>;
  /** always-on marks at the last selection, and whether one was ever tried (for the debug line) */
  always: number;
  tried: boolean;
}

const alive = (el: Node | null | undefined) => !!el && (el as Node).isConnected !== false;
const countWords = (s: string) => { const w = s.trim(); return w ? w.split(/\s+/).length : 0; };

export function createMarker(o: MarkerOptions): Marker {
  const items = new Map<string, Item>();
  let hover: Hover | undefined;
  let focusId: string | undefined;
  let active: { name: string; range: Range }[] = [];
  let said = "", saidAt = -Infinity, registeredOnce = false;

  /**
   * The look of a mark follows what is BEHIND its text root (the first ancestor with a background colour), never the page body
   * alone and never the reader's own light / dark choice: a headline on a dark header of a light page needs the dark-page fill.
   * Read-only, cached per root for a second.
   */
  const darkOf = new WeakMap<HTMLElement, { dark: boolean; at: number }>();
  function themeOf(root: HTMLElement): MarkTheme {
    const now = Date.now();
    let c = darkOf.get(root);
    if (!c || now - c.at > DARK_TTL_MS) {
      let dark = false;
      try { dark = darkBehind(root); } catch { dark = false; }
      c = { dark, at: now };
      darkOf.set(root, c);
    }
    return markTheme(c.dark, !!o.colorBlind());
  }
  const can = () => canMark() && markStyle() !== "off";

  // on-screen state of single text roots (articles: the anchor is the headline, the paragraphs are elsewhere)
  const rootOn = new WeakMap<Element, boolean>();
  const rootOwner = new WeakMap<Element, string>();
  let io: IntersectionObserver | undefined;
  function watchScreen(it: Item) {
    if (typeof IntersectionObserver !== "function" || !it.ix) return;
    try {
      io ??= new IntersectionObserver((list) => {
        const touched = new Set<string>();
        for (const e of list) {
          rootOn.set(e.target, e.isIntersecting);
          const id = rootOwner.get(e.target);
          if (id) touched.add(id);
        }
        for (const id of touched) { const item = items.get(id); if (item) { item.checkText = true; apply(item); } }
      });
      for (const r of it.ix.roots) { rootOwner.set(r, it.id); io.observe(r); }
    } catch { /* no observer: every root counts as on screen */ }
  }
  function unwatchScreen(it: Item) {
    if (!io || !it.ix) return;
    for (const r of it.ix.roots) { try { io.unobserve(r); } catch { /* gone */ } rootOn.delete(r); rootOwner.delete(r); }
  }
  const inPost = (it: Item, root: HTMLElement) => root === it.anchor || (typeof it.anchor.contains === "function" && it.anchor.contains(root));
  /** a text block inside the post follows the post; a block elsewhere (an article's paragraph) follows its own observer */
  function rootVisible(it: Item, root: HTMLElement): boolean {
    const seen = rootOn.get(root);
    return inPost(it, root) ? it.onScreen && seen !== false : seen ?? it.onScreen;
  }
  /** an article whose headline (the anchor) scrolled away still has paragraphs on screen */
  const partOnScreen = (it: Item) => !!it.ix && it.rootsKind === "parts" && it.ix.roots.some((r) => rootOn.get(r) === true && !inPost(it, r));

  function partRoots(id: string): HTMLElement[] {
    try { return [...document.querySelectorAll<HTMLElement>(`[${DOM_MARKS.part}]`)].filter((el) => el.getAttribute(DOM_MARKS.part) === id); }
    catch { return []; }
  }
  function forget(it: Item) {
    unwatchScreen(it);
    it.ix = undefined;
    it.rootText = [];
    it.rootChars = [];
    it.words = 0;
    it.rootsKind = undefined;
    it.lookAgain = true;
    it.drawSig = undefined; // whatever is registered was built from the old search: the next apply() replaces it
    for (const e of it.entries) { e.hits = []; e.searched = false; e.hidden = false; e.inClaim = false; }
  }
  /**
   * The cached search of an item, made when needed. `allowAnchor`: the result is open, so a post without marked text blocks is
   * searched as a whole (round 1's behaviour). Returns false when there is nothing to draw from.
   */
  function search(it: Item, allowAnchor: boolean): boolean {
    const usable = !!it.ix && it.ix.roots.every(alive);
    if (usable && it.rootsKind === "parts") return true;
    if (usable && !it.lookAgain) return allowAnchor;
    if (!usable && it.rootsKind === "none" && !it.lookAgain && !allowAnchor) return false;
    it.lookAgain = false;
    let roots = partRoots(it.id);
    let kind: Item["rootsKind"] = "parts";
    if (!roots.length) {
      if (usable) return allowAnchor; // still the whole post
      if (!allowAnchor || !alive(it.anchor)) { forget(it); it.lookAgain = false; it.rootsKind = "none"; return false; }
      roots = [it.anchor];
      kind = "anchor";
    }
    forget(it);
    it.lookAgain = false;
    const ix = indexRoots(roots);
    it.ix = ix;
    it.rootsKind = kind;
    it.rootText = ix.roots.map((r) => r.textContent ?? "");
    it.rootChars = ix.roots.map(() => 0);
    for (const a of ix.at) it.rootChars[a.root] = (it.rootChars[a.root] ?? 0) + 1;
    it.words = it.rootText.reduce((n, s) => n + countWords(s), 0);
    // a span that names the headline as its field is only looked for in a headline root (when the page has one among the roots)
    const heads = ix.roots.map(isHeading);
    const inTitle = heads.some(Boolean) ? (root: number) => !!heads[root] : undefined;
    // a span of the text that says where it begins is only looked for in the text root that holds this place (the scraper writes
    // each root's own beginning on it). Before the first such root (a teaser's kicker is no root) there is no place: no mark.
    const ats = ix.roots.map(offsetOf);
    const inText = (start: number | undefined): RootFilter | undefined => {
      if (start === undefined || !ats.some((a) => a !== undefined)) return undefined;
      let own = -1, ownAt = -1;
      ats.forEach((a, root) => { if (a !== undefined && a <= start && a > ownAt) { own = root; ownAt = a; } });
      return (root) => root === own;
    };
    for (const e of it.entries) {
      if (e.p.skip) continue;
      e.searched = true;
      e.hits = locate(ix, e.p.needle, e.p.field === "title" ? inTitle : e.p.field === "text" ? inText(e.p.start) : undefined).map((found) => {
        const root = ix.at[found.start]!.root;
        const chars = found.end - found.start;
        return { found, part: ix.flat.slice(found.start, found.end), root, chars, words: countWords(e.p.needle.quote), share: chars / Math.max(1, it.rootChars[root] ?? 0) };
      });
    }
    const sentence = it.entries.find((e) => e.p.claimSentence)?.hits[0];
    if (sentence) for (const e of it.entries) e.inClaim = !e.p.claimSentence && e.hits.some((h) => h.found.start >= sentence.found.start && h.found.end <= sentence.found.end);
    watchScreen(it);
    return true;
  }

  /** What to draw: `always` = without a click (budgeted), `open` = everything that was found while the reader looks at the result. */
  function select(it: Item, always: boolean, open: boolean): Sel[] {
    const exact = (h: Hit) => h.found.how === "exact" || h.found.how === "context";
    const all: (Sel & { on?: Draw; sentenceOk?: boolean })[] = [];
    it.entries.forEach((entry, e) => entry.hits.forEach((hit, h) => {
      const p = entry.p;
      const phrase = p.needle.precision === "phrase" && !p.needle.legacy && exact(hit) && hit.words <= PHRASE_WORDS;
      let what: Draw, on: Draw | undefined, sentenceOk = false;
      if (p.weak) what = "w-thin";
      // The claim SENTENCE is never drawn without a click: a sentence that can be checked is not a finding, and on many ordinary
      // posts with a number or a name it was the one wavy line although nothing was found. It is drawn while the result is open
      // (`open` returns all) or focused. A claim PHRASE of a technique at or above the reader's threshold keeps its always-on mark.
      else if (p.kind === "claim") { what = "claim"; if (!p.needle.legacy && exact(hit) && phrase && !p.claimSentence) on = "claim"; }
      else if (phrase) what = on = p.kind === "advert" ? "advert" : "w";
      else {
        what = "w-thin";
        sentenceOk = SENTENCE_ALWAYS && p.needle.precision === "sentence" && !p.needle.legacy && exact(hit) && hit.words <= SENTENCE_WORDS && hit.share < SENTENCE_SHARE;
      }
      all.push({ entry, e, h, hit, what, on, sentenceOk, key: p.key, score: p.score, chars: hit.chars, root: hit.root, claimSentence: p.claimSentence, inClaim: entry.inClaim });
    }));
    let kept: Sel[] = [];
    if (always && it.rootsKind === "parts" && !it.partial) {
      const cands = all.filter((c) => c.on);
      // ONE whole sentence at most: of the strongest technique that has no phrase mark of its own
      const withPhrase = new Set(cands.filter((c) => c.what !== "claim").map((c) => c.key ?? ""));
      const sentence = all.find((c) => c.sentenceOk && !withPhrase.has(c.key ?? ""));
      const pool = all.filter((c) => c.on || c === sentence);
      kept = capMarks(pool, { words: it.words, rootChars: it.rootChars, article: (it.ix?.roots.length ?? 0) > POST_ROOTS });
      it.always = kept.length;
    } else if (always) it.always = 0;
    if (always) it.tried = true;
    if (open) return all;
    if (it.focusKey) for (const c of all) if (c.key === it.focusKey && !kept.includes(c)) kept.push(c);
    return kept;
  }

  function allDrawn(): Drawn[] {
    const out: Drawn[] = [];
    for (const it of items.values()) out.push(...it.drawn);
    return out;
  }
  function tipFor(first: Placed, second: Placed | undefined): string | undefined {
    const blocks: TipBlock[] = [];
    for (const d of [first, second] as (Drawn | undefined)[]) {
      const it = d && items.get(d.owner);
      if (!d || !it || !d.entry) continue;
      const p = d.entry.p;
      const ad = it.result?.ad;
      const adMark = !!ad && p.kind === "advert" && (!!p.ad || p.key === "commercial_persuasion");
      // a notice that rests on a model's answer is an estimate: the tip's title says so, like the chip
      const adName = ad && adMark ? (ad.provider === "model" && ad.kind !== "open" && ad.by !== "platform" ? t(o.lang(), "article.estimate", { label: adLabel(ad.kind, o.lang()) }) : adLabel(ad.kind, o.lang())) : undefined;
      blocks.push({
        kind: p.kind, key: p.key, provider: p.provider, thin: d.thin, weak: p.weak,
        label: adName,
        cue: p.kind === "claim" && (p.claimSentence ? it.entries.some((e) => e.p.key === "factual_claim" && e.inClaim && e.hits.length > 0) : p.key === "factual_claim"),
      });
    }
    return blocks.length ? tipHtml(blocks, { lang: o.lang(), factCheck: !!o.features().factCheck }) : undefined;
  }
  function syncHover() {
    const list = allDrawn();
    if (!hover && !list.length) return;
    hover ??= createHover({ html: tipFor, tip: () => createTip({ colorBlind: () => !!o.colorBlind() }) });
    hover.set(list);
  }
  function clearActive() {
    for (const a of active) removeMark(a.name, a.range);
    active = [];
  }
  function syncActive() {
    clearActive();
    const it = focusId ? items.get(focusId) : undefined;
    if (!it || !it.focusKey) return;
    for (const d of it.drawn) {
      if (d.key !== it.focusKey) continue;
      for (const range of d.ranges) { const name = addMark("active", d.th, range); if (name) active.push({ name, range }); }
    }
  }
  /** One debug line per page: how many flagged posts show a mark without a click (nobody measured it before a real browser run). */
  function report() {
    try {
      let n = 0, registered = 0, notFound = 0, flagged = 0, withAlwaysOn = 0;
      for (const it of items.values()) {
        if (!it.result) continue;
        n++;
        registered += it.drawn.length;
        notFound += it.entries.filter((e) => e.searched && !e.hits.length).length;
        if (it.flagged && it.tried) { flagged++; if (it.always > 0) withAlwaysOn++; }
      }
      if (registered) registeredOnce = true;
      if (!registeredOnce) return;
      const numbers = { items: n, registered, notFound, flagged, withAlwaysOn };
      const line = JSON.stringify(numbers);
      const now = Date.now();
      if (line === said || now - saidAt < REPORT_EVERY_MS) return;
      said = line;
      saidAt = now;
      console.debug("[fedo:ui] marks plan", numbers);
    } catch { /* no console */ }
  }

  function unwatchText(it: Item, root?: HTMLElement) {
    for (const [r, mo] of it.watch) {
      if (root && r !== root) continue;
      try { mo.disconnect(); } catch { /* gone */ }
      it.watch.delete(r);
    }
  }
  /** The page changed text under a mark: its ranges go NOW (a live range over several text nodes can grow), the new match comes later. */
  function onMutation(it: Item, root: HTMLElement) {
    if (items.get(it.id) !== it || it.quiet.has(root)) return;
    // a root whose text keeps changing (a live counter, a player inside a figure) would be matched again ten times a second, for
    // ever: after NOISY_MAX times within NOISY_MS it is left alone until the result changes or the reader opens it
    // (counted once per watch: a late callback of an observer that is already disconnected takes no mark away)
    if (it.watch.has(root)) {
      const now = Date.now();
      const seen = it.noisy.get(root);
      const count = seen && now - seen.at <= NOISY_MS ? seen : { n: 0, at: now };
      count.n++;
      it.noisy.set(root, count);
      if (count.n >= NOISY_MAX) it.quiet.add(root);
    }
    for (const d of it.drawn) if (d.root === root) for (const range of d.ranges) removeMark(d.name, range);
    it.drawn = it.drawn.filter((d) => d.root !== root);
    it.drawSig = undefined;
    unwatchText(it, root);
    syncActive();
    syncHover();
    it.timer ??= setTimeout(() => {
      it.timer = undefined;
      if (items.get(it.id) !== it) return;
      forget(it);
      apply(it);
    }, REMATCH_MS);
  }
  function watchText(it: Item) {
    const marked = new Set(it.drawn.map((d) => d.root).filter((r) => !it.quiet.has(r)));
    for (const r of [...it.watch.keys()]) if (!marked.has(r)) unwatchText(it, r);
    if (typeof MutationObserver !== "function") return;
    for (const r of marked) {
      if (it.watch.has(r)) continue;
      try {
        const mo = new MutationObserver(() => onMutation(it, r));
        mo.observe(r, { childList: true, characterData: true, subtree: true });
        it.watch.set(r, mo);
      } catch { /* no observer: the text check before the next registration is the guard */ }
    }
  }
  function undraw(it: Item) {
    const had = it.drawn.length > 0;
    for (const d of it.drawn) for (const range of d.ranges) removeMark(d.name, range);
    it.drawn = [];
    it.drawSig = undefined;
    unwatchText(it);
    if (had) { syncActive(); syncHover(); }
  }

  function apply(it: Item): void {
    try {
      const live = o.mode() !== "off" && !!it.result && !it.blocked;
      const open = live && it.open;
      const always = live && o.mode() === "always" && (it.onScreen || partOnScreen(it));
      const focused = live && !!it.focusKey;
      if (!open && !always && !focused) { undraw(it); return; }
      // most posts have nothing to look for: no walk of their text. Without a click only exact spans count (never old quotes, never a weak signal).
      const wanted = open || focused
        ? it.entries.some((e) => !e.p.skip)
        : !it.partial && it.entries.some((e) => !e.p.skip && !e.p.weak && !e.p.needle.legacy);
      if (!wanted) { if (always) { it.tried = true; it.always = 0; } undraw(it); return; }
      if (it.checkText) {
        // ranges are rebuilt from the cached places ONLY if the text is what was matched (a watched root reports its own changes)
        it.checkText = false;
        if (it.ix && it.ix.roots.some((r, i) => !it.watch.has(r) && (r.textContent ?? "") !== it.rootText[i])) forget(it);
      }
      if (!search(it, open || focused)) { if (always) { it.tried = true; it.always = 0; } undraw(it); report(); return; }
      const ix = it.ix!;
      const picks = select(it, always, open).filter((s) => !it.quiet.has(ix.roots[s.root]!) && ((!!it.focusKey && s.key === it.focusKey) || rootVisible(it, ix.roots[s.root]!)));
      const looks = picks.map((s) => themeOf(ix.roots[s.root]!));
      const sig = picks.map((s, i) => `${s.e}.${s.h}.${s.what}.${looks[i]}`).join(",");
      if (sig === it.drawSig) return;
      for (const d of it.drawn) for (const range of d.ranges) removeMark(d.name, range);
      it.drawn = [];
      const shown = new Set<Entry>(), failed = new Set<Entry>();
      for (const [i, s] of picks.entries()) {
        const root = ix.roots[s.root]!;
        const th = looks[i]!;
        const range = rangeOf(ix, s.hit.found);
        if (!range || !verify(range, s.hit.part, root)) { failed.add(s.entry); continue; }
        const name = addMark(s.what, th, range);
        if (!name) continue;
        shown.add(s.entry);
        const p = s.entry.p;
        it.drawn.push({ owner: it.id, kind: p.kind, thin: s.what === "w-thin", key: p.key, quote: s.hit.part, provider: p.provider, root, ranges: [range], name, entry: s.entry, th });
      }
      for (const e of failed) e.hidden = !shown.has(e);
      for (const e of shown) e.hidden = false;
      it.drawSig = sig;
      watchText(it);
      syncActive();
      syncHover();
      report();
    } catch { undraw(it); }
  }

  function dropItem(it: Item) {
    if (it.timer !== undefined) { clearTimeout(it.timer); it.timer = undefined; }
    undraw(it);
    unwatchScreen(it);
    items.delete(it.id);
    if (focusId === it.id) { focusId = undefined; clearActive(); }
  }
  function clear() {
    for (const it of [...items.values()]) dropItem(it);
    clearActive();
    focusId = undefined;
    hover?.set([]);
  }

  return {
    can,
    update(itemId, s) {
      if (o.mode() === "off" || !can()) { if (items.size) clear(); return; }
      let it = items.get(itemId);
      if (!it) {
        it = {
          id: itemId, anchor: s.anchor, minScore: NaN, onScreen: false, open: false, blocked: false, sig: "", entries: [], partial: false, flagged: false,
          rootText: [], rootChars: [], words: 0, lookAgain: true, checkText: false, drawn: [], watch: new Map(), noisy: new Map(), quiet: new Set(), always: 0, tried: false,
        };
        items.set(itemId, it);
      }
      if (it.anchor !== s.anchor) { undraw(it); it.anchor = s.anchor; forget(it); it.noisy.clear(); it.quiet.clear(); }
      const min = o.minScore();
      if (it.result !== s.result || it.minScore !== min) {
        it.result = s.result;
        it.minScore = min;
        const plan = s.result ? planMarks(s.result, o) : [];
        it.partial = !!s.result?.partial;
        it.flagged = !!s.result && loudTechniques(s.result, min).length > 0;
        const sig = JSON.stringify(plan.map((p) => [p.kind, p.key, p.needle, p.field, p.start, p.skip, p.weak, p.claimSentence, p.ad, p.provider]));
        if (sig !== it.sig) {
          undraw(it);
          forget(it);
          it.noisy.clear();
          it.quiet.clear();
          it.sig = sig;
          it.entries = plan.map((p) => ({ p, hits: [], searched: false, hidden: false, inClaim: false }));
        } else it.entries.forEach((e, i) => { const p = plan[i]; if (p) e.p.score = p.score; });
      }
      if ((s.onScreen && !it.onScreen) || (s.open && !it.open)) { it.lookAgain = true; it.checkText = true; }
      // the reader opens the result: a root that was left alone gets another try
      if (s.open && !it.open && it.quiet.size) { it.noisy.clear(); it.quiet.clear(); it.drawSig = undefined; }
      it.onScreen = !!s.onScreen;
      it.open = !!s.open;
      it.blocked = !!s.blocked;
      apply(it);
    },
    drop(itemId) {
      const it = items.get(itemId);
      if (it) dropItem(it);
    },
    missing(itemId, key) {
      try {
        const it = items.get(itemId);
        if (!it || !it.result || it.blocked || o.mode() === "off" || !can()) return undefined;
        const mine = it.entries.filter((e) => e.p.key === key);
        if (!mine.length) return undefined;
        if (mine.some((e) => !e.p.skip && !e.searched)) search(it, true);
        if (mine.some((e) => e.hits.length > 0 && !e.hidden)) return undefined;
        const first = mine[0]!;
        if (first.p.skip) return first.p.skip;
        if (!first.searched) return undefined;
        return first.p.needle.legacy && !first.hidden ? "notInText" : "notShown";
      } catch { return undefined; }
    },
    focus(itemId, key) {
      const before = focusId ? items.get(focusId) : undefined;
      clearActive();
      focusId = undefined;
      if (before) { before.focusKey = undefined; if (before.id !== itemId || key === undefined) apply(before); }
      if (key === undefined || o.mode() === "off" || !can()) return undefined;
      const it = items.get(itemId);
      if (!it || !it.result || it.blocked) { if (before && before === it) apply(before); return undefined; }
      it.focusKey = key;
      it.checkText = true;
      focusId = itemId;
      apply(it);
      syncActive();
      return it.drawn.find((d) => d.key === key)?.ranges[0];
    },
    clear,
  };
}
