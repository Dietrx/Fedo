/**
 * PATH 3 — UI. Public entry point. Only this file is imported by the glue code.
 * Contract: render(itemId, anchor, OverlayState) — see contracts/modules.ts.
 * Everything lives inside a Shadow DOM, so X/TikTok CSS can't leak in and ours can't leak out.
 *
 * Contra round 2, the one rule of this file: a post is never changed. Nothing of ours is a child of a post or of one of its
 * ancestors, no inline style or class is written on a page element; only `data-fedo-*` attributes on existing elements. The per-post
 * line (the "tab"), the cover of a possible scam link, the cover of the reader's content filter and the calm-mode veil are boxes in
 * the page layer (ui/layer.ts); the fixed panels (hud, buddy, focus, the floating fact-check card) are children of <body>.
 *
 * Design rules (see the Fedo Shield design system):
 *   colour = category of the technique, fill weight = strength, red = LIVE only, always a label next to a colour.
 */
import {
  DEFAULT_FEATURES, DEFAULT_SETTINGS, DOM_MARKS, POST_KINDS, POST_KIND_NOTE, SIGNAL_KEYS, adLabel, articleSignalDescription, articleSignalEffect, articleSignalLabel,
  filtersOf, postKindHint, postKindLabel, researchLine, signalEffect,
  type AdNotice, type ArticleSignal, type FactCheckRequest, type FactCheckResult, type FeatureFlags, type AnalysisResult, type ItemMeta, type LinkReason, type LinkVerdict, type MediaVerdict,
  type OverlayLiveOptions, type OverlayRenderer, type OverlayState, type PageCounts, type Signal, type SignalKey, type SlopNotice, type SlopReason, type VideoProgress,
  type VideoPostPart, type VideoPostSummary, type VideoSummary, type VideoUnavailableReason,
} from "@contracts";
import { loadPrefs, onStorageChange, bumpStats, savePrefs, DEFAULT_PREFS, slopModeOf, type Layout, type UiPrefs } from "./prefs";
import { appendLog, authorFrom, entryFrom, postUrl } from "./log";
import { GLYPH, catColor, cleanColor, groupOf, hostIsDark, isTopic, mutedColor, rankSignals, resolveTheme, type AnyGroup, type ThemeId } from "./theme";
import { OVERLAY_CSS } from "./styles";
import { CLOSE, EYE, esc, mmss } from "./html";
import { estimateOnly, explanationOf, isEstimate, isPattern, levelWord, listedSignals, overallValue, pctL, resolveLang, signalValue, t, techniqueDescription, techniqueLabel, topicLabel, topicSignalTag, type Lang, type StrKey } from "./i18n";
import { announceDelay, buddyMessage, strongMedia, topClaim, type BuddyMessage } from "./buddy-logic";
import { scanFlash, scanStop, type Scan } from "./scan";
import { legendHtml } from "./mark";
import { announceText, checkButtonHtml, factCheckCardHtml, runCheck, type FcState } from "./factcheck-card";
import { situationLine } from "./situation-line";
import { getLayer, type Layer } from "./layer";
import { filterAlsoHtml, filterCoverHtml, filterCoverLine, filterCoveredCount, filterFor, filterGone, filterPlace } from "./filter-cover";
import { createMarker, type Marker, type MarkerOptions, type Missing } from "./marks";
import { clearPills, mediaKind, mediaLabel, mediaNote, mediaReason, mediaSource, mediaState, newPillSet, renderMediaPills, strongestFirst, validVerdict, visibleSign, type PillSet } from "./media-banner";
import { avoids, createTopPill, tipHtml, TOP_CARD_CSS, type Look, type TopPill, type TopView } from "./top-pill";
import { createPanda, pandaHit, pandaOn, pandaView, type PandaUi } from "./panda";
import { liveEntries, mergeVideoSummary, validVideoSummary, type VsEntry } from "./video-summary";

export interface OverlayOptions {
  minScore?: number;
  /** Force a theme (playground). Default: follows the popup's Appearance setting and the host page. */
  theme?: ThemeId;
  /** Count analyzed posts into the popup readout. Default true inside the extension. */
  stats?: boolean;
  /**
   * Force a layout (playground). Default: the popup's setting; "hud" = one fixed panel top-right, "strip" = a line under each post,
   * "buddy" = a quiet companion bottom-right that speaks only when something stands out, "focus" = a full-height panel on the right.
   */
  layout?: Layout;
  /** Where the HUD's Dashboard button goes. Default: the extension's dashboard.html. */
  dashboardUrl?: string;
  /** Calm mode: dim (never hide) posts whose overall level is "high" until the reader reveals them. Follows Settings.calmMode. */
  calmMode?: boolean;
  /** v0.3: which new features are on (fact-check button, AI banner). Default: DEFAULT_FEATURES. */
  features?: FeatureFlags;
  /** v0.3: cloud mode on? (fact-checks need it; the UI explains instead of showing a dead button) */
  cloud?: boolean;
  /** v0.3: things the UI can ask the extension to do. The playground passes fakes. */
  actions?: { factCheck?: (req: FactCheckRequest) => Promise<FactCheckResult> };
  /** Force the language (playground, tests). Default: the popup's Language choice, "auto" = the browser's language if Fedo speaks it, else English. */
  lang?: Lang;
  /** Force reader prefs (playground, tests): merged over DEFAULT_PREFS; nothing is read from storage then. */
  prefs?: Partial<UiPrefs>;
  /** The page layer the per-post boxes live in (tests inject a fake). Default: the page's one layer, `getLayer()`. */
  layer?: Layer;
  /** The marks controller (tests inject a recording fake). Default: `createMarker(…)` of ui/marks.ts. */
  marker?: Marker;
  /** The factory of the marks controller (tests read the options the overlay hands it). Default: `createMarker` of ui/marks.ts. */
  createMarker?: (o: MarkerOptions) => Marker;
}

interface Entry {
  host: HTMLElement;
  root: ShadowRoot;
  anchor: HTMLElement;
  state: OverlayState;
  /** the tab's panel is open (layout "strip"; the top-right card has one shared switch instead) */
  expanded: boolean;
  /** the chip of the tab whose box is open under the pill */
  chip?: "link" | "slop";
  /** fact-checks of this post (claim keys) whose card is folded: the result is kept, the pill shows "Fact-check: result ›" */
  fcFolded: Set<string>;
  /** techniques whose "what is this / research" box is open, and whether all techniques are listed instead of the top five */
  why: Set<string>;
  showAll: boolean;
  /** last meter widths, so a re-render animates from the previous value */
  widths: Map<string, number>;
  /** live tracker: when the first partial result arrived, and the moments logged so far */
  liveStart?: number;
  log: { t: number; key: Signal["key"]; evidence?: string }[];
  peak: Map<string, number>;
  /** when the pending state started (for "still analyzing · 4s") */
  pendingSince?: number;
  /** calm mode: the reader chose to see this dimmed post */
  revealed: boolean;
  /** the reader dismissed this post's mass-content label */
  slopDismissed: boolean;
  /** AI-media pills on the post's pictures/videos */
  pills: PillSet;
  /** the item is a whole page (see `wholePage`): it gets no tab; the pill at the top shows it as "Page"; with that pill switched off, "strip" becomes "hud" on this page */
  whole: boolean;
  /** the outline on the post: one flash, only after a reader's action (Details opened, a technique row tapped), never by itself */
  scan: Scan;
  /** calm mode: the veil over the post (a box in the layer; the post itself is never styled) */
  veil?: HTMLElement;
  /** narrow post (under 360 px): the tab uses its compact form. Measured once per state, before any write of that render. */
  compact: boolean;
  sizedFor?: OverlayState["status"];
  /** the cover of a possible scam link / a slop post with a link push (a box in the layer), what it shows, and whether the post is covered */
  block?: HTMLElement;
  blockSig: string;
  collapsed: boolean;
  /** while covered: the cover's title in plain text, all that the fixed cards, the pill and the buddy say about the post */
  coverLine?: string;
  /** the post's element is not in the document right now: its boxes are out of the layer until it comes back or the glue removes the id */
  detached?: boolean;
  /** the last render put the tab into the layer (the tick puts it back when the layer dropped it meanwhile) */
  tabShown?: boolean;
  /** the resting chip of the tab (layout "strip"): ONE button that lives as long as the tab, and what it shows now */
  rest: HTMLElement;
  restSig: string;
  /** the last render: something is open under the pill · the line has details a click can open */
  tabOpen?: boolean;
  canToggle?: boolean;
  /** the keyboard focus is in the tab: its full line shows */
  focusIn?: boolean;
  /** the reader pressed the chip of a line without details (analysing, an error, too little text): the full line shows until a press outside */
  peek?: boolean;
  /** the resting signal of this post in every layout (the chip's html, name, group): the pill at the top shows the one of the post in view.
   *  Always the number form: only the tab's own chip names the strongest technique (`restCount`, REST_NAMES_TECHNIQUE). */
  sum?: RestChip;
}

// ── page-session memory: outside createOverlay(), so it survives an overlay that is destroyed and created again ─────────────
/** ids already added to the stored popup totals and the log (at most once per id per page) */
const countedIds = new Set<string>();
/** ids with a finished result · of those: at least one technique at or above the threshold */
const doneIds = new Set<string>();
const signalIds = new Set<string>();
/** posts covered right now · covered posts the reader chose to see */
const hiddenIds = new Set<string>();
const shownIds = new Set<string>();
/** the last link verdict per item, applied in the FIRST render of a rebuilt element (before the analysis is back) */
const linkVerdicts = new Map<string, LinkVerdict>();

/**
 * Is this item a whole page? Then a line "under the post" would sit at the END of the page or article, far below the fold.
 * body / html always; a web item whose anchor is the page's <main>; and a web item that is not a teaser card when its anchor is an
 * <article> or holds marked body paragraphs. Teaser cards and an article whose anchor is only the headline block are ordinary posts.
 * The id prefix is exact since round 2: teaser cards are `web:c…`, articles `web:a…` (scraper/platforms/web.ts). A card's headline and
 * lead carry `data-fedo-part` too (for the marks) and the lead can be a <p>, so the paragraph test only counts for ids that are not cards.
 */
const wholePage = (id: string, anchor: HTMLElement): boolean =>
  anchor === document.body || anchor === document.documentElement ||
  (id.startsWith("web:") &&
    (anchor.tagName === "MAIN" || (!id.startsWith("web:c") && (anchor.querySelector(`p[${DOM_MARKS.part}]`) !== null || anchor.tagName === "ARTICLE"))));

/** One layout read: the post's width. 0 = unknown (no layout engine, detached) = the normal form. */
const COMPACT_BELOW = 360;
const widthOf = (el: HTMLElement): number => { try { return el.getBoundingClientRect().width || 0; } catch { return 0; } };
/** The pointer rests this long on a tab's chip or line (or leaves it this long) before the full line shows (or folds): no flicker while it crosses the feed. */
export const HOVER_INTENT_MS = 150;
/** What the glue knows about the item (author, link, start of the text); an error state carries none. */
const metaOf = (s: OverlayState): ItemMeta | undefined => (s.status === "error" ? undefined : s.meta);

export function createOverlay(opts: OverlayOptions = {}): OverlayRenderer {
  let minScore = opts.minScore ?? DEFAULT_SETTINGS.minScore;
  let calmMode = opts.calmMode ?? DEFAULT_SETTINGS.calmMode ?? false;
  let prefs: UiPrefs = { ...DEFAULT_PREFS, ...opts.prefs };
  let forcedTheme = opts.theme;
  /** The page layer every per-post box lives in. Asked for on every use: `getLayer()` returns the page's one layer (a new one after a test installed a new document). */
  const lay = (): Layer => opts.layer ?? getLayer();
  const countStats = opts.stats ?? true;
  const entries = new Map<string, Entry>();
  /** mounted whole-page items: with one or more and the pill at the top switched off (UiPrefs.topPill false), the "strip" preference shows as "hud" on this page, as before */
  let wholeN = 0;
  const layout = (): Layout => { const want = opts.layout ?? prefs.layout; return want === "strip" && wholeN > 0 && prefs.topPill === false ? "hud" : want; };
  let features: FeatureFlags = { ...DEFAULT_FEATURES, ...opts.features };
  let cloud = opts.cloud ?? false;
  let lang: Lang = opts.lang ?? resolveLang(prefs.lang, typeof navigator !== "undefined" ? navigator.language : undefined);
  /**
   * After the prefs load or change: a new language rebuilds the fixed panels (their frames hold translated labels).
   * The marked-text card stays open (a running check must not vanish) and is redrawn in the new language by rerenderAll().
   * Inline fact-checks asked in the old language are reset to their "Check" button: their summaries are in that language.
   */
  function syncLang() {
    const next = opts.lang ?? resolveLang(prefs.lang, typeof navigator !== "undefined" ? navigator.language : undefined);
    if (next === lang) return;
    lang = next;
    hud?.host.remove(); hud = undefined;
    buddy?.host.remove(); buddy = undefined;
    focus?.host.remove(); focus = undefined;
    clearTimeout(announceTimer);
    for (const [key, f] of fcs) if (key !== float?.key && f.req.lang !== lang) fcs.delete(key);
  }
  /** "focus" collapsed into the buddy by the reader. Open unless the reader collapsed it: the choice is stored (UiPrefs.focusFolded). */
  let focusCollapsed = prefs.focusFolded ?? false;
  const buddyOn = () => layout() === "buddy" || (layout() === "focus" && focusCollapsed);
  const focusOn = () => layout() === "focus" && !focusCollapsed;
  /** What the v0.3 sections of a view need: language, switches and the fact-check states. */
  const ctxFor = (itemId: string) => ({
    lang, features, cloud, itemId, fc: (key: string) => fcs.get(key)?.state,
    missing: (key: string): Missing | undefined => { try { return marker.missing(itemId, key); } catch { return undefined; } },
    folded: (key: string) => !!entries.get(itemId)?.fcFolded.has(key),
    // the reader switched the mass-content label off, or hid it for this post: the pattern is not named in the result line either
    slopOff: slopModeOf(prefs) === "off" || !!entries.get(itemId)?.slopDismissed,
    // the legend is drawn on OUR panel: its samples follow the panel's theme, not the page's brightness
    legend: () => { try { return prefs.marks !== "off" && marker.can() ? legendHtml(lang, theme().startsWith("dark"), theme().endsWith("-cb")) : ""; } catch { return ""; } },
  });
  /** The reader's marks setting as the marker gets it: "off" always holds; calm mode shows marks only for an open result. */
  const markMode = (): "always" | "open" | "off" => (prefs.marks === "off" ? "off" : calmMode ? "open" : prefs.marks ?? "always");
  /** Marks in the post's own text (ui/marks.ts): CSS highlights only, the post's DOM is never changed. */
  const marker: Marker = opts.marker ?? (opts.createMarker ?? createMarker)({
    lang: () => lang, minScore: () => minScore, mode: markMode,
    colorBlind: () => prefs.colorBlind, features: () => features, cloud: () => cloud,
  });

  const theme = (): ThemeId => forcedTheme ?? resolveTheme(prefs.theme, prefs.colorBlind, hostIsDark());

  // ── HUD: one fixed panel that follows the post most in view ─────────────────────────
  let hud: { host: HTMLElement; root: ShadowRoot; pinMode: boolean } | undefined;
  let currentId: string | undefined;
  /**
   * The card starts folded (its header and one summary line): on a news article an open 340 px card would lie over the site's own
   * controls on every page load. The reader's choice holds for every following post and is stored (UiPrefs.hudFolded).
   */
  let hudCollapsed = prefs.hudFolded ?? true;
  /** the Contra card under the pill at the top is pinned (UiPrefs.topPinned) · its one-time line was dismissed (UiPrefs.topTipSeen) */
  let pinned = prefs.topPinned === true;
  let tipSeen = prefs.topTipSeen === true;
  /** the pill at the top right (ui/top-pill.ts). Not `pill`: pills() and PillSet are the picture badges, `live` is the status region */
  let topUi: TopPill | undefined;
  /** the panda buddy on the card under the pill (ui/panda.ts): only in pin mode and only with the reader's dashboard switch */
  let panda: PandaUi | undefined;
  /** the pill: layout "strip" unless the reader switched it off · the card: layout "hud" (forced, or a whole page with the pill off), or pinned under the pill */
  const pillOn = () => layout() === "strip" && prefs.topPill !== false;
  const cardOn = () => layout() === "hud" || (pillOn() && pinned);
  let hudShownId: string | undefined;
  const ratio = new Map<string, number>();
  /** posts on screen right now (only filled when there is an IntersectionObserver; without one every post counts as on screen) */
  const inView = new Set<string>();
  const io = typeof IntersectionObserver === "function"
    ? new IntersectionObserver((recs) => {
        for (const r of recs) {
          const id = (r.target as HTMLElement).dataset.fedoId;
          if (!id) continue;
          ratio.set(id, r.isIntersecting ? r.intersectionRatio : 0);
          const e = entries.get(id);
          const was = inView.has(id);
          if (r.isIntersecting) inView.add(id); else inView.delete(id);
          if (!e || e.anchor !== r.target) continue;
          // nothing is drawn on a post that comes into view (no pulse, no flash): the chip's dot says "analysing" and the result
          if (!r.isIntersecting && was) {
            scanStop(e.scan);
            // a post that left the screen: its panel and chip box close, a shown fact-check card folds (the result is kept)
            if (closeTab(id, e)) api.render(id, e.anchor, e.state);
          }
          if (r.isIntersecting !== was) mark(id, e);
        }
        let best: string | undefined, bestR = 0;
        for (const [id, x] of ratio) if (x > bestR) { best = id; bestR = x; }
        // a whole page on screen (the article being read) is what the pill and the card talk about, not a teaser beside it
        for (const [id, x] of ratio) if (x > 0 && entries.get(id)?.whole) { best = id; break; }
        if (best !== currentId) { currentId = best; renderFixed(); }
      }, { threshold: [0, 0.25, 0.5, 0.75, 1] })
    : undefined;

  function ensureHud() {
    if (!cardOn()) { hud?.host.remove(); hud = undefined; return; }
    // pin mode: the card under the pill at the top (layout "strip"); else the top-right card of old (forced "hud", or a whole page with the pill off)
    const pinMode = layout() === "strip";
    if (hud?.host.isConnected && hud.pinMode === pinMode) return;
    hud?.host.remove();
    const host = document.createElement("fedo-hud");
    host.className = "hud";
    for (const ev of ["click", "mousedown", "pointerdown", "touchstart", "wheel"]) host.addEventListener(ev, (x) => x.stopPropagation());
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${OVERLAY_CSS}${pinMode ? TOP_CARD_CSS : ""}</style><div class="hud"><div class="prog"><i></i></div>
      <div class="top"><span class="brand">Contra <span data-count></span></span><button class="dash" data-dash>${esc(t(lang, "hud.dashboard"))}</button><button class="fold" data-fold>${CHEVRON}</button>${pinMode ? `<button class="bx" type="button" data-unpin aria-label="${esc(t(lang, "top.card.close"))}">${CLOSE}</button>` : ""}</div>${pinMode && !tipSeen ? tipHtml(lang) : ""}
      <div class="who" data-who></div><div class="view"></div></div>`;
    root.querySelector("[data-fold]")!.addEventListener("click", () => foldHud(!hudCollapsed));
    root.querySelector("[data-unpin]")?.addEventListener("click", () => { pin(false); topUi?.focus(); });
    root.querySelector("[data-tip-ok]")?.addEventListener("click", () => { tipSeen = true; root.querySelector(".toptip")?.remove(); saveFold({ topTipSeen: true }); });
    root.querySelector("[data-dash]")!.addEventListener("click", () => {
      const url = opts.dashboardUrl ?? (typeof chrome !== "undefined" && chrome.runtime?.getURL ? chrome.runtime.getURL("dashboard.html") : undefined);
      const w = url ? window.open(url, "_blank", "noopener") : null;
      if (!w) { const b = root.querySelector("[data-dash]")!; b.textContent = t(lang, "hud.useIcon"); setTimeout(() => (b.textContent = t(lang, "hud.dashboard")), 1800); }
    });
    // right after the pill, so Tab goes from the pill into the card
    if (pinMode && topUi?.host.isConnected) topUi.host.after(host); else document.body.appendChild(host);
    hud = { host, root, pinMode };
    // a card made here (the page dropped the old one, a fold, a new language) sits under the pill at once
    if (pinMode) topUi?.follow(host);
  }

  function renderHud() {
    drawHud();
    syncOpen();
  }
  function drawHud() {
    // not before the saved prefs are in: a card the reader keeps open would show folded for a moment, then open
    if (!prefsLoaded) return;
    ensureHud();
    drawPanda();
    if (!hud) return;
    hud.host.dataset.theme = theme();
    const done = doneN;
    hud.root.querySelector("[data-count]")!.textContent = done ? t(lang, "hud.analyzed", { n: done }) : "";
    const fold = hud.root.querySelector("[data-fold]")!;
    fold.setAttribute("aria-expanded", String(!hudCollapsed));
    fold.setAttribute("aria-label", t(lang, hudCollapsed ? "hud.expand" : "hud.collapse"));
    const e = currentId ? entries.get(currentId) : undefined;
    const who = hud.root.querySelector("[data-who]")!, view = hud.root.querySelector(".view")!, prog = hud.root.querySelector(".prog")!;
    if (!e) { hudShownId = undefined; who.innerHTML = ""; prog.className = "prog"; view.innerHTML = `<div class="idle">${esc(t(lang, "hud.idle"))}</div>`; return; }
    const id = currentId!;
    // a covered post: the card says what its cover says, never the post's author, words or techniques
    if (e.collapsed) { hudShownId = id; who.innerHTML = ""; setProg(prog, e.state); view.innerHTML = `<div class="idle">${esc(e.coverLine ?? "")}</div>`; return; }
    const a = authorFrom(e.anchor, id, metaOf(e.state));
    setProg(prog, e.state);
    const dim = calmMode && !e.revealed && e.state.status === "done" && e.state.result.overall?.level === "high";
    // the card body is the panel itself, so the tags (topic, text only, countdown, "Dimmed · Show") sit next to the author
    who.innerHTML = `<span class="name">${a.displayName ? `<b>${esc(a.displayName)}</b> ` : ""}@${esc(a.handle)}</span>${e.state.status === "done" ? tags(e.state, { minScore, dim, lang, cb: theme().endsWith("-cb") }) : ""}`;
    // fade only when another post takes over; a tap inside the card must not flicker or lose the scroll position
    const scrolled = hudShownId === id ? view.querySelector(".body")?.scrollTop ?? 0 : 0;
    view.innerHTML = `<div class="body${hudShownId === id ? "" : " swap"}">${renderView(e, e.state, { minScore, cb: theme().endsWith("-cb"), dim, open: !hudCollapsed, hud: true, ...ctxFor(id) })}</div>`;
    view.querySelector(".body")!.scrollTop = scrolled;
    hudShownId = id;
    for (const part of [who, view]) wire(part, e, id, () => foldHud(!hudCollapsed), renderHud);
    animateMeters({ ...e, root: hud.root } as Entry);
  }

  // ── the reader's fold choices of the fixed cards, stored in UiPrefs (hudFolded / focusFolded) ──────────────────────────
  /** fold writes of this page still on their way to storage: their own echo must not undo a quick second click */
  let foldWrites = 0;
  /** Store a fold choice. Not with prefs forced by the options (playground, tests): nothing is read from storage there either. */
  function saveFold(patch: Pick<UiPrefs, "hudFolded" | "focusFolded" | "topPinned" | "topTipSeen">) {
    if (fixedPrefs) return;
    foldWrites++;
    savePrefs(patch).catch(() => {}).finally(() => { foldWrites--; });
  }
  /** After the prefs load or another tab changed them: the stored choices (not stored = the card folded, focus open). */
  function syncFolds() {
    if (foldWrites) return;
    hudCollapsed = prefs.hudFolded ?? true;
    focusCollapsed = prefs.focusFolded ?? false;
    pinned = prefs.topPinned === true;
    tipSeen = prefs.topTipSeen === true;
  }
  /** The card's fold button and the toggle of its summary line: fold or open, and remember it. Opening lights up the post it talks about. */
  function foldHud(next: boolean) {
    hudCollapsed = next;
    if (!next) flashOpen(currentId);
    renderHud();
    saveFold({ hudFolded: next });
  }
  /** The focus panel's collapse button (into the buddy's orb) and the orb that opens it again: remember the choice. */
  function foldFocus(next: boolean) {
    focusCollapsed = next;
    renderFixed();
    saveFold({ focusFolded: next });
  }
  /** The pill at the top: pin or unpin the Contra card under it, and remember it (never with forced prefs). */
  function pin(next: boolean) { pinned = next; renderFixed(); saveFold({ topPinned: next }); }
  /** What the pill shows for a post: its resting chip; a whole page says "Page" first. */
  function pillView(e: Entry | undefined): TopView | undefined {
    // a covered post: a plain dot, and the cover's line as its name; never the post's techniques
    if (e?.collapsed) return { html: `<span class="qd none"></span>`, label: e.coverLine ?? "", group: "" };
    if (!e?.sum) return undefined;
    if (!e.whole) return e.sum;
    const word = t(lang, "top.page");
    return { ...e.sum, html: `<span class="lw">${esc(word)}</span>${e.sum.html}`, label: `${word}. ${e.sum.label}` };
  }
  /** The pill at the top right: made, updated (only when what it shows changed) or taken away; the pinned card sits under it. */
  function renderPill() {
    if (!prefsLoaded) return;
    if (!pillOn()) { topUi?.destroy(); topUi = undefined; return; }
    if (!topUi?.host.isConnected) {
      topUi?.destroy();
      // the chord does nothing while the pill is hidden (fullscreen, a dialog, a narrow window …): no unseen pin that is stored
      topUi = createTopPill({ onPress: () => pin(!pinned), onChord: () => { if (!topUi || topUi.hidden) return; topUi.focus(); if (!pinned) pin(true); }, before: hud?.host.isConnected ? hud.host : undefined });
    }
    topUi.update({ view: pillView(currentId ? entries.get(currentId) : undefined), pinned: cardOn(), lang, theme: theme() });
    topUi.follow(cardOn() ? hud?.host : undefined);
  }
  /** The page's layout, read only, as the pill reads it (ui/top-pill.ts): for the panda's look at the room above the card. */
  const pageLook: Look = { position: (el) => getComputedStyle(el).position, height: (el) => el.getBoundingClientRect().height };
  /** a field of the page, or a control in its own bars, at a point: the pill's own rule (ui/top-pill.ts avoids) */
  const pandaBlocked = pandaHit(document, (el) => avoids(el, pageLook) !== undefined);
  /**
   * The panda buddy (ui/panda.ts) on the card under the pill: made with the card, told the post in view (its level; a covered
   * post counts as "none") and whether the card is open, taken away with the card, outside pin mode, and when the reader switches
   * it off (open pages follow the switch through onStorage -> rerenderAll). Never on the forced top-right card, the buddy or the
   * focus panel.
   */
  function drawPanda() {
    const want = !!hud && hud.pinMode && pandaOn(prefs);
    if (panda && (!want || panda.host !== hud?.host)) { panda.destroy(); panda = undefined; }
    if (!want || !hud) return;
    panda ??= createPanda({ root: hud.root, host: hud.host, pill: () => topUi?.host, hit: pandaBlocked });
    const e = currentId ? entries.get(currentId) : undefined;
    panda.update(pandaView(currentId, e?.state, !hudCollapsed, !!e?.collapsed));
  }
  /** the keyboard is in the pill or the card (a focused control in a shadow root makes its host the document's activeElement) */
  const inTop = () => { const a = document.activeElement; return !!a && (a === topUi?.host || a === hud?.host); };

  /** Click + keyboard wiring of one rendered view. `toggle` opens/closes it, `again` re-renders it (and keeps the focus where it was). */
  function wire(root: Element, e: Entry, id: string, toggle: () => void, again: () => void) {
    const on = (sel: string, fn: (el: HTMLElement, ev: Event) => void) => root.querySelectorAll<HTMLElement>(sel).forEach((el) => {
      el.addEventListener("click", (ev) => { ev.stopPropagation(); fn(el, ev); });
      if (el.tagName !== "BUTTON") el.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); ev.stopPropagation(); fn(el, ev); } });
    });
    on("[data-toggle]", toggle);
    on("[data-reveal]", () => { e.revealed = true; api.render(id, e.anchor, e.state); });
    on("[data-why]", (el) => {
      const key = el.dataset.why!;
      const opened = !e.why.delete(key);
      if (opened) e.why.add(key);
      again();
      // which phrase, in which post: the technique's phrase gets the stronger mark and the post lights up once
      focusPhrase(id, e, key, opened);
      root.querySelector<HTMLElement>(`[data-why="${CSS.escape(key)}"]`)?.focus();
    });
    on("[data-all]", () => { e.showAll = !e.showAll; again(); root.querySelector<HTMLElement>("[data-all]")?.focus(); });
    // fact-check of a claim in this post: start → the card replaces the button, keyboard focus follows it
    const claimOf = (key: string) => (e.state.status === "done" ? e.state.result.claims?.find((c) => claimKey(id, c.id) === key) : undefined);
    const start = (key: string) => {
      const c = claimOf(key);
      if (!c) return;
      startFc(key, { claim: c.text, context: postContext(e.anchor), url: postUrl(id, e.anchor), lang }, id);
      e.fcFolded.delete(key);
      openOnly(id);
      again();
      root.querySelector<HTMLElement>(`[data-fc-close="${CSS.escape(key)}"]`)?.focus();
    };
    // A check sends the claim to the cloud and costs money: only a real reader action may start it.
    // The shadow roots are open, so the host page could otherwise click these buttons from script (isTrusted = false).
    on("[data-fc-check]", (el, ev) => { if (ev.isTrusted) start(el.dataset.fcCheck!); });
    on("[data-fc-retry]", (el, ev) => { if (ev.isTrusted) start(el.dataset.fcRetry!); });
    on("[data-fc-close]", (el) => {
      const key = el.dataset.fcClose!;
      fcs.delete(key);
      e.fcFolded.delete(key);
      again();
      root.querySelector<HTMLElement>(`[data-fc-check="${CSS.escape(key)}"]`)?.focus();
    });
    // a folded fact-check: the card comes back without a new request
    on("[data-fc-unfold]", (el) => {
      const key = el.dataset.fcUnfold!;
      e.fcFolded.delete(key);
      openOnly(id);
      again();
      root.querySelector<HTMLElement>(`[data-fc-close="${CSS.escape(key)}"]`)?.focus();
    });
    // the link chip / the slop chip of the tab: its box opens under the pill
    on("[data-chip]", (el) => {
      const which = el.dataset.chip === "slop" ? "slop" : "link";
      e.chip = e.chip === which ? undefined : which;
      if (e.chip) { e.expanded = false; openOnly(id); }
      again();
      root.querySelector<HTMLElement>(`[data-chip="${which}"]`)?.focus();
    });
    // only a real reader action covers a post again (the shadow root is open, the page could click from script)
    on("[data-hide]", (_el, ev) => {
      if (!ev.isTrusted) return;
      shownIds.delete(id);
      e.chip = undefined;
      api.render(id, e.anchor, e.state);
      e.block?.shadowRoot?.querySelector<HTMLElement>("[data-show]")?.focus();
    });
    on("[data-slop-dismiss]", () => { e.slopDismissed = true; e.chip = undefined; again(); });
  }

  /** Bumped by clear(): async work started before (pref load, fact-checks) must not touch a retired overlay. */
  let gen = 0;
  // Live updates: popup Appearance / colour-blind switch, and the background's settings (minScore, enabled).
  /** Resolves once the saved prefs (language, layout, theme) are in: a check started before that would use the wrong language. */
  // Nothing to wait for with a forced theme or forced prefs (playground, tests) or without extension storage (plain pages).
  const fixedPrefs = !!forcedTheme || !!opts.prefs;
  let prefsLoaded = fixedPrefs || typeof chrome === "undefined" || !chrome.storage?.local;
  const prefsReady: Promise<void> = fixedPrefs
    ? Promise.resolve()
    : (() => { const g0 = gen; return loadPrefs().then((p) => { prefsLoaded = true; if (g0 !== gen) return; prefs = { ...p, ...opts.prefs }; syncLang(); syncFolds(); rerenderAll(); }, () => { prefsLoaded = true; if (g0 === gen) rerenderAll(); }); })();
  let unsubscribe: (() => void) | undefined;
  const subscribe = () => { unsubscribe ??= onStorageChange(onStorage); };
  function onStorage(c: Parameters<Parameters<typeof onStorageChange>[0]>[0]) {
    // the popup counters change after every analyzed post: nothing on the page shows them, so no re-render
    if (!c.prefs && !c.settings) return;
    if (c.prefs) { prefs = { ...c.prefs, ...opts.prefs }; syncLang(); syncFolds(); }
    if (c.settings) {
      if (typeof c.settings.minScore === "number") minScore = c.settings.minScore;
      if (typeof c.settings.calmMode === "boolean") calmMode = c.settings.calmMode;
      if (c.settings.enabled === false) { api.clear(); return; }
    }
    rerenderAll();
  }
  subscribe();

  // once a second: update "still analyzing · Ns" on pending posts (text only, no re-render), look after detached posts and replaced
  // pictures, and let the layer follow a page that moved without telling anybody. Stopped by clear().
  let ticker: ReturnType<typeof setInterval> | undefined;
  const startTicker = () => { ticker ??= setInterval(tick, 1000); };
  function tick() {
    for (const [id, e] of [...entries]) {
      // the page took the post's element out (a virtual list recycled the row): its boxes leave the layer; the entry and its state
      // stay until the glue forgets the id (remove). The SAME element attached again gets everything back.
      if (!e.anchor.isConnected) {
        if (!e.detached) { e.detached = true; lay().dropOwner(id); try { marker.drop(id); } catch { /* the marker is another area's */ } }
        continue;
      }
      if (e.detached) { e.detached = false; api.render(id, e.anchor, e.state); continue; }
      // The layer drops a box for good when its target was out of the document at one of ITS syncs (between two of these ticks):
      // put back what the last render showed. Map lookups only, no layout read.
      if ((e.collapsed && !lay().has(`cover:${id}`)) || (e.tabShown && !lay().has(`tab:${id}`)) || (dimmed(e) && !e.collapsed && !lay().has(`veil:${id}`))) {
        api.render(id, e.anchor, e.state);
        continue;
      }
      // X swapped a picture element: the layer dropped its badge; the cheap path of renderMediaPills notices and puts it on the new one
      if (e.state.status === "done" && features.mediaCheck && !e.collapsed && onScreen(id)) pills(id, e, e.state.result);
    }
    if (entries.size && !(typeof document !== "undefined" && document.hidden)) lay().sync();
    for (const e of entries.values()) {
      if (e.state.status !== "pending" || !e.pendingSince) continue;
      const secs = Math.floor((Date.now() - e.pendingSince) / 1000);
      const txt = pendingText(secs, lang);
      e.root.querySelectorAll("[data-elapsed]").forEach((el) => (el.textContent = txt));
      if (hud && currentId === e.host.dataset.fedoId) hud.root.querySelectorAll("[data-elapsed]").forEach((el) => (el.textContent = txt));
    }
    // video ETA countdown ("full result in 12s")
    for (const e of entries.values()) {
      const eta = e.state.status !== "error" ? e.state.progress?.etaAt : undefined;
      if (!eta) continue;
      const txt = etaText(eta, lang);
      e.root.querySelectorAll("[data-eta]").forEach((el) => (el.textContent = txt));
      if (hud && currentId === e.host.dataset.fedoId) hud.root.querySelectorAll("[data-eta]").forEach((el) => (el.textContent = txt));
    }
    // the listening countdown ("👂 12s" on the chip, "next result in 12s" in the full line): text only
    for (const e of entries.values()) {
      const p = e.state.status !== "error" ? e.state.progress : undefined;
      if (!listens(p)) continue;
      const now = Date.now();
      const short = nextShort(lang, p.nextAt, now), long = validAt(p.nextAt) ? nextText(lang, p.nextAt, now) : undefined;
      const inView = currentId === e.host.dataset.fedoId;
      for (const root of [e.root, inView ? hud?.root : undefined, inView ? focus?.root : undefined, inView ? topUi?.root : undefined]) {
        root?.querySelectorAll("[data-next-s]").forEach((el) => (el.textContent = short));
        if (long !== undefined) root?.querySelectorAll("[data-next]").forEach((el) => (el.textContent = long));
      }
      // the chip's seconds changed behind its signature: the next render draws the chip again, also when it gives the html of the last draw
      e.restSig = "";
    }
    // fact-check countdown ("12 s left"): text only, and only while a check is running
    if ([...fcs.values()].some((f) => f.state.status === "pending")) {
      for (const root of [...[...entries.values()].map((x) => x.root), hud?.root, buddy?.root, focus?.root, float?.root]) {
        root?.querySelectorAll<HTMLElement>("[data-fc-deadline]").forEach((el) => (el.textContent = t(lang, "fc.left", { s: Math.max(0, Math.ceil((Number(el.dataset.fcDeadline) - Date.now()) / 1000)) })));
      }
    }
  }
  startTicker();

  function rerenderAll() {
    for (const [id, e] of entries) api.render(id, e.anchor, e.state);
    renderFixed();
    renderFloat();
  }

  function mount(itemId: string, anchor: HTMLElement): Entry {
    let e = entries.get(itemId);
    const whole = wholePage(itemId, anchor);
    if (e) {
      // The page rebuilt the post's element (X recycles list rows): the entry, its state and its boxes stay and are RE-TARGETED.
      // No "pending" again, nothing counted twice; the render() that follows puts the boxes on the new element.
      if (e.anchor !== anchor) {
        io?.unobserve(e.anchor);
        scanStop(e.scan);
        try { marker.drop(itemId); } catch { /* the marker is another area's */ }
        clearPills(e.pills);
        if (e.collapsed) { e.anchor.removeAttribute(DOM_MARKS.collapsed); anchor.setAttribute(DOM_MARKS.collapsed, ""); }
        anchor.dataset.fedoId = itemId;
        io?.observe(anchor);
        e.anchor = anchor;
        closeTab(itemId, e);
        e.sizedFor = undefined;
        e.detached = false;
        try { console.debug("[fedo:ui] re-target", itemId); } catch { /* no console */ }
      }
      if (e.whole !== whole) { wholeN += whole ? 1 : -1; e.whole = whole; }
      return e;
    }
    const host = document.createElement("fedo-overlay");
    // The tab lives in the page layer, outside every page link: taps on it never reach the page. Never preventDefault here: the
    // fact-check card inside the tab holds real source links.
    for (const ev of ["click", "mousedown", "pointerdown", "touchstart"]) host.addEventListener(ev, (x) => x.stopPropagation());
    const root = host.attachShadow({ mode: "open" });
    // prog · the resting chip (one button for the life of the tab, so it keeps the keyboard focus across renders) · the full line
    root.innerHTML = `<style>${OVERLAY_CSS}</style><div class="prog"><i></i></div><button class="qc" type="button" data-rest-chip hidden></button><div class="view"></div>`;
    const rest = root.querySelector<HTMLElement>("[data-rest-chip]")!;
    anchor.dataset.fedoId = itemId;
    host.dataset.fedoId = itemId;
    host.dataset.layer = "tab";
    io?.observe(anchor);
    e = {
      host, root, anchor, state: { status: "pending" }, expanded: false, fcFolded: new Set(), why: new Set(), showAll: false, widths: new Map(), log: [], peak: new Map(),
      slopDismissed: false, revealed: false, pills: newPillSet(), whole, scan: {}, compact: false, blockSig: "", collapsed: false, rest, restSig: "",
    };
    const made = e;
    // a press on the chip does what a press on the line does (Enter and Space reach a <button> as a click)
    rest.addEventListener("click", (ev) => { ev.stopPropagation(); restPress(itemId, made); });
    // The KEYBOARD focus anywhere in the tab shows its full line (`syncFocus`; the focus a mouse press leaves on a control does not).
    // Leaving is looked at one task later: a render takes the focused control away and puts the focus on its successor in the same
    // task, and the line must not fold in between.
    root.addEventListener("focusin", () => syncFocus(itemId, made));
    root.addEventListener("focusout", (ev) => {
      const to = (ev as FocusEvent).relatedTarget as Node | null;
      try { if (to && root.contains(to)) return; } catch { /* a target that cannot be asked counts as outside */ }
      setTimeout(() => syncFocus(itemId, made), 0);
    });
    if (whole) wholeN++;
    entries.set(itemId, e);
    // whether the tab is put into the layer is decided in render(): it depends on the layout and on what there is to show
    return e;
  }

  /** Take everything of a post away: outline, marks, the cover and its marker attribute, every box in the layer (tab, cover, veil, badges). */
  function retire(itemId: string, e: Entry) {
    io?.unobserve(e.anchor);
    scanStop(e.scan);
    try { marker.drop(itemId); } catch { /* the marker is another area's */ }
    unblock(itemId, e);
    filterGone(itemId);
    clearPills(e.pills);
    lay().dropOwner(itemId);
    if (e.whole) { wholeN = Math.max(0, wholeN - 1); e.whole = false; }
    openStrips.delete(itemId);
    wasOpen.delete(itemId);
  }

  // ── the outline on the post (ui/scan.ts): only after a reader's action, never while the reader scrolls ─────────────
  const onScreen = (itemId: string) => (io ? inView.has(itemId) : true);
  /** The colour of what was found: the group of the strongest technique at or above the threshold, green for nothing, grey when there was too little to assess. */
  function flashOf(r: AnalysisResult): { color: string; width: number } {
    const top = loud(r, minScore)[0];
    if (top) return { color: catColor(theme(), groupOf(top.key)), width: 3 };
    return { color: r.coverage === "insufficient" ? mutedColor(theme()) : cleanColor(theme()), width: 2 };
  }
  /** The reader opened a result: the post it talks about lights up once (the only outline besides a tapped technique row). */
  function flashOpen(itemId: string | undefined) {
    const e = itemId ? entries.get(itemId) : undefined;
    if (!e || e.collapsed || e.state.status !== "done") return;
    const f = flashOf(e.state.result);
    scanFlash(e.anchor, e.scan, f.color, f.width);
  }

  // ── what is open: at most ONE tab has its panel, a chip box or a fact-check card open ───────
  /** the tab that is open right now (at most one id) */
  const openStrips = new Set<string>();
  /** Close a tab: panel and chip box closed, a shown fact-check card FOLDED (never deleted). True when something changed. */
  function closeTab(itemId: string, e: Entry): boolean {
    let changed = e.expanded || !!e.chip || !!e.peek;
    e.expanded = false;
    e.chip = undefined;
    e.peek = false;
    for (const [key, f] of fcs) if (f.itemId === itemId && !e.fcFolded.has(key)) { e.fcFolded.add(key); changed = true; }
    openStrips.delete(itemId);
    return changed;
  }
  /** The reader opens something in this tab: every other tab closes. `undefined` closes all (Escape, a click outside the layer). */
  function openOnly(itemId: string | undefined) {
    for (const other of [...openStrips]) {
      if (other === itemId) continue;
      const x = entries.get(other);
      if (x && closeTab(other, x)) api.render(other, x.anchor, x.state); else openStrips.delete(other);
    }
  }
  /** A press anywhere outside the layer closes the open tab. Listening only costs a size check while nothing is open. */
  function onOutside(ev: Event) {
    if (!openStrips.size) return;
    const target = ev.target as Node | null;
    try { if (target && lay().host.contains(target)) return; } catch { /* a target the layer cannot be asked about counts as outside */ }
    openOnly(undefined);
  }

  // ── rest or full: in the layout "strip" a result rests as a small chip; the full line shows on demand ──────────────────
  /** Is the resting chip in use? Not with the reader's switch "Always show the full result line", and not in the other layouts (their tab only carries the chips that must be read). */
  const restingNow = () => layout() === "strip" && prefs.fullLine !== true;
  /** the post whose full line the pointer asks for · the tab under the pointer right now (it becomes `hoverId` after HOVER_INTENT_MS) */
  let hoverId: string | undefined;
  let hoverWant: string | undefined;
  let hoverTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * The full line shows: always when the chip is not in use; while something is open under the pill or the reader pressed the chip;
   * for a dimmed post (its "Show" button must be in reach); while the pointer rests on the tab's chip or on its unfolded line (never
   * merely on the post: a line that unfolds over the next post would take the click meant for it); while the keyboard focus is in the
   * tab. ONE attribute on our own host says which form shows (the chip alone, or the chip with the line beside it); no layout read,
   * no layer sync, nothing on the post.
   */
  function syncRest(itemId: string, e: Entry) {
    const full = !restingNow() || !!e.tabOpen || !!e.peek || dimmed(e) || hoverId === itemId || !!e.focusIn;
    if (e.host.hasAttribute("data-rest") === full) e.host.toggleAttribute("data-rest", !full);
  }
  /**
   * Is the keyboard focus in this tab? Read from the tab itself, never remembered from an event: a control that a render removed
   * sends no `focusout` in every browser, and a mouse press focuses a button too (`:focus-visible` is false there).
   */
  function syncFocus(itemId: string, e: Entry) {
    let on = false;
    try { on = !!e.root.activeElement?.matches(":focus-visible"); } catch { /* no focus model */ }
    if (on === !!e.focusIn) return;
    e.focusIn = on;
    syncRest(itemId, e);
  }
  /** "Details" of a tab: open or close its panel. */
  function toggleTab(itemId: string, e: Entry) {
    // the line has details now: a press that only showed the sentence (`restPress`) is over, or the line would stay after closing
    e.peek = false;
    e.expanded = !e.expanded;
    if (e.expanded) { e.chip = undefined; openOnly(itemId); flashOpen(itemId); }
    api.render(itemId, e.anchor, e.state);
  }
  /** A press on the resting chip (mouse, touch, Enter, Space): the details, like a press on the line; a line without details shows in full instead. */
  function restPress(itemId: string, e: Entry) {
    if (e.canToggle) { toggleTab(itemId, e); return; }
    e.peek = !e.peek;
    if (e.peek) openOnly(itemId);
    api.render(itemId, e.anchor, e.state);
  }
  /**
   * The item whose TAB this element is: only our own host `<fedo-overlay data-fedo-id>`. A document listener sees an event from inside
   * the tab's shadow root retargeted to that host, and the host's box outside the chip and the line takes no pointer events, so this
   * is true only while the pointer is on the chip or on the unfolded line. Not the post (its `data-fedo-id` is the same id), not a
   * picture badge or a cover. One `closest`; nothing is written.
   */
  function idAt(target: EventTarget | null): string | undefined {
    try {
      const el = target as Element | null;
      if (!el || typeof el.closest !== "function") return undefined;
      const id = el.closest(`fedo-overlay[${DOM_MARKS.id}]`)?.getAttribute(DOM_MARKS.id);
      return id && entries.has(id) ? id : undefined;
    } catch { return undefined; }
  }
  /**
   * ONE passive listener on the document tells whether the pointer is on one of our tabs (`pointerover`; `pointerout` only for "left
   * the window"). No listener on a post, nothing written to it. Touch has no hover: there a tap on the chip opens the details.
   */
  function onPoint(ev: Event) {
    if (!entries.size || !restingNow()) return;
    const p = ev as PointerEvent;
    if (p.pointerType === "touch") return;
    let id: string | undefined;
    if (ev.type === "pointerout") { if (p.relatedTarget) return; } else id = idAt(p.target);
    if (id === hoverWant) return;
    hoverWant = id;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(settleHover, HOVER_INTENT_MS);
  }
  function settleHover() {
    if (hoverId === hoverWant) return;
    const was = hoverId;
    hoverId = hoverWant;
    for (const id of [was, hoverId]) { const e = id ? entries.get(id) : undefined; if (e && id) syncRest(id, e); }
  }

  // ── marks in the post's own text: the marker (ui/marks.ts) decides what is painted; this file only tells it the state ─────
  /** The posts whose result the reader has open: strip = the expanded tab, hud = the open card's post, focus = its post, buddy = the "why" view. */
  function openIds(): Set<string> {
    const open = new Set<string>();
    const now = layout();
    if (now === "strip") for (const id of openStrips) if (entries.get(id)?.expanded) open.add(id);
    if (cardOn() && currentId && !hudCollapsed) open.add(currentId);
    if (focusOn() && currentId) open.add(currentId);
    if (buddyOn() && bubbleId && bubbleId !== "idle" && bubbleView === "why") open.add(bubbleId);
    return open;
  }
  const isOpen = (itemId: string) => openIds().has(itemId);
  const dimmed = (e: Entry) => calmMode && !e.revealed && e.state.status === "done" && e.state.result.overall?.level === "high";
  /** Tell the marker the state of one post. Covered, dimmed and unfinished posts are never marked. */
  function mark(itemId: string, e: Entry, dimNow = dimmed(e)) {
    try {
      marker.update(itemId, {
        anchor: e.anchor, result: e.state.status === "done" ? e.state.result : undefined, onScreen: onScreen(itemId),
        open: isOpen(itemId), blocked: e.collapsed || dimNow || e.state.status !== "done",
      });
    } catch { /* the marker is another area's: a throw there never breaks a render */ }
  }
  /** "Open" changed for some post (a card opened, another post came into view): only the posts whose open state can differ are told. */
  let wasOpen = new Set<string>();
  function syncOpen() {
    const now = openIds();
    for (const id of new Set([...wasOpen, ...now])) { const e = entries.get(id); if (e && wasOpen.has(id) !== now.has(id)) mark(id, e); }
    wasOpen = now;
  }
  /** A technique row was clicked: its phrase gets the stronger mark, comes into view when it is off screen, and the post flashes in its colour. */
  function focusPhrase(itemId: string, e: Entry, key: string, opened: boolean) {
    let first: Range | undefined;
    try { first = marker.focus(itemId, opened ? key : undefined); } catch { first = undefined; }
    if (!opened || e.collapsed) return;
    try {
      if (first) {
        const r = first.getBoundingClientRect();
        const vh = window.innerHeight || document.documentElement.clientHeight || 0;
        if (vh && (r.bottom < 0 || r.top > vh)) (first.startContainer.parentElement ?? e.anchor).scrollIntoView?.({ block: "nearest" });
      }
    } catch { /* no layout: nothing to scroll */ }
    scanFlash(e.anchor, e.scan, catColor(theme(), groupOf(key as SignalKey)));
  }

  // ── picture badges (ui/media-banner.ts draws them as boxes in the layer) ─────────────────
  function pills(itemId: string, e: Entry, r: AnalysisResult) {
    try {
      // media entries, not verdicts: two verdicts for ONE picture must not word a platform label as a label of the whole post
      const mediaCount = r.media ? new Set(r.media.map((m) => m.mediaIndex)).size : undefined;
      renderMediaPills(e.pills, e.anchor, r.media, { theme: theme(), lang, itemId, layer: lay(), estimateBadge: prefs.aiEstimateBadge === true, mediaCount });
    } catch { /* a throw in the badge code never breaks a render */ }
  }

  // ── possible scam link / slop with a link push: a cover over the post (a box in the layer), or a chip in the tab ─────
  /** The verdict that counts now: the finished result decides; before that the glue's early verdict, or the one remembered for this id. */
  function linkOf(itemId: string, state: OverlayState): LinkVerdict | undefined {
    if (state.status === "done") {
      const l = validLink(state.result.link);
      if (l) linkVerdicts.set(itemId, l); else linkVerdicts.delete(itemId);
      return l;
    }
    const early = state.status === "pending" ? validLink(state.link) : undefined;
    if (early) linkVerdicts.set(itemId, early);
    return early ?? linkVerdicts.get(itemId);
  }
  function setCollapsed(itemId: string, e: Entry, on: boolean, kind?: LinkVerdict["kind"] | "filter") {
    if (on === e.collapsed) return;
    e.collapsed = on;
    if (!on) { e.anchor.removeAttribute(DOM_MARKS.collapsed); hiddenIds.delete(itemId); return; }
    // a marker only (ui/scan.ts reads it): no page rule hangs on it, the post keeps its size and is covered by a box in the layer
    e.anchor.setAttribute(DOM_MARKS.collapsed, "");
    hiddenIds.add(itemId);
    scanStop(e.scan);
    try { marker.drop(itemId); } catch { /* the marker is another area's */ }
    try { console.debug("[fedo:ui] covered", itemId, kind); } catch { /* no console */ }
  }
  function unblock(itemId: string, e: Entry) {
    setCollapsed(itemId, e, false);
    lay().drop(`cover:${itemId}`);
    e.blockSig = "";
  }
  /**
   * Covers the post, or takes the cover away. Returns the link state the tab shows as a chip ("hint": nothing may be covered;
   * "opened": the reader chose to see a covered post), or undefined when there is no verdict or the post is covered.
   * One cover per post: a possible scam link first, then the reader's content filter (ui/filter-cover.ts), then a slop link push.
   */
  function syncBlock(itemId: string, e: Entry): LinkState | undefined {
    const found = linkOf(itemId, e.state);
    const slop = slopModeOf(prefs);
    // slop with the reader's setting "off" shows nothing at all
    const v = found && !(found.kind === "slop" && slop === "off") ? found : undefined;
    // Covering for a link pattern is for X only in this round, never for a whole page, and only once the reader's saved switches are known.
    const may = !!v && v.action === "block" && prefsLoaded && (v.kind === "scam" ? prefs.hideScam : slop === "collapse")
      && itemId.startsWith("x:") && !e.whole && e.anchor !== document.body && e.anchor !== document.documentElement;
    const opened = shownIds.has(itemId);
    // the reader's own content filter: X posts and news teaser cards, never a whole page, never before the saved switches are known
    const mine = filterFor(itemId, e.state, {
      on: prefsLoaded ? filtersOf(prefs) : undefined,
      eligible: filterPlace(itemId) && !e.whole && e.anchor !== document.body && e.anchor !== document.documentElement,
      opened, scamCovers: may && !opened && v!.kind === "scam", onScreen: io ? inView.has(itemId) : false,
    });
    const byFilter = mine.cover;
    if (!v && !byFilter) { unblock(itemId, e); return undefined; }
    // a cover changes no height, so it applies wherever the post is (also above the viewport)
    const collapse = byFilter || (may && !opened);
    setCollapsed(itemId, e, collapse, byFilter ? "filter" : v!.kind);
    if (!collapse) { lay().drop(`cover:${itemId}`); e.blockSig = ""; return { v: v!, mode: may && opened ? "opened" : "hint" }; }
    e.coverLine = byFilter ? filterCoverLine(mine.keys, lang) : t(lang, `block.${v!.kind}.title` as const);
    if (!e.block) {
      const host = document.createElement("fedo-block");
      host.dataset.layer = "cover";
      host.dataset.fedoId = itemId;
      for (const ev of ["click", "mousedown", "pointerdown", "touchstart"]) host.addEventListener(ev, (x) => x.stopPropagation());
      host.attachShadow({ mode: "open" }).innerHTML = `<style>${OVERLAY_CSS}</style><div class="block" role="note"></div>`;
      e.block = host;
    }
    lay().put(`cover:${itemId}`, e.block, { kind: "cover", target: e.anchor, owner: itemId });
    e.block.dataset.theme = theme();
    const cb = theme().endsWith("-cb");
    const html = byFilter ? filterCoverHtml(mine, lang, cb) : blockHtml(v!, "collapsed", lang, cb) + filterAlsoHtml(mine.keys, lang);
    if (html === e.blockSig) return undefined;
    e.blockSig = html;
    const box = e.block.shadowRoot!.querySelector<HTMLElement>(".block")!;
    box.dataset.kind = byFilter ? "filter" : v!.kind;
    box.dataset.mode = "collapsed";
    box.innerHTML = html;
    // only a real reader action uncovers a post (the shadow root is open, the page could click from script)
    box.querySelector("[data-show]")?.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (!ev.isTrusted) return;
      shownIds.add(itemId);
      // one click shows the post for EVERY reason: when the reader's filter matched (alone or as a line on a scam cover), calm mode must not ask for a second click
      if (mine.keys.length) e.revealed = true;
      if (!byFilter) {
        // the chip that takes the cover's place opens its box at once: what was covered, why, and "Hide again"
        e.chip = v!.kind === "slop" && e.state.status === "done" && validSlop(e.state.result.slop) ? "slop" : "link";
        e.expanded = false;
        openOnly(itemId);
      }
      api.render(itemId, e.anchor, e.state);
      (e.root.querySelector<HTMLElement>("[data-hide]") ?? e.root.querySelector<HTMLElement>("[data-rest-chip]:not([hidden])"))?.focus();
    });
    return undefined;
  }

  /** The fixed views that follow the post in view. Each one removes itself when its layout is not active. */
  function renderFixed() {
    renderHud();
    renderBuddy();
    renderFocus();
    renderPill();
  }
  /** Posts with a finished result, kept up to date on every state change and removal (no walk over all posts per render). */
  let doneN = 0;
  const doneCount = () => doneN;
  /** A fixed host (buddy / focus / floating card): own shadow root, taps never reach the page underneath. */
  function fixedHost(tag: string, cls: string, html: string) {
    const host = document.createElement(tag);
    host.className = cls;
    for (const ev of ["click", "mousedown", "pointerdown", "touchstart", "wheel"]) host.addEventListener(ev, (x) => x.stopPropagation());
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${OVERLAY_CSS}</style>${html}`;
    document.body.appendChild(host);
    return { host, root };
  }

  // ── fact-checks: one state per claim, shared by every layout ─────────────────────────
  const fcs = new Map<string, { req: FactCheckRequest; state: FcState; itemId?: string }>();
  let selSeq = 0;
  function startFc(key: string, req: FactCheckRequest, itemId?: string) {
    const state: FcState = !features.factCheck ? { status: "off" } : !cloud ? { status: "needs-cloud" } : { status: "pending", startedAt: Date.now() };
    fcs.set(key, { req, state, itemId });
    if (state.status !== "pending") return;
    const g0 = gen;
    runCheck(opts.actions?.factCheck, req).then((result) => {
      const cur = fcs.get(key);
      // closed, restarted, its post removed, or the whole overlay cleared meanwhile: drop the answer silently
      if (g0 !== gen || !cur || cur.state !== state || (itemId && !entries.has(itemId))) return;
      cur.state = { status: "done", result };
      announce(announceText(result, lang));
      const e = itemId ? entries.get(itemId) : undefined;
      if (e && itemId) api.render(itemId, e.anchor, e.state);
      if (float?.key === key) renderFloat();
    });
  }

  // ── screen-reader announcements: one polite live region per page ──────────────────────
  let live: HTMLElement | undefined;
  let lastAnnounce: number | undefined;
  let announceTimer: ReturnType<typeof setTimeout> | undefined;
  function announce(text: string) {
    if (!live?.isConnected) {
      live = document.createElement("fedo-live");
      live.setAttribute("role", "status");
      live.setAttribute("aria-live", "polite");
      live.style.cssText = "position:fixed;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;";
      document.body.appendChild(live);
    }
    const el = live;
    // a fresh text node in a region that already exists is what screen readers reliably pick up
    setTimeout(() => { el.textContent = text; }, 60);
    lastAnnounce = Date.now();
  }
  /** Buddy messages are throttled to one per 5 s; the newest waiting message wins, and only while its post is still in view. */
  function announceBuddy(id: string, text: string) {
    clearTimeout(announceTimer);
    const wait = announceDelay(lastAnnounce, Date.now());
    if (!wait) return announce(text);
    announceTimer = setTimeout(() => { if (currentId === id && bubbleId === id) announce(text); }, wait);
  }

  // ── buddy: a quiet companion bottom-right that speaks only when something stands out ───────
  let buddy: { host: HTMLElement; root: ShadowRoot } | undefined;
  /** the post whose bubble is on screen, and what the bubble shows */
  let bubbleId: string | undefined;
  let bubbleView: "say" | "why" | "claim" = "say";
  /** one bubble per post: a dismissed post stays quiet; the orb opens it again on request */
  const dismissed = new Set<string>();
  let forced: string | undefined;
  let fadeToken = 0;
  /** video notes ("muted", "cannot hear this video"): said once per post. `noteShown` = the post whose bubble is such a note right now. */
  const noted = new Set<string>();
  let noteShown: string | undefined;

  function ensureBuddy() {
    if (!buddyOn()) { buddy?.host.remove(); buddy = undefined; bubbleId = undefined; return; }
    if (buddy?.host.isConnected) return;
    buddy = fixedHost("fedo-buddy", "buddy", `<div class="bwrap"><div class="bslot"></div><div class="orbwrap"><span class="count" aria-hidden="true"></span><button class="orb" data-orb>${EYE}</button></div></div>`);
    buddy.root.querySelector("[data-orb]")!.addEventListener("click", () => {
      if (layout() === "focus") { foldFocus(false); focus?.root.querySelector<HTMLElement>("[data-collapse]")?.focus(); return; }
      const id = currentId;
      if (!id) { forced = forced === "idle" ? undefined : "idle"; renderBuddy(); return; }
      if (bubbleId === id) { dismissBubble(); return; }
      dismissed.delete(id);
      forced = id;
      // the reader asks about the post in view: show which one that is
      flashOpen(id);
      renderBuddy();
      buddy?.root.querySelector<HTMLElement>(".bubble button")?.focus();
    });
  }

  function dismissBubble() {
    const id = bubbleId;
    if (!id) return;
    const hadFocus = !!buddy?.root.activeElement && buddy.root.activeElement !== buddy.root.querySelector("[data-orb]");
    if (id !== "idle") dismissed.add(id);
    forced = undefined;
    renderBuddy();
    if (hadFocus) buddy?.root.querySelector<HTMLElement>("[data-orb]")?.focus();
  }

  function renderBuddy(countOnly = false) {
    drawBuddy(countOnly);
    syncOpen();
  }
  function drawBuddy(countOnly: boolean) {
    ensureBuddy();
    if (!buddy) return;
    const root = buddy.root;
    buddy.host.dataset.theme = theme();
    const n = doneCount();
    root.querySelector(".count")!.textContent = t(lang, "buddy.checked", { n });
    const orb = root.querySelector<HTMLElement>("[data-orb]")!;
    orb.setAttribute("aria-label", `${t(lang, "buddy.orb", { n })}. ${t(lang, layout() === "focus" ? "buddy.orbFocus" : "buddy.orbOpen")}`);
    if (countOnly) return;

    const id = currentId;
    const e = id ? entries.get(id) : undefined;
    // a covered post: the buddy neither speaks about it nor explains it; asked through the orb it says the cover's line
    const msg: BuddyMessage | undefined = e?.state.status === "done" && !e.collapsed ? buddyMessage(e.state.result, { minScore, features, estimateBadge: prefs.aiEstimateBadge === true }, lang) : undefined;
    const speak = !!id && !!msg && !dismissed.has(id);
    // the video of the post in view: a ring while Contra listens, and one sentence (once per post) when it is muted or when something
    // about THIS video keeps Contra from hearing it. A reason that holds for every video (Local mode, not set up, the daily limit, this
    // browser; no reason = what older glue meant by "this browser") never opens the bubble by itself (it would speak under every video
    // post); a bubble that is open anyway (it speaks for something else, or the reader pressed the orb) still carries it as its quiet
    // second line.
    const vp = e && !e.collapsed && e.state.status !== "error" ? e.state.progress : undefined;
    const quietWhy = vp?.phase === "unavailable" && (!vp.reason || vp.reason === "local" || vp.reason === "setup" || vp.reason === "limit" || vp.reason === "browser");
    const note = vp && (vp.phase === "muted" || vp.phase === "unavailable") ? videoNote(lang, vp) : "";
    const sayNote = !!id && !msg && !!note && !quietWhy && !dismissed.has(id) && !noted.has(id);
    if (noteShown && noteShown !== (sayNote ? id : undefined)) { noted.add(noteShown); noteShown = undefined; }
    // one hint at a time: while the marked-text card is open (same corner), the bubble waits
    const shownId = float ? undefined : speak || sayNote ? id : forced && forced === (id ?? "idle") ? forced : undefined;
    orb.dataset.ring = !e ? "idle" : vp && (vp.phase === "listening" || vp.phase === "transcribing") ? "live" : e.state.status === "pending" ? "busy" : msg ? "speak" : "quiet";
    if (msg?.signal) orb.dataset.group = groupOf(msg.signal.key); else if (msg?.reason === "media") orb.dataset.group = "synthetic"; else delete orb.dataset.group;
    orb.setAttribute("aria-expanded", String(!!shownId && layout() !== "focus"));

    const slot = root.querySelector<HTMLElement>(".bslot")!;
    if (!shownId) {
      // the post scrolled away or the hint was dismissed: fade out, then empty
      if (bubbleId) {
        const token = ++fadeToken;
        slot.firstElementChild?.classList.add("out");
        setTimeout(() => { if (token === fadeToken && !bubbleId) slot.innerHTML = ""; }, 180);
      }
      bubbleId = undefined;
      bubbleView = "say";
      return;
    }
    fadeToken++;
    const fresh = bubbleId !== shownId;
    if (fresh) bubbleView = "say";
    const text = msg?.text ?? (sayNote ? note : !e ? t(lang, "buddy.idle") : e.collapsed ? e.coverLine ?? "" : e.state.status === "pending" ? t(lang, "buddy.pending") : e.state.status === "error" ? t(lang, "buddy.error")
      : e.state.result.coverage === "insufficient" ? t(lang, "buddy.insufficient") : t(lang, "buddy.quiet"));
    if (sayNote && shownId === id) noteShown = id;
    // a bubble that is open for another reason still carries the video note as a quiet second line
    const vline = note && text !== note ? `<p class="vnote">${esc(note)}</p>` : "";
    const claim = msg?.claim;
    const ckey = claim && id ? claimKey(id, claim.id) : undefined;
    const fcState = ckey ? fcs.get(ckey)?.state : undefined;
    const canWhy = e?.state.status === "done" && !e.collapsed;
    // calm mode dims this post: the bubble always offers the way back (also after "Why?")
    const dim = !!e && !e.collapsed && calmMode && !e.revealed && e.state.status === "done" && e.state.result.overall?.level === "high";
    const actions = [
      canWhy ? `<button class="btn small bb" data-bwhy aria-expanded="${bubbleView === "why"}">${esc(t(lang, "buddy.why"))}</button>` : "",
      ckey ? `<button class="btn small bb" data-bclaim aria-expanded="${bubbleView === "claim"}">${esc(t(lang, "buddy.checkClaim"))}</button>` : "",
      dim ? `<button class="btn small bb" data-reveal>${esc(t(lang, "buddy.show"))}</button>` : "",
    ].join("");
    let extra = "";
    if (bubbleView === "why" && e && canWhy) extra = `<div class="bview">${renderView(e, e.state, { minScore, cb: theme().endsWith("-cb"), dim, open: true, hud: true, ...ctxFor(id!) })}</div>`;
    if (bubbleView === "claim" && claim && ckey) extra = `<div class="bview">${fcState ? factCheckCardHtml(ckey, claim.text, fcState, lang, { showClaim: true }) : ""}</div>`;
    // keep keyboard focus on the same control across live re-renders
    const active = root.activeElement as HTMLElement | null;
    const keep = active && slot.contains(active) ? [...slot.querySelectorAll("button")].indexOf(active as HTMLButtonElement) : -1;
    slot.innerHTML = `<section class="bubble${fresh ? " swap" : ""}" aria-label="${esc(t(lang, "buddy.name"))}">
      <div class="bhd"><p class="say">${esc(text)}</p><button class="bx" data-bclose aria-label="${esc(t(lang, "buddy.close"))}">${CLOSE}</button></div>
      ${vline}${actions ? `<div class="acts">${actions}</div>` : ""}${extra}</section>`;
    if (keep >= 0) slot.querySelectorAll("button")[keep]?.focus();
    const on = (sel: string, fn: (ev: Event) => void) => slot.querySelector(sel)?.addEventListener("click", (ev) => { ev.stopPropagation(); fn(ev); });
    on("[data-bclose]", dismissBubble);
    on("[data-bwhy]", () => { bubbleView = bubbleView === "why" ? "say" : "why"; if (bubbleView === "why") flashOpen(id); renderBuddy(); slot.querySelector<HTMLElement>("[data-bwhy]")?.focus(); });
    on("[data-bclaim]", (ev) => {
      if (bubbleView === "claim") { bubbleView = "say"; renderBuddy(); slot.querySelector<HTMLElement>("[data-bclaim]")?.focus(); return; }
      // starts a cloud request: only for a real reader action (see wire())
      if (ckey && claim && e && !fcs.has(ckey) && ev.isTrusted) { startFc(ckey, { claim: claim.text, context: postContext(e.anchor), url: postUrl(id!, e.anchor), lang }, id); e.fcFolded.delete(ckey); openOnly(id); }
      bubbleView = "claim";
      renderBuddy();
      slot.querySelector<HTMLElement>("[data-fc-close]")?.focus();
    });
    if (e && id) {
      wire(slot, e, id, () => {}, () => renderBuddy());
      // closing the card inside the bubble goes back to the sentence
      slot.querySelector(".bview [data-fc-close]")?.addEventListener("click", () => { if (bubbleView === "claim") { bubbleView = "say"; renderBuddy(); } });
      if (bubbleView === "why") animateMeters({ ...e, root } as unknown as Entry);
    }
    if (fresh && speak && msg) announceBuddy(shownId, msg.text);
    else if (fresh && sayNote) announceBuddy(shownId, note);
    bubbleId = shownId;
  }

  // ── focus: the big view, a full-height panel on the right ───────────────────────────────
  let focus: { host: HTMLElement; root: ShadowRoot } | undefined;
  let focusShownId: string | undefined;
  function ensureFocus() {
    if (!focusOn()) { focus?.host.remove(); focus = undefined; focusShownId = undefined; return; }
    if (focus?.host.isConnected) return;
    focus = fixedHost("fedo-focus", "focus", `<aside class="focus" aria-label="Contra · ${esc(t(lang, "focus.title"))}"><div class="prog"><i></i></div>
      <div class="top"><span class="eye">${EYE}</span><span class="brand">Contra · ${esc(t(lang, "focus.title"))} <span data-count></span></span><button class="fold" data-collapse aria-label="${esc(t(lang, "focus.collapse"))}" title="${esc(t(lang, "focus.collapse"))}">${COLLAPSE}</button></div>
      <div class="who" data-who></div><div class="view fbody" tabindex="0" role="region" aria-label="${esc(t(lang, "focus.title"))}"></div></aside>`);
    focus.root.querySelector("[data-collapse]")!.addEventListener("click", () => {
      foldFocus(true);
      buddy?.root.querySelector<HTMLElement>("[data-orb]")?.focus();
    });
  }
  function renderFocus(countOnly = false) {
    drawFocus(countOnly);
    syncOpen();
  }
  function drawFocus(countOnly: boolean) {
    ensureFocus();
    if (!focus) return;
    const root = focus.root;
    focus.host.dataset.theme = theme();
    const n = doneCount();
    root.querySelector("[data-count]")!.textContent = n ? `· ${t(lang, "buddy.checked", { n })}` : "";
    if (countOnly) return;
    const id = currentId;
    const e = id ? entries.get(id) : undefined;
    const who = root.querySelector<HTMLElement>("[data-who]")!, view = root.querySelector<HTMLElement>(".fbody")!, prog = root.querySelector(".prog")!;
    if (!e || !id) { focusShownId = undefined; who.innerHTML = ""; prog.className = "prog"; view.innerHTML = `<div class="idle">${esc(t(lang, "focus.idle"))}</div>`; return; }
    // a covered post: the panel says what its cover says, never the post's author, words or techniques
    if (e.collapsed) { focusShownId = id; who.innerHTML = ""; setProg(prog, e.state); view.innerHTML = `<div class="idle">${esc(e.coverLine ?? "")}</div>`; return; }
    const a = authorFrom(e.anchor, id, metaOf(e.state));
    setProg(prog, e.state);
    const dim = calmMode && !e.revealed && e.state.status === "done" && e.state.result.overall?.level === "high";
    who.innerHTML = `<span class="name">${a.displayName ? `<b>${esc(a.displayName)}</b> ` : ""}@${esc(a.handle)}</span>${e.state.status === "done" ? tags(e.state, { minScore, dim, lang, cb: theme().endsWith("-cb") }) : ""}`;
    const scrolled = focusShownId === id ? view.scrollTop : 0;
    const active = root.activeElement as HTMLElement | null;
    const keep = active && view.contains(active) ? [...view.querySelectorAll("button, a")].indexOf(active) : -1;
    view.innerHTML = `<div class="body${focusShownId === id ? "" : " swap"}">${renderView(e, e.state, { minScore, cb: theme().endsWith("-cb"), dim, open: true, hud: true, focus: true, ...ctxFor(id) })}</div>`;
    view.scrollTop = scrolled;
    if (keep >= 0) view.querySelectorAll<HTMLElement>("button, a")[keep]?.focus();
    focusShownId = id;
    for (const part of [who, view]) wire(part, e, id, () => {}, () => renderFocus());
    animateMeters({ ...e, root } as unknown as Entry);
  }

  // ── floating fact-check card for text the user marked on any page ────────────────────────
  let float: { host: HTMLElement; root: ShadowRoot; key: string } | undefined;
  /** Where the keyboard focus was before the card opened: it goes back there on close. */
  let floatReturn: HTMLElement | undefined;
  function openFloat(key: string) {
    if (!float?.host.isConnected) {
      const prev = document.activeElement as HTMLElement | null;
      floatReturn = prev && prev !== document.body ? prev : undefined;
      const f = fixedHost("fedo-factcheck", "fcfloat", `<div class="fcwrap" tabindex="-1"></div>`);
      float = { ...f, key };
    }
    float.key = key;
    renderFloat();
    renderBuddy();
    float.root.querySelector<HTMLElement>(".fcwrap")?.focus({ preventScroll: true });
  }
  function closeFloat() {
    if (!float) return;
    const hadFocus = !!float.root.activeElement || document.activeElement === float.host;
    fcs.delete(float.key);
    float.host.remove();
    float = undefined;
    renderBuddy();
    if (hadFocus && floatReturn?.isConnected) floatReturn.focus?.({ preventScroll: true });
    floatReturn = undefined;
  }
  function renderFloat() {
    if (!float) return;
    const f = fcs.get(float.key);
    if (!f) { closeFloat(); return; }
    float.host.dataset.theme = theme();
    float.host.classList.toggle("above", buddyOn());
    const wrap = float.root.querySelector<HTMLElement>(".fcwrap")!;
    // the card is rebuilt when the answer arrives: keep the keyboard on the same control (or on the card itself)
    const active = float.root.activeElement as HTMLElement | null;
    const keep = !active ? undefined : active === wrap ? "wrap" : active.hasAttribute("data-fc-close") ? "[data-fc-close]" : active.hasAttribute("data-fc-retry") ? "[data-fc-retry]" : "wrap";
    wrap.innerHTML = factCheckCardHtml(float.key, f.req.claim, f.state, lang, { showClaim: true });
    if (keep) ((keep === "wrap" ? null : wrap.querySelector<HTMLElement>(keep)) ?? wrap.querySelector<HTMLElement>("[data-fc-close]") ?? wrap).focus({ preventScroll: true });
    wrap.querySelector("[data-fc-close]")?.addEventListener("click", (ev) => { ev.stopPropagation(); closeFloat(); });
    wrap.querySelector("[data-fc-retry]")?.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (!ev.isTrusted) return; // a retry sends the claim again: reader action only
      const key = float!.key;
      startFc(key, f.req);
      renderFloat();
      float?.root.querySelector<HTMLElement>("[data-fc-close]")?.focus();
    });
  }

  /** Esc closes the newest hint: an open tab (panel, chip box; a fact-check card folds) first, then the marked-text card, then the buddy's bubble. */
  function onKey(ev: KeyboardEvent) {
    if (ev.key !== "Escape") return;
    // the card under the pill at the top: Esc closes it only while the keyboard is in the pill or the card (never a key a page dialog needs)
    if (pinned && pillOn() && inTop()) { pin(false); topUi?.focus(); return; }
    if (openStrips.size) { openOnly(undefined); return; }
    if (float) { closeFloat(); return; }
    if (bubbleId && buddy) dismissBubble();
  }
  let keyOn = false;
  const OUTSIDE = { capture: true, passive: true } as const;
  const listenKeys = () => {
    if (keyOn || typeof window === "undefined" || typeof window.addEventListener !== "function") return;
    window.addEventListener("keydown", onKey);
    try {
      document.addEventListener("pointerdown", onOutside, OUTSIDE);
      document.addEventListener("pointerover", onPoint, OUTSIDE);
      document.addEventListener("pointerout", onPoint, OUTSIDE);
    } catch { /* a document without events */ }
    keyOn = true;
  };
  listenKeys();

  const api: OverlayRenderer = {
    render(itemId, anchor, state) {
      startTicker();
      subscribe();
      listenKeys();
      const layoutBefore = layout();
      const e = mount(itemId, anchor);
      // a whole-page item arrived (or stopped being one): "strip" shows as "hud" on this page, so the other posts move too (only with the pill at the top switched off)
      if (layout() !== layoutBefore) for (const [id, x] of [...entries]) if (id !== itemId) api.render(id, x.anchor, x.state);
      // the one layout read of this render, before anything is written: is the post narrow (a teaser card)?
      if (e.sizedFor !== state.status) { e.sizedFor = state.status; const w = widthOf(anchor); e.compact = w > 0 && w < COMPACT_BELOW; }
      doneN += (state.status === "done" ? 1 : 0) - (e.state.status === "done" ? 1 : 0);
      if (state.status === "pending" && e.state.status !== "pending") e.pendingSince = Date.now();
      if (state.status === "pending" && !e.pendingSince) e.pendingSince = Date.now();
      if (state.status !== "pending") e.pendingSince = undefined;
      e.state = state;
      e.host.dataset.theme = theme();
      if (state.status === "done") track(e, state.result);
      // progress bar: fills while the AI works (eased to 90%), completes on done, fades out, stays as a hairline
      const prog = e.root.querySelector(".prog")!;
      setProg(prog, state);
      // calm mode: dim, never hide. A veil in the layer lies over the post; the post's own styles are never touched.
      const dim = calmMode && !e.revealed && state.status === "done" && state.result.overall?.level === "high";
      // possible scam link: the cover comes first, before anything else is drawn for the post
      const link = syncBlock(itemId, e);
      // the marker learns the new state BEFORE any view is built: the panel rows ask it why a quote is not marked (`missing`), and
      // on the first "done" render it would still hold the pending state. The call at the end tells it the final open state.
      mark(itemId, e, dim);
      if (dim && !e.collapsed) {
        if (!e.veil) { e.veil = document.createElement("fedo-veil"); e.veil.dataset.fedoId = itemId; e.veil.style.setProperty("pointer-events", "none"); }
        e.veil.style.setProperty("background", hostIsDark() ? "rgba(0,0,0,.62)" : "rgba(255,255,255,.68)");
        lay().put(`veil:${itemId}`, e.veil, { kind: "veil", target: anchor, owner: itemId });
      } else lay().drop(`veil:${itemId}`);
      // the outline: never by itself (no pulse while pending, no flash for a result). A flash the reader started stops when the
      // post is covered or its analysis fails.
      if (e.collapsed || state.status === "error") scanStop(e.scan);
      // the tab: the result line (layout "strip"), or only what must be visible without opening anything (chips, the fact-check button)
      const now = layout();
      const view = e.root.querySelector(".view")!;
      const notice = state.status === "done" ? validSlop(state.result.slop) : undefined;
      const slop = notice && slopModeOf(prefs) !== "off" && state.status === "done" && !state.result.partial && !e.slopDismissed ? notice : undefined;
      if (e.chip === "slop" && !slop) e.chip = undefined;
      if (e.chip === "link" && (!link || (link.v.kind === "slop" && notice))) e.chip = undefined;
      const ctx: ViewCtx = { minScore, cb: theme().endsWith("-cb"), dim, open: e.expanded, hud: false, bar: true, link, notice, slop, chip: e.chip, meta: metaOf(state), ...ctxFor(itemId) };
      // a picture or video of the post that carries a badge: the resting chip names it with one word
      if (state.status === "done" && features.mediaCheck) { try { ctx.media = strongMedia(state.result, { estimateBadge: prefs.aiEstimateBadge === true }); } catch { /* the badge code is another area's */ } }
      const tab = tabView(e, state, ctx, now === "strip");
      // the tab is rebuilt: the keyboard stays on the same control (the toggle, a chip, a fact-check button), whoever asked for the render
      const keep = focusKey(e.root, view);
      view.innerHTML = tab.html;
      e.host.toggleAttribute("data-only", now !== "strip");
      e.host.toggleAttribute("data-compact", e.compact);
      // never for a whole-page item (its bottom edge is the end of the page) and never while the post is covered
      const show = !e.whole && !e.collapsed && tab.html !== "";
      e.tabShown = show;
      if (show) lay().put(`tab:${itemId}`, e.host, { kind: "tab", target: anchor, owner: itemId, compact: e.compact, z: tab.open ? 3 : 2 });
      else lay().drop(`tab:${itemId}`);
      if (show && (tab.open || e.peek)) openStrips.add(itemId); else openStrips.delete(itemId);
      // rest or full: the chip is drawn for the layout "strip" (unless the reader wants the full line always), the host says which form shows
      e.tabOpen = tab.open;
      e.canToggle = tab.toggle;
      const chipOn = show && restingNow();
      e.sum = restChip(state, ctx);
      // the tab's own chip names the strongest technique (`restNames`: calm mode and a compact card with a video being listened to
      // keep the number); the pill at the top keeps the number form of `e.sum`
      // a video that was heard and whose techniques the analyzer placed in the text or the video says "Learn more" (`learnMore`)
      drawRest(e, chipOn ? restChip(state, ctx, restNames(REST_NAMES_TECHNIQUE, calmMode, e.compact, state), learnMore(VIDEO_LEARN_MORE, calmMode, state)) : undefined);
      e.host.toggleAttribute("data-chip", chipOn);
      syncRest(itemId, e);
      const again = () => api.render(itemId, e.anchor, e.state);
      wire(view, e, itemId, () => toggleTab(itemId, e), again);
      if (keep) { try { view.querySelector<HTMLElement>(keep)?.focus({ preventScroll: true }); } catch { /* a control that cannot take the focus */ } }
      // the focused control may be gone with the old view (no successor): the line must not stay for a focus that is nowhere
      syncFocus(itemId, e);
      animateMeters(e);
      // With an IntersectionObserver only the observer picks the post in view (a late result for a post that
      // scrolled away must not take over the panel). Without one (tests, old browsers) the first post is used.
      // Another post's render only changes the card's counter: rebuilding the card would swap its buttons under the pointer
      // several times a second while the feed loads.
      const cardNow = cardOn(), pillNow = pillOn();
      // without an observer (tests, old browsers) a whole page takes the place of an ordinary post: it is what the reader reads
      if ((cardNow || pillNow) && !io && e.whole && currentId !== itemId && !entries.get(currentId ?? "")?.whole) currentId = itemId;
      if ((cardNow || pillNow) && (itemId === currentId || (!currentId && !io))) { if (!currentId) currentId = itemId; renderHud(); renderPill(); }
      else if (cardNow || pillNow) {
        if (cardNow && !hud?.host.isConnected) renderHud();
        else if (cardNow && hud) hud.root.querySelector("[data-count]")!.textContent = doneN ? t(lang, "hud.analyzed", { n: doneN }) : "";
        if (pillNow && !topUi?.host.isConnected) renderPill();
      }
      if (now === "buddy" || now === "focus") {
        if (!currentId && !io) currentId = itemId;
        // another post finished: only the counter changes; the post in view re-renders fully
        if (itemId === currentId) { renderBuddy(); renderFocus(); } else { renderBuddy(true); renderFocus(true); }
      }
      // picture badges: boxes in the layer; none while the post is covered
      if (!features.mediaCheck || e.collapsed) clearPills(e.pills);
      else if (state.status === "done") pills(itemId, e, state.result);
      if (state.status === "done") {
        doneIds.add(itemId);
        // a picture estimate is not a wording technique: it never makes a post one "with signals"
        if (loud(state.result, minScore).length > 0) signalIds.add(itemId);
      }
      // the stored totals and the log: at most once per id per page, whatever happens to this overlay
      if (state.status === "done" && !state.result.partial && countStats && !countedIds.has(itemId)) {
        countedIds.add(itemId);
        const shown = loud(state.result, minScore);
        bumpStats(shown.length > 0, shown[0] ? groupOf(shown[0].key) : undefined).catch(() => {});
        appendLog(entryFrom(itemId, anchor, state.result, isSlop(state.result), state.meta)).catch(() => {});
      }
      mark(itemId, e, dim);
      syncOpen();
    },
    remove(itemId) {
      const e = entries.get(itemId);
      const layoutBefore = layout();
      if (e) { retire(itemId, e); ratio.delete(itemId); inView.delete(itemId); if (e.state.status === "done") doneN--; }
      entries.delete(itemId);
      // the post is gone (virtual list recycled it): forget its checks and dismissals; a running check is ignored when it lands
      for (const [key, f] of fcs) if (f.itemId === itemId) fcs.delete(key);
      dismissed.delete(itemId);
      noted.delete(itemId);
      if (noteShown === itemId) noteShown = undefined;
      if (forced === itemId) forced = undefined;
      if (hoverId === itemId) hoverId = undefined;
      if (hoverWant === itemId) hoverWant = undefined;
      if (currentId === itemId) { currentId = undefined; renderFixed(); }
      // the last whole-page item left: the "strip" preference is a strip again
      if (layout() !== layoutBefore) rerenderAll();
    },
    clear() {
      gen++;
      panda?.destroy(); panda = undefined;
      entries.forEach((e, id) => retire(id, e)); entries.clear(); ratio.clear(); inView.clear(); wholeN = 0; currentId = undefined; hud?.host.remove(); hud = undefined; topUi?.destroy(); topUi = undefined;
      buddy?.host.remove(); buddy = undefined; focus?.host.remove(); focus = undefined; float?.host.remove(); float = undefined; live?.remove(); live = undefined;
      doneN = 0; fcs.clear(); dismissed.clear(); noted.clear(); noteShown = undefined; forced = undefined; bubbleId = undefined;
      try { marker.clear(); } catch { /* the marker is another area's */ }
      openStrips.clear(); wasOpen.clear();
      clearTimeout(announceTimer);
      // stop the 1 s ticker and the storage subscription (render() starts them again if the overlay is reused)
      if (ticker !== undefined) clearInterval(ticker);
      ticker = undefined;
      unsubscribe?.();
      unsubscribe = undefined;
      window.removeEventListener("keydown", onKey);
      try {
        document.removeEventListener("pointerdown", onOutside, OUTSIDE);
        document.removeEventListener("pointerover", onPoint, OUTSIDE);
        document.removeEventListener("pointerout", onPoint, OUTSIDE);
      } catch { /* a document without events */ }
      clearTimeout(hoverTimer);
      hoverId = hoverWant = undefined;
      keyOn = false;
      // the page-session sets (counted / done / with signals / opened by the reader, the link verdicts) stay: a new overlay must not count twice
    },
    counts(): PageCounts {
      let pending = 0;
      for (const e of entries.values()) if (e.state.status === "pending") pending++;
      return { analysed: doneIds.size, withSignals: signalIds.size, pending, hidden: hiddenIds.size, filtered: filterCoveredCount() };
    },
    configure(o: OverlayLiveOptions) {
      if (typeof o.minScore === "number") minScore = o.minScore;
      if (typeof o.calmMode === "boolean") calmMode = o.calmMode;
      if (o.features) features = { ...DEFAULT_FEATURES, ...o.features };
      if (typeof o.cloud === "boolean") cloud = o.cloud;
      // in place: no entry is dropped, open panels and running checks stay, nothing is counted again
      rerenderAll();
    },
    showFactCheck(req) {
      startTicker();
      listenKeys();
      const key = `sel:${++selSeq}`;
      const g0 = gen;
      const open = () => {
        if (g0 !== gen || selSeq !== Number(key.slice(4))) return; // cleared, or a newer selection came in meanwhile
        if (float) fcs.delete(float.key);
        startFc(key, { ...req, lang: req.lang ?? lang });
        openFloat(key);
      };
      // the first selection on a page can come before the saved language is loaded: wait for it (a few ms)
      if (prefsLoaded) open(); else void prefsReady.then(open);
    },
  };
  return api;
}

/**
 * Which control of a view holds the keyboard focus, as a selector that finds the same control after the view was rebuilt:
 * its first `data-*` attribute with its value (`[data-toggle]`, `[data-chip="link"]`, `[data-fc-close="…"]`). undefined = none.
 */
function focusKey(root: ShadowRoot, view: Element): string | undefined {
  try {
    const act = root.activeElement as HTMLElement | null;
    if (!act || act === view || !view.contains(act)) return undefined;
    for (const a of [...act.attributes]) {
      if (!a.name.startsWith("data-")) continue;
      const value = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(a.value) : a.value.replace(/["\\]/g, "\\$&");
      return a.value ? `[${a.name}="${value}"]` : `[${a.name}]`;
    }
  } catch { /* no focus model */ }
  return undefined;
}

/** The 2px line: real video progress (coveredSec / durationSec) when the glue reports it, else the eased "AI is working" fill. */
function setProg(prog: Element, state: OverlayState) {
  const vp = state.status !== "error" ? state.progress : undefined;
  const bar = prog.querySelector<HTMLElement>("i");
  if (vp && vp.phase !== "unavailable" && vp.durationSec && bar) {
    prog.className = `prog video${vp.phase === "muted" ? " muted" : ""}`;
    bar.style.width = `${Math.min(100, (vp.coveredSec / vp.durationSec) * 100)}%`;
    return;
  }
  if (bar) bar.style.width = "";
  prog.className = `prog ${progClass(state)}`;
}
/**
 * Contra heard the WHOLE video: the listening is over (phase "done", not "silent") and it covered a known duration to within 2 s.
 * "done" alone only says the listening session closed: the scraper also closes it on pause, when the video is scrolled away and at
 * its 180 s budget (scraper/video.ts). Every text that says "whole video" asks this first.
 */
export function heardWhole(p?: VideoProgress): boolean {
  if (!p || p.phase !== "done" || p.reason === "silent") return false;
  const d = p.durationSec;
  return typeof d === "number" && Number.isFinite(d) && d > 0 && p.coveredSec >= d - 2;
}
/** A closed listening session in words: the whole video, how far it was heard, or only that it was heard ("silent" has its own text). */
const doneText = (p: VideoProgress, lang: Lang) =>
  p.reason === "silent" ? t(lang, "video.silent") : heardWhole(p) ? t(lang, "video.done") : p.coveredSec > 0 ? t(lang, "video.part", { at: mmss(p.coveredSec) }) : t(lang, "video.heard");
const phaseText = (p: VideoProgress, lang: Lang) =>
  p.phase === "muted" ? t(lang, "video.muted") :
  p.phase === "listening" ? t(lang, "video.listening") :
  p.phase === "transcribing" ? (p.coveredSec ? (p.durationSec ? t(lang, "video.atOf", { at: mmss(p.coveredSec), total: mmss(p.durationSec) }) : t(lang, "video.at", { at: mmss(p.coveredSec) })) : t(lang, "video.first")) :
  p.phase === "done" ? doneText(p, lang) : "";
const etaText = (etaAt: number, lang: Lang) => { const s = Math.max(0, Math.round((etaAt - Date.now()) / 1000)); return s ? t(lang, "video.eta", { s }) : t(lang, "video.finishing"); };
const etaSpan = (lang: Lang, p?: VideoProgress) => (p && p.phase !== "unavailable" && p.phase !== "done" && p.etaAt ? `<span class="t" data-eta>${esc(etaText(p.etaAt, lang))}</span>` : "");
// ── the listening countdown: whole seconds to the next result of a video (VideoProgress.nextAt), on the chip and in the full line ──
/** Contra is listening to the video right now: only then is there a next result to count down to. */
const listens = (p?: VideoProgress): p is VideoProgress => !!p && (p.phase === "listening" || p.phase === "transcribing");
const validAt = (at: unknown): at is number => typeof at === "number" && Number.isFinite(at) && at > 0;
/** Whole seconds until `at`, rounded up: 1 until the moment itself, then 0. */
const secsTo = (at: number, now: number) => Math.max(0, Math.ceil((at - now) / 1000));
/** The chip's countdown: "12s"; "…" when the result is due and not here yet, or when the glue gave no time (older glue). */
export const nextShort = (lang: Lang, nextAt: number | undefined, now = Date.now()): string => {
  const s = validAt(nextAt) ? secsTo(nextAt, now) : 0;
  return s ? t(lang, "video.s.count", { s }) : "…";
};
/** The same countdown in words for the full line: "next result in 12s", then "next result…". */
export const nextText = (lang: Lang, nextAt: number, now = Date.now()): string => {
  const s = secsTo(nextAt, now);
  return s ? t(lang, "video.next", { s }) : t(lang, "video.nextDue");
};
const nextSpan = (lang: Lang, p?: VideoProgress) => (listens(p) && validAt(p.nextAt) ? `<span class="t" data-next>${esc(nextText(lang, p.nextAt))}</span>` : "");
/** Why the speech of a video is not analysed, in words (no reason known = "not in this browser", what older glue meant). */
const UNAVAILABLE: Record<VideoUnavailableReason, StrKey> = {
  browser: "video.unavailable", protected: "video.protected", silent: "video.silent", local: "video.local", setup: "video.setup", failed: "video.failed", embedded: "video.embedded", limit: "video.limit",
};
/**
 * The state of a post's video as one short text, for EVERY layout: muted, listening, how far, done, or why Contra cannot hear it.
 * "" when there is no video progress. Never says more than the glue reported.
 */
export const videoNote = (lang: Lang, p?: VideoProgress): string => {
  if (!p) return "";
  switch (p.phase) {
    case "muted": return t(lang, "video.muted");
    case "listening": return p.coveredSec ? (p.durationSec ? t(lang, "video.atOf", { at: mmss(p.coveredSec), total: mmss(p.durationSec) }) : t(lang, "video.at", { at: mmss(p.coveredSec) })) : t(lang, "video.listening");
    case "transcribing": return phaseText(p, lang);
    case "done": return doneText(p, lang);
    case "unavailable": return t(lang, (p.reason && Object.hasOwn(UNAVAILABLE, p.reason) ? UNAVAILABLE[p.reason] : undefined) ?? "video.unavailable");
    default: return "";
  }
};
const videoTag = (lang: Lang, p?: VideoProgress) => { const note = videoNote(lang, p); return note ? `<span class="topic vid" title="${esc(note)}">${esc(note)}</span>` : ""; };
/** The video note with its countdowns, as the full line and the fixed cards show it: state · "next result in 12s" · "full result in 40s". */
const videoLine = (lang: Lang, p?: VideoProgress) => `${videoTag(lang, p)}${nextSpan(lang, p)}${etaSpan(lang, p)}`;
/** Why Contra cannot hear a video, in two or three words (the resting chip; the sentence is UNAVAILABLE's). */
const SHORT: Record<VideoUnavailableReason, StrKey> = {
  browser: "video.s.browser", protected: "video.s.protected", silent: "video.s.silent", local: "video.s.local", setup: "video.s.setup", failed: "video.s.failed", embedded: "video.s.embedded", limit: "video.s.limit",
};
const EAR = "👂";
const MUTED = "🔇";
/**
 * The state of a post's video in its shortest form. EVERY phase has one:
 *   listening / transcribing   the ear and the seconds until the next result ("…" when it is due, or when no time is known)
 *   muted                      the muted speaker
 *   done                       "video heard" (the whole video, or nothing covered), "part heard" (see `heardWhole`), or "no speech"
 *   unavailable                the struck ear and the reason in two or three words
 * `icon` is drawn before `text`. undefined = no video progress. Never says more than `videoNote` does.
 * The resting chip (`videoBit`) draws all of them except "unavailable": a reason why Contra cannot hear a video is said in the
 * unfolded line, in Details and in the chip's accessible name, not as a constant label under every video.
 */
export function videoShort(lang: Lang, p?: VideoProgress, now = Date.now()): { icon: "ear" | "muted" | "off" | ""; text: string; live: boolean } | undefined {
  if (!p) return undefined;
  switch (p.phase) {
    case "listening":
    case "transcribing": return { icon: "ear", text: nextShort(lang, p.nextAt, now), live: true };
    case "muted": return { icon: "muted", text: "", live: false };
    case "done": return { icon: "", text: t(lang, p.reason === "silent" ? "video.s.silent" : !heardWhole(p) && p.coveredSec > 0 ? "video.s.part" : "video.s.done"), live: false };
    case "unavailable": return { icon: "off", text: t(lang, (p.reason && Object.hasOwn(SHORT, p.reason) ? SHORT[p.reason] : undefined) ?? "video.s.browser"), live: false };
    default: return undefined;
  }
}
/**
 * The chip's video part: the ear with the countdown while Contra listens, the muted speaker, "video heard". Nothing for a video Contra
 * cannot hear (phase "unavailable", every reason): that sentence is in the unfolded line, in Details and in the accessible name.
 * `brief` (a notice word stands next to the dot already): the icons only, so the chip keeps to ONE word.
 */
function videoBit(lang: Lang, p: VideoProgress | undefined, brief: boolean): string {
  const v = videoShort(lang, p);
  if (!v || p?.phase === "unavailable") return "";
  const icon = v.icon ? `<span class="qe" aria-hidden="true">${v.icon === "muted" ? MUTED : EAR}</span>` : "";
  if (v.live) return `${icon}<span class="qn" data-next-s>${esc(v.text)}</span>`;
  return `${icon}${v.text && !brief ? `<span class="qw">${esc(v.text)}</span>` : ""}`;
}
const pendingText = (secs: number, lang: Lang) => (secs < 3 ? t(lang, "pending.analyzing") : secs < 12 ? t(lang, "pending.still", { s: secs }) : t(lang, "pending.slow", { s: secs }));
const progClass = (state: OverlayState) => (state.status === "pending" ? "loading" : state.status === "error" ? "err" : state.result.partial ? "live" : "done");

// ── mass-content pattern ("slop"): a label on the post, from `result.slop` only ───────────────
/** One text per pattern the notice can name; a missing reason is a type error. */
const SLOP_KEY: Record<SlopReason, StrKey> = {
  chatbot_wording: "slop.r.chatbot_wording", stock_phrase: "slop.r.stock_phrase", stock_hook: "slop.r.stock_hook", list_scaffold: "slop.r.list_scaffold",
  cadence: "slop.r.cadence", generic_reply: "slop.r.generic_reply", repeated_text: "slop.r.repeated_text", picture_filler: "slop.r.picture_filler",
  bait_with_link: "block.r.bait_with_link",
};
/** A notice from the wire is only used when it has a known level and at least one reason this ui can word. */
export function validSlop(n: SlopNotice | null | undefined): SlopNotice | undefined {
  if (!n || typeof n !== "object" || (n.level !== "label" && n.level !== "collapse") || !Array.isArray(n.reasons)) return undefined;
  return n.reasons.some((r) => typeof r === "string" && Object.hasOwn(SLOP_KEY, r)) ? n : undefined;
}
/** The post carries a (usable) mass-content notice. About the FORM of the post, never about who wrote it. */
export const isSlop = (r: AnalysisResult) => !!validSlop(r.slop);
/**
 * The patterns in words: the texts of the notice's reasons (at most 3, unknown ones skipped), joined with ", ", capital first letter,
 * full stop. "The same text N times" needs the count; without it that reason is skipped. "" when nothing can be said.
 */
export function slopSentence(n: Pick<SlopNotice, "reasons" | "repeats">, lang: Lang): string {
  const texts: string[] = [];
  for (const r of Array.isArray(n.reasons) ? n.reasons : []) {
    if (typeof r !== "string" || !Object.hasOwn(SLOP_KEY, r)) continue;
    let text: string;
    if (r === "repeated_text") {
      const seen = n.repeats;
      if (!seen || !Number.isFinite(seen.texts) || !Number.isFinite(seen.accounts)) continue;
      text = t(lang, SLOP_KEY[r], { n: seen.texts, m: seen.accounts });
    } else text = t(lang, SLOP_KEY[r]);
    if (!texts.includes(text)) texts.push(text);
    if (texts.length === 3) break;
  }
  if (!texts.length) return "";
  const s = texts.join(", ");
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
}
/** The label's words: "AI" only with separate evidence that AI was involved (`ai === true`). */
const slopLabel = (n: SlopNotice, lang: Lang) => t(lang, n.ai === true ? "slop.label.ai" : "slop.label");

// ── live tracker bookkeeping ───────────────────────────────────────────────────────────
function track(e: Entry, r: AnalysisResult) {
  if (!r.partial && !e.liveStart) return;
  if (!e.liveStart) e.liveStart = Date.now();
  const t = (Date.now() - e.liveStart) / 1000;
  for (const s of r.signals) {
    const prev = e.peak.get(s.key) ?? 0;
    // log the moment a signal first crosses 0.5, or jumps by 15 points
    if ((prev < 0.5 && s.score >= 0.5) || (prev >= 0.5 && s.score - prev >= 0.15)) e.log.push({ t, key: s.key, evidence: s.evidence });
    if (s.score > prev) e.peak.set(s.key, s.score);
  }
}

function animateMeters(e: Entry) {
  const fills = e.root.querySelectorAll<HTMLElement>(".fill[data-key]");
  fills.forEach((f) => {
    const key = f.dataset.key!, target = Number(f.dataset.w);
    f.style.width = `${e.widths.get(key) ?? 0}%`;
    requestAnimationFrame(() => requestAnimationFrame(() => { f.style.width = `${target}%`; }));
    e.widths.set(key, target);
  });
}

// ── views ──────────────────────────────────────────────────────────────────────────────
const visible = (r: AnalysisResult, min: number) => listedSignals(r.signals).filter((s) => s.score >= min && !isTopic(s.key)).sort((a, b) => b.score - a.score);
/**
 * The wording techniques at or above the threshold. The picture estimate is not one of them: it is about a picture, one look of a
 * model, and has no badge any more. So it does not show in a summary line, does not count a post as "with signals", does not colour
 * the flash and does not make the buddy speak. `visible` stays for the panel's rows (the one place a single-look estimate is listed).
 */
const loud = (r: AnalysisResult, min: number) => visible(r, min).filter((s) => !isEstimate(s.key));
const topics = (r: AnalysisResult, min: number) => r.signals.filter((s) => s.score >= min && isTopic(s.key));
const topicTag = (r: AnalysisResult, min: number, lang: Lang) => topics(r, min).map((s) => `<span class="topic">${esc(topicSignalTag(s.key, lang))}</span>`).join("");

/** How many techniques the panel lists before "Show all". */
const TOP_N = 5;

interface ViewCtx {
  minScore: number;
  /** v0.3 */
  lang: Lang;
  features: FeatureFlags;
  cloud: boolean;
  itemId: string;
  fc: (key: string) => FcState | undefined;
  /** the focus panel: every technique, research lines visible, timeline and media always shown */
  focus?: boolean;
  /** colour-blind theme: shape glyphs instead of colour dots */
  cb: boolean;
  /** calm mode dims this post */
  dim: boolean;
  open: boolean;
  /** top-right card (tags sit next to the author, the fold button sits in the header) vs. the line under a post */
  hud: boolean;
  /** the post's own tab in the page layer (every layout): may carry the chips and the fact-check button */
  bar?: boolean;
  /** why this technique's quote is not marked in the post's text (looked for and not there); undefined = found, or not looked for */
  missing?: (key: string) => Missing | undefined;
  /** the legend of the marks, when marks are on and possible ("" otherwise) */
  legend?: () => string;
  /** the tab: is this fact-check (claim key) folded? */
  folded?: (key: string) => boolean;
  /** the tab: the link verdict shown as a chip (the post is not covered) */
  link?: LinkState;
  /** the tab: the result's usable slop notice · the notice when its chip shows (setting not "off", final result, not dismissed) */
  notice?: SlopNotice;
  slop?: SlopNotice;
  /** slop mode "off", or the reader hid this post's label: the summary line does not name the mass-content pattern */
  slopOff?: boolean;
  /** the tab: the chip whose box is open */
  chip?: "link" | "slop";
  /** the tab: the picture or video verdict of the post that carries a badge (strongest first), for the resting chip's one word */
  media?: MediaVerdict;
  /** the tab: what the glue knows about the item (for the tab's accessible name) */
  meta?: ItemMeta;
  /** the weak-signal technique of this result: its row shows the quote although it is below the threshold */
  weakKey?: SignalKey;
  weakEv?: string;
}

// ── Contra: advertising, kind of post, one-sided article, weak signal ──────────────────────────
const AD_KINDS: readonly string[] = ["hidden", "labelled", "open"];
const quoted = (text: string, lang: Lang) => (lang === "de" ? `„${text}“` : `“${text}”`);
const evidenceText = (ad: AdNotice) => (typeof ad.evidence === "string" ? ad.evidence.trim() : "");
/** One sentence for labelled / open advertising: who marks it, with the label's own words when there are any. Describes the post, never a person. */
function adLine(ad: AdNotice, lang: Lang): string {
  if (ad.kind === "open") return t(lang, "ad.open.why");
  if (ad.kind !== "labelled") return "";
  const ev = evidenceText(ad);
  if (ad.by === "platform") return ev ? t(lang, "ad.labelled.site", { quote: quoted(ev, lang) }) : t(lang, "ad.labelled.platform");
  // a model's answer, not the label's own words: an estimate, never "the post says" (a full sentence, never one that ends in a colon)
  if (ad.provider === "model") return t(lang, "ad.labelled.model");
  if (ev) return t(lang, "ad.labelled.author", { quote: quoted(ev, lang) });
  return ad.by === "author" ? t(lang, "ad.labelled.authorPlain") : "";
}
/**
 * The chip's words. A notice that rests on a model's answer alone (`provider: "model"`, hidden or labelled) is an estimate and says so;
 * a platform label is a fact about the item whoever read it.
 */
export function adName(ad: Pick<AdNotice, "kind" | "by" | "provider">, lang: Lang): string {
  const name = adLabel(ad.kind, lang);
  return ad.provider === "model" && ad.kind !== "open" && ad.by !== "platform" ? t(lang, "article.estimate", { label: name }) : name;
}
/** The advertising chip: hidden = filled in the colour of the commercial technique (with a glyph in colour-blind themes); labelled / open = quiet. */
function adChip(ad: AdNotice | undefined, c: { lang: Lang; cb: boolean }, keep = false): string {
  if (!ad || !AD_KINDS.includes(ad.kind)) return "";
  const name = esc(adName(ad, c.lang));
  if (ad.kind === "hidden") {
    const g = groupOf("commercial_persuasion");
    const est = ad.provider === "model" ? ` title="${esc(t(c.lang, "ad.hidden.model"))}"` : "";
    return `<span class="chip ad hidden${keep ? " keep" : ""}" data-group="${g}"${est}>${c.cb ? `<span class="glyph">${GLYPH[g]}</span>` : ""}${name}</span>`;
  }
  const line = adLine(ad, c.lang);
  return `<span class="chip ad${ad.kind === "open" ? " open" : ""}"${line ? ` title="${esc(line)}"` : ""}>${name}</span>`;
}
/** The panel's advertising block. Hidden: the pattern in words (a model's answer is worded as an estimate), the quote, and what was not read. */
function adBlock(ad: AdNotice | undefined, lang: Lang): string {
  if (!ad || !AD_KINDS.includes(ad.kind)) return "";
  if (ad.kind !== "hidden") { const line = adLine(ad, lang); return line ? `<div class="adbox"><p>${esc(line)}</p></div>` : ""; }
  const what: StrKey | undefined = ad.provider === "model" ? "ad.hidden.model" : ad.pattern === "personal_recommendation" ? "ad.hidden.personal" : ad.pattern === "paid_links" ? "ad.hidden.paidLinks" : undefined;
  const ev = evidenceText(ad);
  return `<div class="adbox">${what ? `<p>${esc(t(lang, what))}</p>` : ""}${ev ? `<q>${esc(ev)}</q>` : ""}<p class="cap">${esc(t(lang, "ad.hidden.limit"))}</p></div>`;
}
/** How the post is written (never whether it is right). Left out when the advertising chip already says "advertising". */
function kindChip(r: AnalysisResult, lang: Lang): string {
  const k = r.postKind?.key;
  if (!k || !(POST_KINDS as readonly string[]).includes(k)) return "";
  if (k === "advertising" && r.ad && AD_KINDS.includes(r.ad.kind)) return "";
  return `<span class="chip kind" title="${esc(postKindHint(k, lang))}">${esc(postKindLabel(k, lang))}</span>`;
}
/** Article-only estimate, from 0.5: one quiet chip and one line in the panel. No number, no bar, not part of the level, not a technique. */
const oneSided = (r: AnalysisResult): ArticleSignal | undefined =>
  (r.articleSignals ?? []).find((a) => !!a && a.key === "one_sided_framing" && typeof a.score === "number" && a.score >= 0.5);
function articleChip(r: AnalysisResult, lang: Lang): string {
  const a = oneSided(r);
  return a ? `<span class="chip est" title="${esc(articleSignalDescription(a.key, lang))}">${esc(t(lang, "article.estimate", { label: articleSignalLabel(a.key, lang) }))}</span>` : "";
}
function articleLine(r: AnalysisResult, lang: Lang): string {
  const a = oneSided(r);
  if (!a) return "";
  const fx = articleSignalEffect(a.key, lang);
  return `<div class="art"><p class="arth">${esc(t(lang, "article.estimate", { label: articleSignalLabel(a.key, lang) }))}</p><p>${esc(articleSignalDescription(a.key, lang))}</p>${fx ? `<p class="fx"><b>${esc(t(lang, "panel.effect"))}</b> ${esc(fx)}</p>` : ""}</div>`;
}
/**
 * The weak signal of a short post: shown ONLY when nothing is at or above the threshold, the result is final and there was enough to assess.
 * It never counts: no colour fill, no number in the line, the level and the totals stay as they are, the buddy stays silent.
 */
function weakOf(r: AnalysisResult, shown: readonly Signal[]): Signal | undefined {
  const w = r.weakSignal;
  if (shown.length || r.partial || r.coverage === "insufficient" || !w || typeof w.key !== "string") return undefined;
  return isTopic(w.key) || isEstimate(w.key) ? undefined : w;
}

/** The quiet tags of a finished result: advertising · kind · one-sided estimate · text only · topic · video state · countdown · "Dimmed · Show". */
function tags(state: Extract<OverlayState, { status: "done" }>, c: { minScore: number; dim: boolean; lang: Lang; cb: boolean }): string {
  const r = state.result;
  const textOnly = r.coverage === "text_only" ? `<span class="topic" title="${esc(t(c.lang, "tag.textOnlyTitle"))}">${esc(t(c.lang, "tag.textOnly"))}</span>` : "";
  const reveal = c.dim ? `<button data-reveal class="btn ghost small">${esc(t(c.lang, "tag.dimmed"))}</button>` : "";
  return `${adChip(r.ad, c)}${kindChip(r, c.lang)}${articleChip(r, c.lang)}${textOnly}${topicTag(r, c.minScore, c.lang)}${videoLine(c.lang, state.progress)}${reveal}`;
}

/**
 * The quiet tags of the tab: one-sided estimate · text only · topic · video state · countdowns. Hidden when the tab is narrow; the open panel
 * repeats them. `video: false`: the line shows the video note in front (see `tabView`), not a second time here.
 */
function quietTags(state: Extract<OverlayState, { status: "done" }>, c: { minScore: number; lang: Lang }, video = true): string {
  const r = state.result;
  const textOnly = r.coverage === "text_only" ? `<span class="topic" title="${esc(t(c.lang, "tag.textOnlyTitle"))}">${esc(t(c.lang, "tag.textOnly"))}</span>` : "";
  return `${articleChip(r, c.lang)}${textOnly}${topicTag(r, c.minScore, c.lang)}${video ? videoLine(c.lang, state.progress) : ""}`;
}

/**
 * "Fact-check" in a post's tab: a button for its strongest checkable claim, or (once asked) the card under the pill. A folded check
 * keeps its result: the button reads "Fact-check: result ›" and brings the card back without a new request. Nothing when
 * fact-checks are off or the post has no claim. `asked` = a check of this claim exists (running, done, or the Local-mode
 * explanation): its folded button and its card belong to the reader's own action and show in every layout. The not-yet-asked
 * button is the tab's caller's choice (`tabView`: only the strip line in Cloud mode; Details always keep their Check button).
 */
function postCheck(r: AnalysisResult, c: ViewCtx): { button: string; card: string; asked: boolean } {
  const top = c.features.factCheck ? topClaim(r) : undefined;
  if (!top) return { button: "", card: "", asked: false };
  const key = claimKey(c.itemId, top.id);
  const st = c.fc(key);
  if (!st) return { button: checkButtonHtml(key, c.lang, "fc.checkPost", true), card: "", asked: false };
  if (c.folded?.(key)) return { button: `<button class="btn small fcbtn keep" data-fc-unfold="${esc(key)}">${esc(t(c.lang, "fc.showResult"))}</button>`, card: "", asked: true };
  return { button: "", card: `<div class="under">${factCheckCardHtml(key, top.text, st, c.lang, { showClaim: true })}</div>`, asked: true };
}

/** The accessible name of a tab: all tabs sit at the end of the document's tab order, so it says which post it belongs to. */
function tabAria(c: ViewCtx): string {
  const m = c.meta;
  const handle = typeof m?.handle === "string" ? m.handle.trim().replace(/^@/, "") : "";
  const who = handle ? `@${handle}` : typeof m?.displayName === "string" ? m.displayName.trim() : "";
  if (!who) return t(c.lang, "tab.aria");
  const text = typeof m?.text === "string" ? m.text.replace(/\s+/g, " ").trim().slice(0, 40) : "";
  return t(c.lang, "tab.aria.by", { who, text }).replace(/[:\s]+$/, "");
}

/** The one-line summary of a finished result: LIVE · level (fixed card) · up to three technique labels with a category dot · +N · "Details ›" (tab). */
function summary(state: Extract<OverlayState, { status: "done" }>, c: ViewCtx): string {
  const { result } = state;
  const all = loud(result, c.minScore);
  // the mass-content pattern is not named among the labels: not a second time while the slop chip shows, and not at all when the
  // reader switched the label off (mode "off" = nothing) or hid it for this post
  const hide = !!c.slop || !!c.notice || !!c.slopOff;
  const shown = hide ? all.filter((s) => !isPattern(s.key)) : all;
  // beside a slop chip the line never says "No strong signals"
  const clean = !(c.slop ? all : shown).length && !result.partial;
  const weak = weakOf(result, all);
  const live = result.partial ? `<span class="live"><i></i>LIVE</span>` : "";
  const lvl = c.hud && result.overall && result.overall.level !== "none" ? `<span class="lvl">${esc(levelWord(result.overall.level, c.lang))}</span>` : "";
  // a weak signal replaces the check mark and "No strong signals": the technique's name, no colour, no number
  const labels = weak ? esc(t(c.lang, "weak.line", { label: techniqueLabel(weak.key, c.lang) }))
    : clean ? esc(t(c.lang, "focus.clean")) : shown.slice(0, 3).map((s) => label(s, c)).join(`<span class="sep">·</span>`);
  const more = shown.length > 3 ? `<span class="more">+${shown.length - 3}</span>` : "";
  const toggle = c.hud ? "" : `<span class="details">${esc(t(c.lang, c.open ? "strip.hide" : "strip.details"))} <span class="chev">${c.open ? "‹" : "›"}</span></span>`;
  // An aria-label REPLACES the content as the accessible name: it says which post (the tabs sit at the end of the tab order) AND the result.
  const plain = weak ? t(c.lang, "weak.line", { label: techniqueLabel(weak.key, c.lang) })
    : clean ? t(c.lang, "focus.clean")
    : shown.slice(0, 3).map((s) => `${techniqueLabel(s.key, c.lang)} ${signalValue(s.key, s.score, c.lang)}`).join(", ") + (shown.length > 3 ? ` +${shown.length - 3}` : "");
  const name = c.hud ? "" : ` aria-label="${esc([tabAria(c), result.partial ? "LIVE" : "", plain].filter(Boolean).join(". "))}"`;
  return `<div class="strip${clean ? " muted" : ""}" data-toggle role="button" tabindex="0" aria-expanded="${c.open}"${name}>${live}${clean && !weak ? CHECK : ""}${lvl}<span class="labs">${labels}${more}</span>${toggle}</div>`;
}

/** The fixed cards (hud, focus, the buddy's "why" view): the open card IS the panel; the folded hud card shows the summary line. */
function renderView(e: Entry, state: OverlayState, c: ViewCtx): string {
  const vp = state.status !== "error" ? state.progress : undefined;
  if (state.status === "pending") {
    // an open card keeps its height while the AI works, so it doesn't jump on every scroll
    const skeleton = c.hud && c.open ? SKELETON : "";
    if (vp && vp.phase !== "unavailable") return `<div class="strip pending"><span class="dot"></span><span class="muted">${esc(phaseText(vp, c.lang))}</span>${nextSpan(c.lang, vp)}${etaSpan(c.lang, vp)}</div>${skeleton}`;
    const secs = e.pendingSince ? Math.floor((Date.now() - e.pendingSince) / 1000) : 0;
    return `<div class="strip pending"><span class="dot"></span><span class="muted" data-elapsed>${esc(pendingText(secs, c.lang))}</span>${videoTag(c.lang, vp)}<span class="skel w1"></span><span class="skel w2"></span></div>${skeleton}`;
  }
  if (state.status === "error") return `<div class="strip"><span class="muted">${esc(t(c.lang, "strip.error"))}</span></div>`;

  const { result } = state;
  const shown = visible(result, c.minScore);
  // coverage: never a clean check when the analysis could not really see the item → no bars either, five 2% bars would read as "clean"
  if (result.coverage === "insufficient" && !shown.length) return `<div class="strip muted">${esc(t(c.lang, "buddy.insufficient"))}</div>`;
  // the open card IS the panel: no summary line repeating its first row
  if (c.open) return panel(e, result, shown, c);
  return summary(state, c);
}

/** What a chip's box says under the pill. The link chip: the pattern in words, that it can be wrong, and "Hide again" for a post the reader uncovered. */
function linkBox(lk: LinkState, c: ViewCtx): string {
  const sentence = linkSentence(lk.v, c.lang);
  const hide = lk.mode === "opened" ? `<div class="cacts"><button class="btn small ghost" data-hide>${esc(t(c.lang, "block.hideAgain"))}</button></div>` : "";
  return `<div class="chipbox" role="note" data-kind="${lk.v.kind}"><p class="ch">${esc(t(c.lang, `block.${lk.v.kind}.hint` as const))}</p>${sentence ? `<p>${esc(sentence)}</p>` : ""}<p class="cn">${esc(t(c.lang, "block.note"))}</p>${hide}</div>`;
}
/** The slop chip's box: the label, the patterns in one sentence, up to three quotes, the note for who found it, and the way to hide the label. */
function slopBox(n: SlopNotice, lk: LinkState | undefined, c: ViewCtx): string {
  const sentence = slopSentence(n, c.lang);
  const quotes = (Array.isArray(n.quotes) ? n.quotes : []).filter((q): q is string => typeof q === "string" && !!q.trim()).slice(0, 3)
    .map((q) => `<q>${esc(q.trim().slice(0, 160))}</q>`).join("");
  const note = t(c.lang, n.provider === "model" ? "slop.note.model" : n.ai === true ? "slop.note.ai" : "slop.note");
  const hide = lk?.v.kind === "slop" && lk.mode === "opened" ? `<button class="btn small ghost" data-hide>${esc(t(c.lang, "block.hideAgain"))}</button>` : "";
  return `<div class="chipbox" role="note" data-kind="slop"><p class="ch">${esc(slopLabel(n, c.lang))}</p>${sentence ? `<p>${esc(sentence)}</p>` : ""}${quotes ? `<div class="cq">${quotes}</div>` : ""}<p class="cn">${esc(note)}</p><div class="cacts">${hide}<button class="btn small ghost" data-slop-dismiss>${esc(t(c.lang, "slop.dismiss"))}</button></div></div>`;
}

/**
 * The tab of a post (a box in the page layer, on the post's bottom edge), for every layout. ONE line, 20 px, nothing wraps:
 *   1. the chips that must stay readable (class "keep", never shortened): link chip · hidden advertising · fact-check (see `postCheck`:
 *      not yet asked only in the strip line in Cloud mode; once asked in every layout) · slop chip · "Dimmed · Show"
 *   2. the summary (`.strip`, layout "strip" only): it shrinks first
 *   3. labelled / open advertising and the kind chip   4. the quiet tags in one `.low` wrapper (hidden when the tab is narrow)
 * Under the pill, at most one of: the panel ("Details"), a chip's box, the fact-check card.
 * hud / buddy / focus: only the chips; "" = nothing to show (no tab). `open` = something is open under the pill.
 */
function tabView(e: Entry, state: OverlayState, c: ViewCtx, strip: boolean): { html: string; open: boolean; toggle: boolean } {
  const chips: string[] = [];
  let box = "", card = "";
  const lk = c.link;
  // a slop link verdict with a slop notice: the slop chip is the one chip (its box names the link push)
  if (lk && !(lk.v.kind === "slop" && c.notice)) {
    const g: AnyGroup = lk.v.kind === "slop" ? "synthetic" : "credibility";
    chips.push(`<button class="chip link keep" data-chip="link" data-group="${g}" aria-expanded="${c.chip === "link"}"><span class="mk" aria-hidden="true">${c.cb ? GLYPH[g] : ""}</span>${esc(t(c.lang, `block.${lk.v.kind}.hint` as const))}</button>`);
    if (c.chip === "link") box = linkBox(lk, c);
  }
  if (state.status === "done") {
    const r = state.result;
    if (r.ad?.kind === "hidden") chips.push(adChip(r.ad, c, true));
    const pc = postCheck(r, c);
    // "Fact-check" before anything was asked: only in the strip line and only in Cloud mode. In the other layouts it would make a
    // permanent pill on every post with a claim, and in Local mode it is a dead end; there the check is in Details (which explain
    // Local mode) and in the fixed cards. A check the reader asked keeps its folded button in every layout.
    if (pc.button && (pc.asked || (strip && c.cloud))) chips.push(pc.button);
    card = pc.card;
    if (c.slop) {
      chips.push(`<button class="chip slop keep" data-chip="slop" data-group="synthetic" aria-expanded="${c.chip === "slop"}"><span class="mk" aria-hidden="true">${c.cb ? GLYPH.synthetic : ""}</span>${esc(slopLabel(c.slop, c.lang))}</button>`);
      if (c.chip === "slop") box = slopBox(c.slop, lk, c);
    }
    if (c.dim) chips.push(`<button data-reveal class="btn ghost small keep">${esc(t(c.lang, "tag.dimmed"))}</button>`);
  }
  if (!strip) {
    const under = box || card;
    return { html: (chips.length ? `<div class="bar">${chips.join("")}</div>` : "") + under, open: !!under, toggle: false };
  }
  const vp = state.status !== "error" ? state.progress : undefined;
  let line: string, after = "", done = false;
  // The video note of a finished result. While the video is listened to, is muted or cannot be heard, it stands IN FRONT of the summary:
  // at the end of the line (in `.low`) a narrow tab hid it and a long line cut it off, so a reader saw nothing about the video.
  // A video that is done keeps its quiet place at the end.
  let lead = "";
  if (state.status === "pending") {
    if (vp && vp.phase !== "unavailable") line = `<div class="strip pending"><span class="dot"></span><span class="muted">${esc(phaseText(vp, c.lang))}</span>${nextSpan(c.lang, vp)}${etaSpan(c.lang, vp)}</div>`;
    else {
      const secs = e.pendingSince ? Math.floor((Date.now() - e.pendingSince) / 1000) : 0;
      line = `<div class="strip pending"><span class="dot"></span><span class="muted" data-elapsed>${esc(pendingText(secs, c.lang))}</span>${videoTag(c.lang, vp)}<span class="skel w1"></span><span class="skel w2"></span></div>`;
    }
  } else if (state.status === "error") line = `<div class="strip"><span class="muted">${esc(t(c.lang, "strip.error"))}</span></div>`;
  // coverage: never a clean check when the analysis could not really see the item
  else if (state.result.coverage === "insufficient" && !visible(state.result, c.minScore).length) {
    line = `<div class="strip muted">${esc(t(c.lang, "buddy.insufficient"))}</div>`;
    // a video post with a few words: "not enough text" is true of the text, and the video's state must still be said (it was dropped here)
    if (vp) lead = `<span class="vq">${videoLine(c.lang, vp)}</span>`;
  } else {
    done = true;
    line = summary(state, c);
    const front = !!vp && vp.phase !== "done";
    if (front) lead = `<span class="vq">${videoLine(c.lang, vp)}</span>`;
    const quiet = quietTags(state, c, !front);
    // labelled / open advertising says what KIND of post this is: it stays visible next to the kind chip (never in the hidden wrapper)
    const ad = state.result.ad && state.result.ad.kind !== "hidden" ? adChip(state.result.ad, c) : "";
    after = `${ad}${kindChip(state.result, c.lang)}${quiet ? `<span class="low">${quiet}</span>` : ""}`;
  }
  const pill = done || chips.length || lead ? `<div class="bar">${chips.join("")}${lead}${line}${after}</div>` : line;
  // with the panel open, its claim list shows the fact-check card (no second copy)
  const under = done && c.open && state.status === "done" ? panel(e, state.result, visible(state.result, c.minScore), c) : box || card;
  return { html: pill + under, open: !!under, toggle: done };
}

// ── the resting chip of a tab (layout "strip") ───────────────────────────────────────────────────────────
/**
 * The ONE short word of the resting chip: the most important notice of the post, in the order the tab lists its chips (link pattern ·
 * hidden advertising · mass-produced pattern · a picture or video with a badge · labelled or open advertising · a personal opinion).
 * `full` = the notice in the words of its own chip (for the accessible name); `quiet` = it says what kind of post this is, no finding.
 * `word` "" = said in the accessible name only: the other kinds of post (claim, question, humour, news, advertising as a kind) come
 * from rules that are not measured (ai/kind.ts), so they are no constant label at rest; the unfolded line and Details show them.
 * `opinion` = the word is the post kind "Opinion" (the one word "Learn more" may replace, see `restChip`).
 */
function restWord(state: OverlayState, c: ViewCtx): { word: string; full: string; group?: AnyGroup; quiet?: boolean; opinion?: boolean } | undefined {
  const lk = c.link;
  if (lk && !(lk.v.kind === "slop" && c.notice)) {
    return { word: t(c.lang, lk.v.kind === "slop" ? "tab.w.pattern" : "tab.w.link"), full: t(c.lang, `block.${lk.v.kind}.hint` as const), group: lk.v.kind === "slop" ? "synthetic" : "credibility" };
  }
  if (state.status !== "done") return undefined;
  const r = state.result;
  const ad = r.ad && AD_KINDS.includes(r.ad.kind) ? r.ad : undefined;
  if (ad?.kind === "hidden") return { word: t(c.lang, "tab.w.adHidden"), full: adName(ad, c.lang), group: groupOf("commercial_persuasion") };
  if (c.slop) return { word: t(c.lang, "tab.w.pattern"), full: slopLabel(c.slop, c.lang), group: "synthetic" };
  if (c.media) return { word: t(c.lang, mediaKind(c.media) === "estimate" ? "tab.w.aiGuess" : "tab.w.ai"), full: mediaLabel(c.media, c.lang), group: "synthetic" };
  if (ad) return { word: t(c.lang, "tab.w.ad"), full: adName(ad, c.lang), quiet: true };
  const k = r.postKind?.key;
  if (!k || !(POST_KINDS as readonly string[]).includes(k)) return undefined;
  // a personal opinion keeps its word at rest ("Opinion" / "Meinung": the owner asked for a visible label); every kind stays in the name
  const label = postKindLabel(k, c.lang);
  return { word: k === "opinion" ? label : "", full: label, quiet: true, ...(k === "opinion" ? { opinion: true } : {}) };
}

interface RestChip { html: string; label: string; group: string; expanded?: boolean }
/** false = the resting chip shows the number only, as before 2026-12-10 */
const REST_NAMES_TECHNIQUE: boolean = true;
/**
 * Whether the tab's chip names the strongest technique (`restChip`'s `names`). `on` is REST_NAMES_TECHNIQUE, handed over so the
 * off path is testable without flipping the constant. Never in calm mode. Never on a compact card while Contra listens to its video:
 * next to the ear and the countdown the 140 px cap leaves the name about five letters, which says THAT but not WHICH.
 */
export function restNames(on: boolean, calm: boolean, compact: boolean, state: OverlayState): boolean {
  if (!on || calm) return false;
  const phase = state.status !== "error" ? state.progress?.phase : undefined;
  return !(compact && (phase === "listening" || phase === "transcribing"));
}
/** false = a heard video keeps today's chip ("video heard", or the technique's name), as before 2026-12-10 */
export const VIDEO_LEARN_MORE: boolean = true;
/**
 * Whether the tab's chip MAY say "Learn more" (`restChip`'s `more`, 2026-12-10): a final result (not partial) of a video whose
 * listening is over (phase "done", not "silent"; heard to the end or only in part: the section says which, see `heardWhole`; a
 * muted, unavailable or still listened video keeps today's chip) whose techniques the analyzer placed in the post's text or in the
 * video (a usable `videoPost`, its relation derived from the lists not "none"). `on` is VIDEO_LEARN_MORE, handed over so the off
 * path is testable. Never in calm mode. `restChip` adds its own conditions (a technique on the chip, no advertising or finding word).
 * The click is the chip's click as before: it opens Details, where the section "Video and text" (`videoPostSection`) says where
 * the techniques are.
 */
export function learnMore(on: boolean, calm: boolean, state: OverlayState): boolean {
  if (!on || calm || state.status !== "done" || state.result.partial === true) return false;
  const p = state.progress;
  if (!p || p.phase !== "done" || p.reason === "silent") return false;
  const vp = validVideoPost(state.result.videoPost);
  return !!vp && vp.relation !== "none";
}
/**
 * What stands after the dot of a result with techniques (`shown`, strongest first). Without `names` today's number
 * (`<b class="qn">4</b>`). With `names` the strongest technique's name is the chip's ONE word and the others a "+N"
 * ("Scapegoating +3"; one technique: the name alone), so a first look says WHICH technique without a click. The name is the only
 * part that shrinks: a long one ends in an ellipsis inside the chip's cap (TAB.restMax, compact TAB.restMaxCompact), the dot and
 * the "+N" stay whole (ui/styles.ts `.qw` / `.qn`).
 */
export function restCount(shown: readonly { key: SignalKey }[], lang: Lang, names: boolean): string {
  if (!names || !shown.length) return `<b class="qn">${shown.length}</b>`;
  const more = shown.length - 1;
  return `<span class="qw">${esc(techniqueLabel(shown[0]!.key, lang))}</span>${more > 0 ? `<b class="qn">+${more}</b>` : ""}`;
}
/**
 * The resting form of a result line: a dot, at most a number, at most ONE word, and the video state. Shortest form that is still honest:
 *   analysing                  a pulsing dot
 *   nothing found              a plain muted dot, no check mark (a check reads as "verified", which a rule engine cannot promise;
 *                              the unfolded line keeps the check and "No strong signals")
 *   signals                    a dot in the colour of the strongest technique's group (colour-blind themes: its glyph) and how many
 *                              (`names`, the tab's own chip since 2026-12-10, no notice word: the strongest technique's name as the
 *                              ONE word and "+N" for the others, see `restCount`)
 *   a notice                   its one word (see `restWord`); a finding colours the dot when no technique does
 *   video                      see `videoBit`
 *   a heard video taken apart  (`more`, see `learnMore`, 2026-12-10) "Learn more" is the ONE word after the number, in place of the
 *                              technique's name or the quiet word "Opinion" only; every advertising word and every finding keeps its
 *                              word, and a chip without a technique at the reader's threshold (clean, weak) stays as it is. No ear and
 *                              no "video heard" beside it
 * The accessible name says which post, the result in words, the notice in full and the video note: the chip is the keyboard's first stop.
 */
function restChip(state: OverlayState, c: ViewCtx, names = false, more = false): RestChip {
  const vp = state.status !== "error" ? state.progress : undefined;
  const notice = restWord(state, c);
  const noticeWord = notice?.word ? `<span class="qw">${esc(notice.word)}</span>` : "";
  const mark = (g: AnyGroup) => (c.cb ? `<span class="glyph">${GLYPH[g]}</span>` : `<span class="qd on"></span>`);
  const name = (say: string, live = false, learn = false) => [tabAria(c), live ? "LIVE" : "", say, notice?.full ?? "", videoNote(c.lang, vp), learn ? t(c.lang, "video.s.more.aria") : ""].filter(Boolean).join(". ");
  if (state.status === "pending") {
    return { html: `<span class="qd busy"></span>${noticeWord}${videoBit(c.lang, vp, !!noticeWord)}`, label: name(t(c.lang, "tab.rest.pending")), group: notice?.group ?? "" };
  }
  // a remembered link verdict keeps its word (the full line keeps its chip): the most important notice of the post does not vanish at rest
  if (state.status === "error") return { html: `<span class="qd none"></span>${noticeWord}`, label: name(t(c.lang, "strip.error")), group: notice?.group ?? "" };
  const r = state.result;
  const all = loud(r, c.minScore);
  // the same count as the summary line: the mass-produced pattern is not counted next to its own word, or when the reader switched it off
  const shown = c.slop || c.notice || c.slopOff ? all.filter((s) => !isPattern(s.key)) : all;
  const weak = weakOf(r, all);
  // "Learn more" (`learnMore`) needs a technique on the chip, and takes the place of the technique's name or of "Opinion" only: every
  // advertising word (labelled, open, hidden) and every finding (link pattern, mass-produced pattern, a picture or video badge) keeps
  // its word. No ear, no "video heard" beside it: the accessible name keeps the video note.
  const learn = more && shown.length > 0 && (!notice?.word || notice.opinion === true);
  const word = learn ? `<span class="qw">${esc(t(c.lang, "video.s.more"))}</span>` : noticeWord;
  const video = learn ? "" : videoBit(c.lang, vp, !!word);
  let dot: string, say: string, group = "";
  // the strongest technique's name is the one word only when no notice word stands there: a notice stays the chip's one word
  const named = names && !word && shown.length > 0;
  if (r.coverage === "insufficient" && !visible(r, c.minScore).length) { dot = `<span class="qd none"></span>`; say = t(c.lang, "buddy.insufficient"); }
  else if (shown.length) {
    group = groupOf(shown[0]!.key);
    dot = `${mark(group as AnyGroup)}${restCount(shown, c.lang, named)}`;
    // a live result is not "analysed" yet: it says what was found so far
    say = `${t(c.lang, r.partial ? "tab.rest.live" : "tab.rest.found", { n: shown.length })} (${shown.slice(0, 3).map((s) => techniqueLabel(s.key, c.lang)).join(", ")})`;
  } else if (notice && !notice.quiet && notice.group) { group = notice.group; dot = mark(notice.group); say = ""; }
  else if (r.partial) { dot = `<span class="qd busy"></span>`; say = t(c.lang, "tab.rest.pending"); }
  else if (weak) { dot = `<span class="qd none"></span>`; say = t(c.lang, "weak.line", { label: techniqueLabel(weak.key, c.lang) }); }
  else { dot = `<span class="qd"></span>`; say = t(c.lang, "tab.rest.clean"); }
  // next to the technique's name the video keeps to its icon (and the countdown), as next to a notice word: ONE word on the chip
  return { html: `${dot}${word}${named ? videoBit(c.lang, vp, true) : video}`, label: name(say, !!r.partial, learn), group, expanded: c.open };
}
/** Draws the chip into its button (only when something changed), or takes it away (`undefined`: the full line always shows). */
function drawRest(e: Entry, chip: RestChip | undefined) {
  const b = e.rest;
  if (!chip) {
    if (!b.hasAttribute("hidden")) { b.setAttribute("hidden", ""); b.innerHTML = ""; e.restSig = ""; }
    return;
  }
  const sig = `${chip.group}|${chip.expanded}|${chip.label}|${chip.html}`;
  if (sig === e.restSig && !b.hasAttribute("hidden")) return;
  e.restSig = sig;
  b.removeAttribute("hidden");
  b.innerHTML = chip.html;
  b.setAttribute("aria-label", chip.label);
  if (chip.group) b.setAttribute("data-group", chip.group); else b.removeAttribute("data-group");
  if (chip.expanded === undefined) b.removeAttribute("aria-expanded"); else b.setAttribute("aria-expanded", String(chip.expanded));
}

function label(s: Signal, c: { cb: boolean; lang: Lang }): string {
  const g = groupOf(s.key);
  const mark = c.cb ? `<span class="glyph">${GLYPH[g]}</span>` : `<span class="k"></span>`;
  return `<span class="lab" data-group="${g}">${mark}${esc(techniqueLabel(s.key, c.lang))} <b>${esc(signalValue(s.key, s.score, c.lang))}</b></span>`;
}

/**
 * The panel: overall level as the title, then a ranking of the strongest techniques as bars.
 * The ranking is always there, also for a clean post (small grey bars): what was measured is shown, what is
 * below the threshold is shown quietly and still counts nowhere (`shown` = the techniques at or above it).
 * The picture estimate (`synthetic_media`) is the exception: no number, no bar, and no row when the model found nothing.
 */
function panel(e: Entry, r: AnalysisResult, shown: Signal[], c: ViewCtx): string {
  const isLive = !!e.liveStart;
  const tl = r.timeline ?? [];
  const all = listedSignals(rankSignals(r.signals));
  const weak = weakOf(r, shown);
  const rc: ViewCtx = weak ? { ...c, weakKey: weak.key, weakEv: weak.evidence } : c;
  const rows = (e.showAll || c.focus ? all : all.slice(0, TOP_N)).map((s, i) => row(s, i + 1, rc, e.why.has(s.key))).join("");
  const allBtn = all.length > TOP_N && !c.focus ? `<button class="all" data-all aria-expanded="${e.showAll}">${esc(e.showAll ? t(c.lang, "panel.showTop", { n: TOP_N }) : t(c.lang, "panel.showAll", { n: all.length }))} <span class="chev">${e.showAll ? "‹" : "›"}</span></button>` : "";
  const ov = r.overall && r.overall.level !== "none" ? r.overall : undefined;
  const L = (key: Parameters<typeof t>[1], vars?: Record<string, string | number>) => esc(t(c.lang, key, vars));
  const title = ov ? `<h3 class="level">${esc(levelWord(ov.level, c.lang))}</h3><span class="score">${esc(overallValue(r, c.lang))}</span>`
    : `<h3 class="level calm">${r.partial ? L("focus.listening") : weak ? L("weak.title") : `${CHECK}${L("focus.clean")}`}</h3>`;
  // advertising and kind once more in the panel (the buddy's "why" view has no line above it), then what was found for advertising
  const kind = kindChip(r, c.lang);
  const chipRow = `${adChip(r.ad, c)}${kind}`;
  const about = `${chipRow ? `<div class="chips">${chipRow}${kind ? `<span class="knote">${esc(POST_KIND_NOTE[c.lang] ?? POST_KIND_NOTE.en)}</span>` : ""}</div>` : ""}${adBlock(r.ad, c.lang)}`;
  // the tab's panel repeats the quiet tags of its pill (a narrow pill hides them); the fixed cards show them next to the author
  const quiet = c.bar && e.state.status === "done" ? quietTags(e.state, c) : "";
  const legend = c.legend?.() ?? "";
  // the level rests on the picture estimate alone → no number and no bar that would show that guess as a measurement
  const guess = !!ov && estimateOnly(r.signals);
  const explain = explanationOf(r, c.lang);
  const status = isLive
    ? `<div class="status">${r.partial ? `<span class="live"><i></i>LIVE</span>` : `<span class="t">${L("panel.done")}</span>`}<span class="t">${mmss(tl.length ? tl[tl.length - 1]!.t : (Date.now() - e.liveStart!) / 1000)}</span></div>`
    : "";
  // the AI's own timeline (t = seconds since video start) beats our derived log
  const events = tl.length ? tl : e.log;
  // a final video result taken apart (text / said / shown). The timeline keeps its own rule: the section lists one moment per
  // technique and part (at most five), the timeline every moment
  const st = e.state;
  const progress = st.status !== "error" ? st.progress : undefined;
  const vpost = videoPostSection(r, c, progress);
  // what the video says (`videoSummary`, 2026-12-10): the section holds every timeline moment, so it takes the timeline block's
  // place; without a usable summary the timeline block keeps its rule
  const vsum = videoSummaryOf(VIDEO_SUMMARY_UI, r);
  const vsec = vsum ? videoSummarySection(vsum, events, r, c, progress) : "";
  const log = !vsum && (isLive || (c.focus && tl.length)) && events.length ? `<div class="sec">${L("focus.timeline")}</div><div class="log">${events.map((l) => logLine(l, c)).join("")}</div>` : "";
  return `
    <div class="panel${isLive ? " tracker" : ""}">
      <i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i>
      ${status}
      <div class="sum">
        <div class="lv">${title}</div>
        ${guess ? "" : `<div class="meter ov"><span class="fill" data-key="overall" data-w="${ov ? Math.round(ov.score * 100) : 0}"></span></div>`}
        <p class="cap">${L("focus.cap", { n: shown.length, all: all.length, pct: pctL(c.minScore, c.lang) })}</p>${weak ? `<p class="cap wk">${L("weak.note")}</p>` : ""}${topicTags(r, c)}${situationLine(r, c.lang)}${quiet ? `<div class="tags">${quiet}</div>` : ""}
      </div>
      ${vpost}${vsec}${about}${explain ? `<p class="explain">${esc(explain)}</p>` : ""}${articleLine(r, c.lang)}
      <div class="sec">${L(c.focus ? "focus.techniques" : "panel.top")}</div>
      <div class="rows" style="--th:${Math.round(c.minScore * 100)}%">${rows || `<p class="muted">${L("focus.noTechniques")}</p>`}</div>
      ${legend ? `<div class="legend">${legend}</div>` : ""}${allBtn}
      ${log}${claimsSection(r, c)}${c.focus ? mediaSection(r, c) : ""}
      ${explain ? "" : `<div class="foot"><span class="note">${L("common.tagline")}</span></div>`}
    </div>`;
}

/** The quote under a technique. For the picture estimate it is the model's own free text → only a visible feature, never a number or "likely". */
const evidenceOf = (s: { key: Signal["key"]; evidence?: string }) => (isEstimate(s.key) ? visibleSign(s.evidence) : s.evidence);

/**
 * One technique: rank · label · score, its bar (none for the picture estimate), the quote, and what the technique does to the reader
 * (always visible for a technique at or above the threshold). Tapping it opens what the technique means and the research behind it.
 */
function row(s: Signal, rank: number, c: ViewCtx, open: boolean): string {
  const g = groupOf(s.key);
  const weak = s.score < c.minScore;
  // the weak signal of a short post: still a quiet row, but its quote shows
  const ws = weak && c.weakKey === s.key;
  const mark = c.cb ? `<span class="glyph">${GLYPH[g]}</span>` : `<span class="sw"></span>`;
  const said = evidenceOf(s) ?? (ws ? c.weakEv : undefined);
  const quote = said ? `<div class="ev"><q>${esc(said)}</q></div>` : "";
  const showQuote = !weak || ws;
  // the quote is spoken, inside a picture, cut or not shown here: say why nothing is marked in the post
  const miss = said && showQuote ? c.missing?.(s.key) : undefined;
  const lost = miss && Object.hasOwn(MISSING_KEY, miss) ? `<p class="nit">${esc(t(c.lang, MISSING_KEY[miss]))}</p>` : "";
  const fx = weak ? undefined : signalEffect(s.key, c.lang);
  const effect = fx ? `<p class="fx"><b>${esc(t(c.lang, "panel.effect"))}</b> ${esc(fx)}</p>` : "";
  const research = researchLine(s.key, c.lang);
  const why = open ? `<div class="whybox"><p>${esc(techniqueDescription(s.key, c.lang))}</p>${showQuote ? "" : quote}${research ? `<p class="src">${esc(research)}</p>` : ""}</div>` : "";
  // focus: the research line stays visible for every technique above the threshold (not only after a tap)
  const line = c.focus && !weak && !open && research ? `<p class="rline">${esc(research)}</p>` : "";
  return `
    <div class="row${weak ? " weak" : ""}${ws ? " ws" : ""}" data-group="${g}">
      <button class="rbtn" data-why="${esc(s.key)}" aria-expanded="${open}">
        <span class="rank">${rank}</span><span class="lbl">${mark}<span class="name">${esc(techniqueLabel(s.key, c.lang))}</span></span><span class="val">${esc(signalValue(s.key, s.score, c.lang))}</span>
      </button>
      ${isEstimate(s.key) ? "" : `<div class="meter"><span class="fill" data-key="${esc(s.key)}" data-w="${Math.round(s.score * 100)}"></span></div>`}
      ${showQuote ? quote : ""}${lost}${effect}
      ${why}${line}
    </div>`;
}

const MISSING_KEY: Record<Missing, StrKey> = { notShown: "panel.notShown", inPicture: "panel.inPicture", spoken: "panel.spoken", notInText: "panel.notInText" };

// ── possible scam link / slop link: the words of the cover and of the chip ─────────────────
/** A link verdict the tab shows as a chip: "hint" = nothing may be covered · "opened" = the reader uncovered the post. */
interface LinkState { v: LinkVerdict; mode: "opened" | "hint" }
const validLink = (l: LinkVerdict | undefined): LinkVerdict | undefined =>
  l && (l.action === "block" || l.action === "hint") && (l.kind === "scam" || l.kind === "slop") ? l : undefined;
/** One text per pattern; a missing reason is a type error. Reasons of the same family share their text (see ui/i18n). */
const REASON_KEY: Record<LinkReason, StrKey> = {
  wallet_connect: "block.r.wallet_connect", seed_phrase: "block.r.seed_phrase", send_to_receive: "block.r.send_to_receive", reward: "block.r.reward",
  invest_pitch: "block.r.invest_pitch", earnings_claim: "block.r.earnings_claim", recovery_contact: "block.r.recovery_contact", dm_ask: "block.r.dm_ask",
  invite_link: "block.r.invite_link", off_platform_contact: "block.r.off_platform_contact", shortened_link: "block.r.shortened_link",
  lookalike_domain: "block.r.lookalike_domain", userinfo_trick: "block.r.userinfo_trick", obfuscated_words: "block.r.obfuscated_words",
  defanged_link: "block.r.defanged_link", link_elsewhere: "block.r.link_elsewhere", affiliate_link: "block.r.affiliate_link",
  comment_to_get: "block.r.comment_to_get", bait_with_link: "block.r.bait_with_link",
};
/**
 * The pattern in words: the first two DIFFERENT texts among the verdict's reasons, joined with ", ", capital first letter, full stop.
 * A text that needs the domain is skipped when there is none. "" when nothing can be said (no reason, an unknown reason).
 * Describes the post's wording and link, never the account.
 */
export function linkSentence(v: Pick<LinkVerdict, "reasons" | "domain">, lang: Lang): string {
  const domain = typeof v.domain === "string" ? v.domain.trim().slice(0, 80) : "";
  const texts: string[] = [];
  for (const r of Array.isArray(v.reasons) ? v.reasons : []) {
    if (!Object.hasOwn(REASON_KEY, r)) continue;
    const raw = t(lang, REASON_KEY[r]);
    const needsDomain = raw.includes("{domain}");
    if (needsDomain && !domain) continue;
    const text = needsDomain ? t(lang, REASON_KEY[r], { domain }) : raw;
    if (!texts.includes(text)) texts.push(text);
    if (texts.length === 2) break;
  }
  if (!texts.length) return "";
  const s = texts.join(", ");
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
}
/** The cover: title, the pattern sentence (when there is one), the note that a pattern match can be wrong, and the button "Show". */
function blockHtml(v: LinkVerdict, mode: "collapsed" | "opened" | "hint", lang: Lang, cb: boolean): string {
  const title = t(lang, `block.${v.kind}.${mode === "collapsed" ? "title" : "hint"}` as const);
  const sentence = linkSentence(v, lang);
  const g: AnyGroup = v.kind === "slop" ? "synthetic" : "credibility";
  const btn = mode === "collapsed" ? `<button class="btn small" data-show>${esc(t(lang, "block.show"))}</button>`
    : mode === "opened" ? `<button class="btn small ghost" data-hide>${esc(t(lang, "block.hideAgain"))}</button>` : "";
  return `<span class="mk" data-group="${g}" aria-hidden="true">${cb ? GLYPH[g] : ""}</span><span class="bt">${esc(title)}</span>${btn}${sentence ? `<p class="bp">${esc(sentence)}</p>` : ""}<p class="bn">${esc(t(lang, "block.note"))}</p>`;
}

function logLine(l: { t: number; key: Signal["key"]; evidence?: string }, c: { cb: boolean; lang: Lang }): string {
  return `<div><span class="t">${mmss(l.t)}</span>${logWhat(l, c)}</div>`;
}
/** A timeline line without its time: the technique's mark (glyph in colour-blind themes) and label, and its quote. */
function logWhat(l: { key: Signal["key"]; evidence?: string }, c: { cb: boolean; lang: Lang }): string {
  const g = groupOf(l.key);
  const mark = c.cb ? `<span class="glyph">${GLYPH[g]}</span> ` : `<span class="k"></span>`;
  const said = evidenceOf(l);
  return `<span data-group="${g}">${mark}${esc(techniqueLabel(l.key, c.lang))}${said ? ` · <q>${esc(said)}</q>` : ""}</span>`;
}

const CHECK = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3 3 7-7"/></svg>`;
const CHEVRON = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 10l4.5-4.5 4.5 4.5"/></svg>`;
const SKELETON = `<div class="panel skeleton" aria-hidden="true"><span class="skel title"></span><span class="skel bar"></span>${`<span class="skel line"></span>`.repeat(TOP_N)}</div>`;
const COLLAPSE = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h4v4M13 3L8.5 7.5M7 13H3V9M3 13l4.5-4.5"/></svg>`;

// ── v0.3 sections: topics, claims, media ─────────────────────────────────────────────────
/** Fact-check state key of a claim: unique per post even if an analyzer reuses claim ids. */
const claimKey = (itemId: string, claimId: string) => `${itemId}|${claimId}`;
/** The text around a claim for the fact-checker: the post as the reader sees it, capped like the contract asks (~1,000 chars). */
const postContext = (anchor: HTMLElement) => (anchor.innerText || anchor.textContent || "").replace(/\s+/g, " ").trim().slice(0, 1000) || undefined;

/** What the post is about: the two strongest topics as quiet tags. Nothing when the analyzer sent none. */
function topicTags(r: AnalysisResult, c: ViewCtx): string {
  const top = [...(r.topics ?? [])].filter((x) => x && x.key !== "other").sort((a, b) => b.score - a.score).slice(0, 2);
  if (!top.length) return "";
  return `<div class="tags"><span class="ab">${esc(t(c.lang, "topics.about"))}</span>${top.map((x) => `<span class="topic">${esc(topicLabel(x.key, c.lang))}</span>`).join("")}</div>`;
}

/** Checkable claims with a "Check" button (fact-check on) or the result card. Hidden when fact-checks are off, except in focus. */
function claimsSection(r: AnalysisResult, c: ViewCtx): string {
  const claims = (r.claims ?? []).filter((x) => x && typeof x.text === "string" && x.text.trim()).slice(0, 3);
  if (!claims.length || (!c.features.factCheck && !c.focus)) return "";
  const items = claims.map((cl) => {
    const key = claimKey(c.itemId, cl.id);
    const st = c.fc(key);
    const act = !c.features.factCheck ? "" : st ? factCheckCardHtml(key, cl.text, st, c.lang, { showClaim: false }) : checkButtonHtml(key, c.lang);
    return `<div class="claim"><q>${esc(cl.text)}</q>${act}</div>`;
  }).join("");
  return `<div class="sec">${esc(t(c.lang, "focus.claims"))}</div><div class="claims">${items}</div>`;
}

/**
 * Focus only: every media verdict, the quiet ones too ("No signs found", "Not checked"). Never a number; who said so
 * is named for everything except "Not checked" (nobody looked, so there is no source).
 */
function mediaSection(r: AnalysisResult, c: ViewCtx): string {
  const ms = (r.media ?? []).filter(validVerdict).sort((a, b) => a.mediaIndex - b.mediaIndex);
  if (!ms.length || !c.features.mediaCheck) return "";
  const lines = ms.map((m) => {
    const state = mediaState(m);
    const what = t(c.lang, m.type === "image" ? "media.image" : "media.video", { n: m.mediaIndex + 1 });
    const source = mediaSource(m, c.lang), reason = mediaReason(m, c.lang);
    const mark = !c.cb ? "" : state === "said" ? "◆" : state === "fact" || state === "estimate" ? "■" : "";
    return `<div class="mline" data-kind="${state}"><span class="mk" aria-hidden="true">${mark}</span><span class="mt">${esc(what)} · ${esc(mediaLabel(m, c.lang))}</span>${source ? `<span class="t">${esc(source)}</span>` : ""}${reason ? `<div class="ev">${esc(reason)}</div>` : ""}</div>`;
  }).join("");
  // one note per kind of statement in the list: what a platform label covers, and that a model's estimate can be wrong
  const notes = [...new Set(ms.map((m) => mediaNote(mediaState(m), c.lang)).filter((n): n is string => !!n))];
  return `<div class="sec">${esc(t(c.lang, "focus.media"))}</div><div class="media">${lines}${notes.map((n) => `<p class="cap">${esc(n)}</p>`).join("")}</div>`;
}

// ── 2026-12-10: a post with a video, taken apart (`result.videoPost`): the section "Video and text" in Details ─────────────
const VP_RELATIONS: readonly string[] = ["none", "text", "video", "shared", "different"];
const VP_PARTS = ["text", "spoken", "shown"] as const;
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const validPart = (p: unknown): p is VideoPostPart => {
  if (!p || typeof p !== "object") return false;
  const { key, score, evidence, t: at } = p as Record<string, unknown>;
  return typeof key === "string" && (SIGNAL_KEYS as readonly string[]).includes(key) && finite(score)
    && (evidence === undefined || typeof evidence === "string") && (at === undefined || (finite(at) && at >= 0));
};
type VideoParts = Pick<VideoPostSummary, "text" | "spoken" | "shown">;
/** The techniques the post's own words and the video share, strongest of the text first. */
const sharedKeys = (vp: VideoParts): SignalKey[] => {
  const inVideo = new Set([...vp.spoken, ...vp.shown].map((p) => p.key));
  return [...new Set(vp.text.map((p) => p.key))].filter((k) => inVideo.has(k));
};
/** The contract's rule, from the lists alone: T = keys of `text`, V = keys of `spoken` and `shown`. */
function relationOf(vp: VideoParts): VideoPostSummary["relation"] {
  const inVideo = vp.spoken.length + vp.shown.length > 0;
  if (!vp.text.length) return inVideo ? "video" : "none";
  if (!inVideo) return "text";
  return sharedKeys(vp).length ? "shared" : "different";
}
/**
 * `result.videoPost` from the wire is only used when it has the contract's shape: three arrays of parts with known technique
 * keys and finite numbers (`t`, when there, not below 0) and a known relation. Anything else = missing: no section, no "Learn more".
 * The relation itself is not trusted: it is derived again from the validated lists (`relationOf`), and that value is used
 * everywhere (the sentence, the section, `learnMore`). Never throws.
 */
export function validVideoPost(x: unknown): VideoPostSummary | undefined {
  if (!x || typeof x !== "object") return undefined;
  const v = x as Record<string, unknown>;
  const wire = v.relation;
  if (typeof wire !== "string" || !VP_RELATIONS.includes(wire)) return undefined;
  for (const k of VP_PARTS) {
    const list = v[k];
    if (!Array.isArray(list) || !list.every(validPart)) return undefined;
  }
  const vp = x as VideoPostSummary;
  const relation = relationOf(vp);
  return vp.relation === relation ? vp : { ...vp, relation };
}
const REL_KEY: Record<VideoPostSummary["relation"], StrKey> = { none: "vp.rel.none", text: "vp.rel.text", video: "vp.rel.video", shared: "vp.rel.shared", different: "vp.rel.different" };
/** Not heard to the end: the relations that would say something about the unheard part ("not in the video", "nothing in the video"). */
const REL_PART: Partial<Record<VideoPostSummary["relation"], StrKey>> = { none: "vp.rel.none.part", text: "vp.rel.text.part" };
/**
 * The ONE sentence on where the techniques are (`vp` as `validVideoPost` returns it). "shared" names the shared techniques (at most 2;
 * two = the plural form). `whole` = Contra heard the whole video (`heardWhole`); else "text" and "none" say "the part of the video
 * Contra heard" ("video", "shared" and "different" claim nothing about the unheard part and keep one text).
 */
export function relationSentence(vp: VideoPostSummary, lang: Lang, whole: boolean): string {
  const relation = relationOf(vp);
  if (relation !== "shared") return t(lang, (!whole && REL_PART[relation]) || REL_KEY[relation]);
  const names = sharedKeys(vp).slice(0, 2).map((k) => techniqueLabel(k, lang));
  return t(lang, names.length === 2 ? "vp.rel.shared2" : "vp.rel.shared", { names: names.join(", ") });
}
/** How many lines a group lists before "+N more". */
const VP_LINES = 3;
const VP_GROUP: Record<(typeof VP_PARTS)[number], StrKey> = { text: "vp.g.text", spoken: "vp.g.spoken", shown: "vp.g.shown" };
/**
 * What Details say about AI for this video. Nothing while the picture feature is off. A platform label or a statement someone
 * made (the strongest verdict of a video of the post) is said in the words the media lines use; anything else (no verdict, an
 * estimate, "no signs", "not checked") = Contra did not check the video for AI: it never does by itself.
 */
function videoAiLine(r: AnalysisResult, c: ViewCtx): string {
  if (!c.features.mediaCheck) return "";
  const all: MediaVerdict[] = Array.isArray(r.media) ? r.media : [];
  const v = all.filter(validVerdict).filter((m) => m.type === "video").sort(strongestFirst)[0];
  const state = v ? mediaState(v) : undefined;
  if (v && (state === "fact" || state === "said")) {
    const source = mediaSource(v, c.lang);
    return `<p class="cap" data-ai="${state}">${esc(mediaLabel(v, c.lang))}${source ? ` · ${esc(source)}` : ""}</p>`;
  }
  return `<p class="cap" data-ai="unchecked">${esc(t(c.lang, "vp.ai.unchecked"))}</p>`;
}
/** Not wording techniques: the contract never places them in a list (a topic, a form signal, a picture estimate). */
const VP_DROPPED: readonly SignalKey[] = ["political_content", "possible_ai_slop", "synthetic_media"];
/**
 * How many techniques the reader sees (the chip's list at the reader's threshold, without the keys the contract drops) that
 * stand in none of the three lists: the analyzer could not tell which part they come from.
 */
function unplacedCount(r: AnalysisResult, vp: VideoParts, minScore: number): number {
  const placed = new Set([...vp.text, ...vp.spoken, ...vp.shown].map((p) => p.key));
  return loud(r, minScore).filter((s) => !VP_DROPPED.includes(s.key) && !placed.has(s.key)).length;
}
/**
 * Details of a finished post with a video: where its techniques are, in the post's own words, said in the video, shown in the
 * video, as the analyzer split them. The relation sentence (its part form when Contra did not hear the whole video, `heardWhole`),
 * up to three groups (only the non-empty ones, three lines each, then "+N more" as plain text), one muted line for the techniques
 * the reader sees that are in no group, the line that only the wording was compared, and the line about AI. Lines look like the
 * timeline's; the quotes are verbatim (escaped, never translated). "" for a partial result or a missing / malformed `videoPost`.
 * Wording: where the techniques are, never why someone wrote the text, never whether the text describes the video correctly.
 */
function videoPostSection(r: AnalysisResult, c: ViewCtx, progress?: VideoProgress): string {
  if (r.partial === true) return "";
  const vp = validVideoPost(r.videoPost);
  if (!vp) return "";
  const groups = VP_PARTS.map((k) => {
    const list = vp[k];
    if (!list.length) return "";
    const video = k !== "text";
    const lines = list.slice(0, VP_LINES).map((p) => `<div>${video ? `<span class="t">${typeof p.t === "number" ? mmss(p.t) : ""}</span>` : ""}${logWhat(p, c)}</div>`).join("");
    const more = list.length > VP_LINES ? `<p class="cap">${esc(t(c.lang, "vp.more", { n: list.length - VP_LINES }))}</p>` : "";
    return `<div class="vpg" data-part="${k}"><p class="vph">${esc(t(c.lang, VP_GROUP[k]))}</p><div class="log vpl">${lines}</div>${more}</div>`;
  }).join("");
  const n = unplacedCount(r, vp, c.minScore);
  const unplaced = n ? `<p class="cap" data-unplaced>${esc(t(c.lang, "vp.unplaced", { n }))}</p>` : "";
  return `<div class="vp" data-video-post data-relation="${vp.relation}"><div class="sec">${esc(t(c.lang, "vp.title"))}</div><p class="vpr">${esc(relationSentence(vp, c.lang, heardWhole(progress)))}</p>${groups}${unplaced}<p class="cap">${esc(t(c.lang, "vp.limit"))}</p>${videoAiLine(r, c)}</div>`;
}

// ── 2026-12-10: what a listened video says (`result.videoSummary`): the section "In the video" in Details ─────────────────
/** false = no section "In the video": Details keep today's timeline block, as before 2026-12-10 */
export const VIDEO_SUMMARY_UI: boolean = true;
/**
 * The summary Details show (`validVideoSummary`: cleaned, or undefined = missing). `on` is VIDEO_SUMMARY_UI, handed over so the
 * off path is testable. Details only: the resting chip, the unfolded line, the pill at the top and the buddy never read it.
 */
export function videoSummaryOf(on: boolean, r: AnalysisResult): VideoSummary | undefined {
  return on ? validVideoSummary(r.videoSummary) : undefined;
}
/** One entry: a summary line is its time and sentence as plain body text; a technique moment keeps the timeline's look, its reason muted under it. */
function vsEntry(x: VsEntry, c: ViewCtx): string {
  if (x.kind === "line") return `<div data-vs="line"><span class="t">${mmss(x.t)}</span><span class="vst">${esc(x.text)}</span></div>`;
  return `<div data-vs="moment"><span class="t">${mmss(x.t)}</span><span class="vsb">${logWhat(x.ev, c)}${x.why ? `<span class="vsw">${esc(x.why)}</span>` : ""}</span></div>`;
}
/** "Covers the video up to": a summary that ends more than this many seconds before the heard time stopped early. */
const VS_SHORT_SEC = 3;
/**
 * Details of a video with a model-written summary (`vs` as `validVideoSummary` returns it): the heading, the `about` sentence,
 * then ONE chronological list of the summary's lines and the technique moments (`mergeVideoSummary`; `events` = the events the
 * old timeline block used: `r.timeline` when it has any, else the live tracker's log). While the result is partial only the
 * newest 3 lines and the newest 3 moments show (`liveEntries`), under one muted "+N earlier" line counting everything hidden (no
 * button; the panel's LIVE status says it is live); a final result shows every entry in a box with its own scrolling (CSS only).
 * Then how far the summary reaches, when the heard time is known: with the summary's `upTo` the smaller of the two, shown when
 * Contra did not hear the whole video (`heardWhole`) or the summary ends more than VS_SHORT_SEC before the heard time; without
 * `upTo` the heard time, only when the video was not heard whole. Always the line that an AI wrote it from what was heard.
 * Every model text is plain text, escaped. Shown live, in focus and in the Details of a finished video alike.
 */
function videoSummarySection(vs: VideoSummary, events: unknown, r: AnalysisResult, c: ViewCtx, progress?: VideoProgress): string {
  const L = (key: StrKey, vars?: Record<string, string | number>) => esc(t(c.lang, key, vars));
  const all = mergeVideoSummary(vs, events);
  const live = r.partial === true;
  const shown = live ? liveEntries(all) : all;
  const earlier = all.length - shown.length;
  const about = vs.about ? `<p class="vsa">${esc(vs.about)}</p>` : "";
  const before = earlier > 0 ? `<p class="cap" data-earlier>${L("vs.earlier", { n: earlier })}</p>` : "";
  const list = shown.length ? `<div class="log vsl${live ? "" : " vsall"}">${shown.map((x) => vsEntry(x, c)).join("")}</div>` : "";
  // the covered time, as the video note gets it ("Video heard up to 00:40"), and how far the summary's lines reach
  const covered = progress && finite(progress.coveredSec) && progress.coveredSec > 0 ? progress.coveredSec : undefined;
  const whole = heardWhole(progress);
  const at =
    covered === undefined ? ""
    : vs.upTo !== undefined ? (!whole || covered - vs.upTo > VS_SHORT_SEC ? mmss(Math.min(vs.upTo, covered)) : "")
    : !whole ? mmss(covered) : "";
  const upto = at ? `<p class="cap" data-upto>${L("vs.upto", { at })}</p>` : "";
  return `<div class="vs" data-video-summary data-live="${live}"><div class="sec">${L("vs.title")}</div>${about}${before}${list}${upto}<p class="cap" data-limit>${L("vs.limit")}</p></div>`;
}
