/**
 * PATH 3 — UI. Public entry point. Only this file is imported by the glue code.
 * Contract: render(itemId, anchor, OverlayState) — see contracts/modules.ts.
 * Everything lives inside a Shadow DOM, so X/TikTok CSS can't leak in and ours can't leak out.
 *
 * Design rules (see the Fedo Shield design system):
 *   colour = category of the technique, fill weight = strength, red = LIVE only, always a label next to a colour.
 */
import { DEFAULT_FEATURES, DEFAULT_SETTINGS, RESEARCH, type FactCheckRequest, type FactCheckResult, type FeatureFlags, type AnalysisResult, type OverlayRenderer, type OverlayState, type Signal, type VideoProgress } from "@contracts";
import { loadPrefs, onStorageChange, bumpStats, DEFAULT_PREFS, type Layout, type UiPrefs } from "./prefs";
import { appendLog, authorFrom, entryFrom, postUrl } from "./log";
import { GLYPH, groupOf, hostIsDark, isTopic, rankSignals, resolveTheme, type ThemeId } from "./theme";
import { MEDIA_CSS, OVERLAY_CSS } from "./styles";
import { CLOSE, EYE, esc, mmss } from "./html";
import { explanationOf, levelWord, pctL, resolveLang, t, techniqueDescription, techniqueLabel, topicLabel, topicSignalTag, type Lang } from "./i18n";
import { announceDelay, buddyMessage, type BuddyMessage } from "./buddy-logic";
import { announceText, checkButtonHtml, factCheckCardHtml, runCheck, type FcState } from "./factcheck-card";
import { clearPills, mediaKind, mediaLabel, newPillSet, providerLabel, renderMediaPills, validVerdict, type PillSet } from "./media-banner";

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
}

interface Entry {
  host: HTMLElement;
  root: ShadowRoot;
  anchor: HTMLElement;
  state: OverlayState;
  /** "Under post" layout: is the panel open? (the top-right card has one shared switch instead) */
  expanded: boolean;
  /** techniques whose "what is this / research" box is open, and whether all techniques are listed instead of the top five */
  why: Set<string>;
  showAll: boolean;
  /** last meter widths, so a re-render animates from the previous value */
  widths: Map<string, number>;
  /** live tracker: when the first partial result arrived, and the moments logged so far */
  liveStart?: number;
  log: { t: number; key: Signal["key"]; evidence?: string }[];
  peak: Map<string, number>;
  counted: boolean;
  /** when the pending state started (for "still analyzing · 4s") */
  pendingSince?: number;
  /** calm mode: the reader chose to see this dimmed post */
  revealed: boolean;
  /** AI-slop hint above the post (never covering it), and whether the reader dismissed it */
  cover?: HTMLElement;
  slopDismissed: boolean;
  /** AI-media pills on the post's pictures/videos */
  pills: PillSet;
}

export function createOverlay(opts: OverlayOptions = {}): OverlayRenderer {
  let minScore = opts.minScore ?? DEFAULT_SETTINGS.minScore;
  let calmMode = opts.calmMode ?? DEFAULT_SETTINGS.calmMode ?? false;
  let prefs: UiPrefs = DEFAULT_PREFS;
  let forcedTheme = opts.theme;
  const countStats = opts.stats ?? true;
  const entries = new Map<string, Entry>();
  const layout = (): Layout => opts.layout ?? prefs.layout;
  const features: FeatureFlags = { ...DEFAULT_FEATURES, ...opts.features };
  const cloud = opts.cloud ?? false;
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
  /** "focus" collapsed into the buddy by the reader (holds until the page reloads, like the HUD's fold). */
  let focusCollapsed = false;
  const buddyOn = () => layout() === "buddy" || (layout() === "focus" && focusCollapsed);
  const focusOn = () => layout() === "focus" && !focusCollapsed;
  /** What the v0.3 sections of a view need: language, switches and the fact-check states. */
  const ctxFor = (itemId: string) => ({ lang, features, cloud, itemId, fc: (key: string) => fcs.get(key)?.state });

  const theme = (): ThemeId => forcedTheme ?? resolveTheme(prefs.theme, prefs.colorBlind, hostIsDark());

  // ── HUD: one fixed panel that follows the post most in view ─────────────────────────
  let hud: { host: HTMLElement; root: ShadowRoot } | undefined;
  let currentId: string | undefined;
  /** The card is open by default. Collapsing it holds for every following post until the page reloads (not stored). */
  let hudCollapsed = false;
  let hudShownId: string | undefined;
  const ratio = new Map<string, number>();
  const io = typeof IntersectionObserver === "function"
    ? new IntersectionObserver((recs) => {
        for (const r of recs) { const id = (r.target as HTMLElement).dataset.fedoId; if (id) ratio.set(id, r.isIntersecting ? r.intersectionRatio : 0); }
        let best: string | undefined, bestR = 0;
        for (const [id, x] of ratio) if (x > bestR) { best = id; bestR = x; }
        if (best !== currentId) { currentId = best; renderFixed(); }
      }, { threshold: [0, 0.25, 0.5, 0.75, 1] })
    : undefined;

  function ensureHud() {
    if (layout() !== "hud") { hud?.host.remove(); hud = undefined; return; }
    if (hud?.host.isConnected) return;
    const host = document.createElement("fedo-hud");
    host.className = "hud";
    for (const ev of ["click", "mousedown", "pointerdown", "touchstart", "wheel"]) host.addEventListener(ev, (x) => x.stopPropagation());
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${OVERLAY_CSS}</style><div class="hud"><div class="prog"><i></i></div>
      <div class="top"><span class="brand">Fedo <span data-count></span></span><button class="dash" data-dash>${esc(t(lang, "hud.dashboard"))}</button><button class="fold" data-fold>${CHEVRON}</button></div>
      <div class="who" data-who></div><div class="view"></div></div>`;
    root.querySelector("[data-fold]")!.addEventListener("click", () => { hudCollapsed = !hudCollapsed; renderHud(); });
    root.querySelector("[data-dash]")!.addEventListener("click", () => {
      const url = opts.dashboardUrl ?? (typeof chrome !== "undefined" && chrome.runtime?.getURL ? chrome.runtime.getURL("dashboard.html") : undefined);
      const w = url ? window.open(url, "_blank", "noopener") : null;
      if (!w) { const b = root.querySelector("[data-dash]")!; b.textContent = t(lang, "hud.useIcon"); setTimeout(() => (b.textContent = t(lang, "hud.dashboard")), 1800); }
    });
    document.body.appendChild(host);
    hud = { host, root };
  }

  function renderHud() {
    ensureHud();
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
    const a = authorFrom(e.anchor);
    setProg(prog, e.state);
    const dim = calmMode && !e.revealed && e.state.status === "done" && e.state.result.overall?.level === "high";
    // the card body is the panel itself, so the tags (topic, text only, countdown, "Dimmed · Show") sit next to the author
    who.innerHTML = `<span class="name">${a.displayName ? `<b>${esc(a.displayName)}</b> ` : ""}@${esc(a.handle)}</span>${e.state.status === "done" ? tags(e.state, minScore, dim, lang) : ""}`;
    // fade only when another post takes over; a tap inside the card must not flicker or lose the scroll position
    const scrolled = hudShownId === id ? view.querySelector(".body")?.scrollTop ?? 0 : 0;
    view.innerHTML = `<div class="body${hudShownId === id ? "" : " swap"}">${renderView(e, e.state, { minScore, cb: theme().endsWith("-cb"), dim, open: !hudCollapsed, hud: true, ...ctxFor(id) })}</div>`;
    view.querySelector(".body")!.scrollTop = scrolled;
    hudShownId = id;
    for (const part of [who, view]) wire(part, e, id, () => { hudCollapsed = !hudCollapsed; renderHud(); }, renderHud);
    animateMeters({ ...e, root: hud.root } as Entry);
  }

  /** Click + keyboard wiring of one rendered view. `toggle` opens/closes it, `again` re-renders it (and keeps the focus where it was). */
  function wire(root: Element, e: Entry, id: string, toggle: () => void, again: () => void) {
    const on = (sel: string, fn: (el: HTMLElement, ev: Event) => void) => root.querySelectorAll<HTMLElement>(sel).forEach((el) => {
      el.addEventListener("click", (ev) => { ev.stopPropagation(); fn(el, ev); });
      if (el.tagName !== "BUTTON") el.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); ev.stopPropagation(); fn(el, ev); } });
    });
    on("[data-toggle]", toggle);
    on("[data-reveal]", () => { e.revealed = true; api.render(id, e.anchor, e.state); });
    on("[data-why]", (el) => { const key = el.dataset.why!; if (!e.why.delete(key)) e.why.add(key); again(); root.querySelector<HTMLElement>(`[data-why="${CSS.escape(key)}"]`)?.focus(); });
    on("[data-all]", () => { e.showAll = !e.showAll; again(); root.querySelector<HTMLElement>("[data-all]")?.focus(); });
    // fact-check of a claim in this post: start → the card replaces the button, keyboard focus follows it
    const claimOf = (key: string) => (e.state.status === "done" ? e.state.result.claims?.find((c) => claimKey(id, c.id) === key) : undefined);
    const start = (key: string) => {
      const c = claimOf(key);
      if (!c) return;
      startFc(key, { claim: c.text, context: postContext(e.anchor), url: postUrl(id, e.anchor), lang }, id);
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
      again();
      root.querySelector<HTMLElement>(`[data-fc-check="${CSS.escape(key)}"]`)?.focus();
    });
  }

  /** Bumped by clear(): async work started before (pref load, fact-checks) must not touch a retired overlay. */
  let gen = 0;
  // Live updates: popup Appearance / colour-blind switch, and the background's settings (minScore, enabled).
  /** Resolves once the saved prefs (language, layout, theme) are in: a check started before that would use the wrong language. */
  // Nothing to wait for with a forced theme (playground) or without extension storage (tests, plain pages).
  let prefsLoaded = !!forcedTheme || typeof chrome === "undefined" || !chrome.storage?.local;
  const prefsReady: Promise<void> = forcedTheme
    ? Promise.resolve()
    : (() => { const g0 = gen; return loadPrefs().then((p) => { prefsLoaded = true; if (g0 !== gen) return; prefs = p; syncLang(); rerenderAll(); }, () => { prefsLoaded = true; }); })();
  let unsubscribe: (() => void) | undefined;
  const subscribe = () => { unsubscribe ??= onStorageChange(onStorage); };
  function onStorage(c: Parameters<Parameters<typeof onStorageChange>[0]>[0]) {
    // the popup counters change after every analyzed post: nothing on the page shows them, so no re-render
    if (!c.prefs && !c.settings) return;
    if (c.prefs) { prefs = c.prefs; syncLang(); }
    if (c.settings) {
      if (typeof c.settings.minScore === "number") minScore = c.settings.minScore;
      if (typeof c.settings.calmMode === "boolean") calmMode = c.settings.calmMode;
      if (c.settings.enabled === false) { api.clear(); return; }
    }
    rerenderAll();
  }
  subscribe();

  // once a second: update "still analyzing · Ns" on pending posts (text only, no re-render). Stopped by clear().
  let ticker: ReturnType<typeof setInterval> | undefined;
  const startTicker = () => { ticker ??= setInterval(tick, 1000); };
  function tick() {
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
    if (e && e.anchor === anchor) {
      // strip: under the post · hud / buddy / focus: nothing under the post
      if (layout() === "strip" && !e.host.isConnected) anchor.appendChild(e.host);
      if (layout() !== "strip" && e.host.isConnected) e.host.remove();
      return e;
    }
    e?.host.remove();
    const host = document.createElement("fedo-overlay");
    for (const ev of ["click", "mousedown", "pointerdown", "touchstart"]) host.addEventListener(ev, (x) => x.stopPropagation());
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${OVERLAY_CSS}</style><div class="prog"><i></i></div><div class="view"></div>`;
    anchor.dataset.fedoId = itemId;
    host.dataset.fedoId = itemId;
    io?.observe(anchor);
    e = { host, root, anchor, state: { status: "pending" }, expanded: false, why: new Set(), showAll: false, widths: new Map(), log: [], peak: new Map(), counted: false, slopDismissed: false, revealed: false, pills: newPillSet() };
    entries.set(itemId, e);
    if (layout() === "strip") anchor.appendChild(host);
    return e;
  }

  /** The fixed views that follow the post in view. Each one removes itself when its layout is not active. */
  function renderFixed() {
    renderHud();
    renderBuddy();
    renderFocus();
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

  function ensureBuddy() {
    if (!buddyOn()) { buddy?.host.remove(); buddy = undefined; bubbleId = undefined; return; }
    if (buddy?.host.isConnected) return;
    buddy = fixedHost("fedo-buddy", "buddy", `<div class="bwrap"><div class="bslot"></div><div class="orbwrap"><span class="count" aria-hidden="true"></span><button class="orb" data-orb>${EYE}</button></div></div>`);
    buddy.root.querySelector("[data-orb]")!.addEventListener("click", () => {
      if (layout() === "focus") { focusCollapsed = false; renderFixed(); focus?.root.querySelector<HTMLElement>("[data-collapse]")?.focus(); return; }
      const id = currentId;
      if (!id) { forced = forced === "idle" ? undefined : "idle"; renderBuddy(); return; }
      if (bubbleId === id) { dismissBubble(); return; }
      dismissed.delete(id);
      forced = id;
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
    const msg: BuddyMessage | undefined = e?.state.status === "done" ? buddyMessage(e.state.result, { minScore, features }, lang) : undefined;
    const speak = !!id && !!msg && !dismissed.has(id);
    // one hint at a time: while the marked-text card is open (same corner), the bubble waits
    const shownId = float ? undefined : speak ? id : forced && forced === (id ?? "idle") ? forced : undefined;
    orb.dataset.ring = !e ? "idle" : e.state.status === "pending" ? "busy" : msg ? "speak" : "quiet";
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
    const text = msg?.text ?? (!e ? t(lang, "buddy.idle") : e.state.status === "pending" ? t(lang, "buddy.pending") : e.state.status === "error" ? t(lang, "buddy.error")
      : e.state.result.coverage === "insufficient" ? t(lang, "buddy.insufficient") : t(lang, "buddy.quiet"));
    const claim = msg?.claim;
    const ckey = claim && id ? claimKey(id, claim.id) : undefined;
    const fcState = ckey ? fcs.get(ckey)?.state : undefined;
    const canWhy = e?.state.status === "done";
    // calm mode dims this post: the bubble always offers the way back (also after "Why?")
    const dim = !!e && calmMode && !e.revealed && e.state.status === "done" && e.state.result.overall?.level === "high";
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
      ${actions ? `<div class="acts">${actions}</div>` : ""}${extra}</section>`;
    if (keep >= 0) slot.querySelectorAll("button")[keep]?.focus();
    const on = (sel: string, fn: (ev: Event) => void) => slot.querySelector(sel)?.addEventListener("click", (ev) => { ev.stopPropagation(); fn(ev); });
    on("[data-bclose]", dismissBubble);
    on("[data-bwhy]", () => { bubbleView = bubbleView === "why" ? "say" : "why"; renderBuddy(); slot.querySelector<HTMLElement>("[data-bwhy]")?.focus(); });
    on("[data-bclaim]", (ev) => {
      if (bubbleView === "claim") { bubbleView = "say"; renderBuddy(); slot.querySelector<HTMLElement>("[data-bclaim]")?.focus(); return; }
      // starts a cloud request: only for a real reader action (see wire())
      if (ckey && claim && e && !fcs.has(ckey) && ev.isTrusted) startFc(ckey, { claim: claim.text, context: postContext(e.anchor), url: postUrl(id!, e.anchor), lang }, id);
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
    bubbleId = shownId;
  }

  // ── focus: the big view, a full-height panel on the right ───────────────────────────────
  let focus: { host: HTMLElement; root: ShadowRoot } | undefined;
  let focusShownId: string | undefined;
  function ensureFocus() {
    if (!focusOn()) { focus?.host.remove(); focus = undefined; focusShownId = undefined; return; }
    if (focus?.host.isConnected) return;
    focus = fixedHost("fedo-focus", "focus", `<aside class="focus" aria-label="Fedo · ${esc(t(lang, "focus.title"))}"><div class="prog"><i></i></div>
      <div class="top"><span class="eye">${EYE}</span><span class="brand">Fedo · ${esc(t(lang, "focus.title"))} <span data-count></span></span><button class="fold" data-collapse aria-label="${esc(t(lang, "focus.collapse"))}" title="${esc(t(lang, "focus.collapse"))}">${COLLAPSE}</button></div>
      <div class="who" data-who></div><div class="view fbody" tabindex="0" role="region" aria-label="${esc(t(lang, "focus.title"))}"></div></aside>`);
    focus.root.querySelector("[data-collapse]")!.addEventListener("click", () => {
      focusCollapsed = true;
      renderFixed();
      buddy?.root.querySelector<HTMLElement>("[data-orb]")?.focus();
    });
  }
  function renderFocus(countOnly = false) {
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
    const a = authorFrom(e.anchor);
    setProg(prog, e.state);
    const dim = calmMode && !e.revealed && e.state.status === "done" && e.state.result.overall?.level === "high";
    who.innerHTML = `<span class="name">${a.displayName ? `<b>${esc(a.displayName)}</b> ` : ""}@${esc(a.handle)}</span>${e.state.status === "done" ? tags(e.state, minScore, dim, lang) : ""}`;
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

  /** Esc closes the newest hint: the marked-text card first, then the buddy's bubble. */
  function onKey(ev: KeyboardEvent) {
    if (ev.key !== "Escape") return;
    if (float) { closeFloat(); return; }
    if (bubbleId && buddy) dismissBubble();
  }
  let keyOn = false;
  const listenKeys = () => { if (!keyOn && typeof window !== "undefined" && typeof window.addEventListener === "function") { window.addEventListener("keydown", onKey); keyOn = true; } };
  listenKeys();

  const api: OverlayRenderer = {
    render(itemId, anchor, state) {
      startTicker();
      subscribe();
      listenKeys();
      const e = mount(itemId, anchor);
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
      // calm mode: dim, never hide
      const dim = calmMode && !e.revealed && state.status === "done" && state.result.overall?.level === "high";
      anchor.style.opacity = dim ? "0.35" : "";
      anchor.style.transition = "opacity .2s";
      const view = e.root.querySelector(".view")!;
      view.innerHTML = renderView(e, state, { minScore, cb: theme().endsWith("-cb"), dim, open: e.expanded, hud: false, ...ctxFor(itemId) });
      const again = () => api.render(itemId, anchor, e.state);
      wire(view, e, itemId, () => { e.expanded = !e.expanded; again(); }, again);
      animateMeters(e);
      // With an IntersectionObserver only the observer picks the post in view (a late result for a post that
      // scrolled away must not take over the panel). Without one (tests, old browsers) the first post is used.
      if (layout() === "hud" && (itemId === currentId || (!currentId && !io))) { if (!currentId) currentId = itemId; renderHud(); } else if (layout() === "hud") renderHud();
      if (layout() === "buddy" || layout() === "focus") {
        if (!currentId && !io) currentId = itemId;
        // another post finished: only the counter changes; the post in view re-renders fully
        if (itemId === currentId) { renderBuddy(); renderFocus(); } else { renderBuddy(true); renderFocus(true); }
      }
      renderCover(e, state, prefs.slopCover, theme(), lang, () => { e.slopDismissed = true; api.render(itemId, anchor, e.state); });
      if (!features.mediaCheck) clearPills(e.pills);
      else if (state.status === "done") renderMediaPills(e.pills, anchor, state.result.media, { theme: theme(), lang, css: MEDIA_CSS });
      if (state.status === "done" && !state.result.partial && !e.counted && countStats) {
        e.counted = true;
        const shown = visible(state.result, minScore);
        bumpStats(shown.length > 0, shown[0] ? groupOf(shown[0].key) : undefined).catch(() => {});
        appendLog(entryFrom(itemId, anchor, state.result, isSlop(state.result))).catch(() => {});
      }
    },
    remove(itemId) {
      const e = entries.get(itemId);
      if (e) { io?.unobserve(e.anchor); ratio.delete(itemId); e.host.remove(); e.cover?.remove(); clearPills(e.pills); if (e.state.status === "done") doneN--; }
      entries.delete(itemId);
      // the post is gone (virtual list recycled it): forget its checks and dismissals; a running check is ignored when it lands
      for (const [key, f] of fcs) if (f.itemId === itemId) fcs.delete(key);
      dismissed.delete(itemId);
      if (forced === itemId) forced = undefined;
      if (currentId === itemId) { currentId = undefined; renderFixed(); }
    },
    clear() {
      gen++;
      entries.forEach((e) => { io?.unobserve(e.anchor); e.host.remove(); e.cover?.remove(); clearPills(e.pills); }); entries.clear(); ratio.clear(); currentId = undefined; hud?.host.remove(); hud = undefined;
      buddy?.host.remove(); buddy = undefined; focus?.host.remove(); focus = undefined; float?.host.remove(); float = undefined; live?.remove(); live = undefined;
      doneN = 0; fcs.clear(); dismissed.clear(); forced = undefined; bubbleId = undefined;
      clearTimeout(announceTimer);
      // stop the 1 s ticker and the storage subscription (render() starts them again if the overlay is reused)
      if (ticker !== undefined) clearInterval(ticker);
      ticker = undefined;
      unsubscribe?.();
      unsubscribe = undefined;
      window.removeEventListener("keydown", onKey);
      keyOn = false;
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
const phaseText = (p: VideoProgress, lang: Lang) =>
  p.phase === "muted" ? t(lang, "video.muted") :
  p.phase === "listening" ? t(lang, "video.listening") :
  p.phase === "transcribing" ? (p.coveredSec ? (p.durationSec ? t(lang, "video.atOf", { at: mmss(p.coveredSec), total: mmss(p.durationSec) }) : t(lang, "video.at", { at: mmss(p.coveredSec) })) : t(lang, "video.first")) :
  p.phase === "done" ? t(lang, "video.done") : "";
const etaText = (etaAt: number, lang: Lang) => { const s = Math.max(0, Math.round((etaAt - Date.now()) / 1000)); return s ? t(lang, "video.eta", { s }) : t(lang, "video.finishing"); };
const etaSpan = (lang: Lang, p?: VideoProgress) => (p && p.phase !== "unavailable" && p.phase !== "done" && p.etaAt ? `<span class="t" data-eta>${esc(etaText(p.etaAt, lang))}</span>` : "");
/** Safari 17 and others without stream capture: say so instead of silently analyzing only the caption. */
const noSpeech = (lang: Lang, p?: VideoProgress) => (p?.phase === "unavailable" && p.reason === "browser" ? `<span class="topic">${esc(t(lang, "video.unavailable"))}</span>` : "");
const pendingText = (secs: number, lang: Lang) => (secs < 3 ? t(lang, "pending.analyzing") : secs < 12 ? t(lang, "pending.still", { s: secs }) : t(lang, "pending.slow", { s: secs }));
const progClass = (state: OverlayState) => (state.status === "pending" ? "loading" : state.status === "error" ? "err" : state.result.partial ? "live" : "done");

// ── AI slop cover ──────────────────────────────────────────────────────────────────────
const SLOP_KEYS = ["possible_ai_slop", "synthetic_media"] as const;
const SLOP_MIN = 0.85;
export const isSlop = (r: AnalysisResult) => r.signals.some((s) => (SLOP_KEYS as readonly string[]).includes(s.key) && s.score >= SLOP_MIN);

/**
 * A slim hint ABOVE the post when it reads as mass-produced AI content. In the page flow (prepended to the post), so it
 * never covers a single pixel of the post: nothing is hidden, the reader decides. One click dismisses it.
 */
function renderCover(e: Entry, state: OverlayState, enabled: boolean, theme: ThemeId, lang: Lang, onDismiss: () => void) {
  const show = enabled && !e.slopDismissed && state.status === "done" && !state.result.partial && isSlop(state.result);
  if (!show) { e.cover?.remove(); e.cover = undefined; return; }
  if (!e.cover || !e.cover.isConnected) {
    const cover = document.createElement("fedo-cover");
    cover.style.display = "block";
    for (const ev of ["click", "mousedown", "pointerdown", "touchstart"]) cover.addEventListener(ev, (x) => x.stopPropagation());
    const root = cover.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${OVERLAY_CSS}</style><div class="cover" role="note"></div>`;
    e.anchor.prepend(cover);
    e.cover = cover;
  }
  e.cover.dataset.theme = theme;
  const r = (state as { result: AnalysisResult }).result;
  const top = r.signals.filter((s) => (SLOP_KEYS as readonly string[]).includes(s.key)).sort((a, b) => b.score - a.score)[0]!;
  const box = e.cover.shadowRoot!.querySelector(".cover")!;
  box.innerHTML = `
    <span class="tag">${esc(t(lang, "slop.tag"))}</span>
    <span class="why">${esc(techniqueLabel(top.key, lang))} <b>${esc(pctL(top.score, lang))}</b></span>
    <button class="x" aria-label="${esc(t(lang, "buddy.close"))}">×</button>`;
  box.querySelector("button")!.addEventListener("click", (ev) => { ev.stopPropagation(); onDismiss(); });
}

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
const visible = (r: AnalysisResult, min: number) => r.signals.filter((s) => s.score >= min && !isTopic(s.key)).sort((a, b) => b.score - a.score);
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
}

/** The quiet tags of a finished result: text only · topic · video countdown · "Dimmed · Show". */
function tags(state: Extract<OverlayState, { status: "done" }>, minScore: number, dim: boolean, lang: Lang): string {
  const textOnly = state.result.coverage === "text_only" ? `<span class="topic" title="${esc(t(lang, "tag.textOnlyTitle"))}">${esc(t(lang, "tag.textOnly"))}</span>` : "";
  const reveal = dim ? `<button data-reveal class="btn ghost small">${esc(t(lang, "tag.dimmed"))}</button>` : "";
  return `${textOnly}${topicTag(state.result, minScore, lang)}${noSpeech(lang, state.progress)}${etaSpan(lang, state.progress)}${reveal}`;
}

function renderView(e: Entry, state: OverlayState, c: ViewCtx): string {
  const vp = state.status !== "error" ? state.progress : undefined;
  if (state.status === "pending") {
    // an open card keeps its height while the AI works, so it doesn't jump on every scroll
    const skeleton = c.hud && c.open ? SKELETON : "";
    if (vp && vp.phase !== "unavailable") return `<div class="strip pending"><span class="dot"></span><span class="muted">${esc(phaseText(vp, c.lang))}</span>${etaSpan(c.lang, vp)}</div>${skeleton}`;
    const secs = e.pendingSince ? Math.floor((Date.now() - e.pendingSince) / 1000) : 0;
    return `<div class="strip pending"><span class="dot"></span><span class="muted" data-elapsed>${esc(pendingText(secs, c.lang))}</span>${noSpeech(c.lang, vp)}<span class="skel w1"></span><span class="skel w2"></span></div>${skeleton}`;
  }
  if (state.status === "error") return `<div class="strip"><span class="muted">${esc(t(c.lang, "strip.error"))}</span></div>`;

  const { result } = state;
  const shown = visible(result, c.minScore);
  // coverage: never a clean check when the analysis could not really see the item → no bars either, five 2% bars would read as "clean"
  if (result.coverage === "insufficient" && !shown.length) return `<div class="strip muted">${esc(t(c.lang, "buddy.insufficient"))}</div>`;
  // the open card IS the panel: no summary line repeating its first row
  if (c.hud && c.open) return panel(e, result, shown, c);

  // The strip: LIVE · up to three labels with a category dot · +N · Details ›   (colour only on the dots)
  const clean = !shown.length && !result.partial;
  const live = result.partial ? `<span class="live"><i></i>LIVE</span>` : "";
  const lvl = c.hud && result.overall && result.overall.level !== "none" ? `<span class="lvl">${esc(levelWord(result.overall.level, c.lang))}</span>` : "";
  const labels = clean ? esc(t(c.lang, "focus.clean")) : shown.slice(0, 3).map((s) => label(s, c)).join(`<span class="sep">·</span>`);
  const more = shown.length > 3 ? `<span class="more">+${shown.length - 3}</span>` : "";
  const toggle = c.hud ? "" : `<span class="details">${esc(t(c.lang, c.open ? "strip.hide" : "strip.details"))} <span class="chev">${c.open ? "‹" : "›"}</span></span>`;
  return `<div class="strip${clean ? " muted" : ""}" data-toggle role="button" tabindex="0" aria-expanded="${c.open}">${live}${clean ? CHECK : ""}${lvl}<span class="labs">${labels}${more}</span>${c.hud ? "" : tags(state, c.minScore, c.dim, c.lang)}${toggle}</div>` + (c.open ? panel(e, result, shown, c) : "");
}

function label(s: Signal, c: { cb: boolean; lang: Lang }): string {
  const g = groupOf(s.key);
  const mark = c.cb ? `<span class="glyph">${GLYPH[g]}</span>` : `<span class="k"></span>`;
  return `<span class="lab" data-group="${g}">${mark}${esc(techniqueLabel(s.key, c.lang))} <b>${esc(pctL(s.score, c.lang))}</b></span>`;
}

/**
 * The panel: overall level as the title, then a ranking of the strongest techniques as bars.
 * The ranking is always there, also for a clean post (small grey bars): what was measured is shown, what is
 * below the threshold is shown quietly and still counts nowhere (`shown` = the techniques at or above it).
 */
function panel(e: Entry, r: AnalysisResult, shown: Signal[], c: ViewCtx): string {
  const isLive = !!e.liveStart;
  const tl = r.timeline ?? [];
  const all = rankSignals(r.signals);
  const rows = (e.showAll || c.focus ? all : all.slice(0, TOP_N)).map((s, i) => row(s, i + 1, c, e.why.has(s.key))).join("");
  const allBtn = all.length > TOP_N && !c.focus ? `<button class="all" data-all aria-expanded="${e.showAll}">${esc(e.showAll ? t(c.lang, "panel.showTop", { n: TOP_N }) : t(c.lang, "panel.showAll", { n: all.length }))} <span class="chev">${e.showAll ? "‹" : "›"}</span></button>` : "";
  const ov = r.overall && r.overall.level !== "none" ? r.overall : undefined;
  const L = (key: Parameters<typeof t>[1], vars?: Record<string, string | number>) => esc(t(c.lang, key, vars));
  const title = ov ? `<h3 class="level">${esc(levelWord(ov.level, c.lang))}</h3><span class="score">${esc(pctL(ov.score, c.lang))}</span>` : `<h3 class="level calm">${r.partial ? L("focus.listening") : `${CHECK}${L("focus.clean")}`}</h3>`;
  const explain = explanationOf(r, c.lang);
  const status = isLive
    ? `<div class="status">${r.partial ? `<span class="live"><i></i>LIVE</span>` : `<span class="t">${L("panel.done")}</span>`}<span class="t">${mmss(tl.length ? tl[tl.length - 1]!.t : (Date.now() - e.liveStart!) / 1000)}</span></div>`
    : "";
  // the AI's own timeline (t = seconds since video start) beats our derived log
  const events = tl.length ? tl : e.log;
  const log = (isLive || (c.focus && tl.length)) && events.length ? `<div class="sec">${L("focus.timeline")}</div><div class="log">${events.map((l) => logLine(l, c)).join("")}</div>` : "";
  return `
    <div class="panel${isLive ? " tracker" : ""}">
      <i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i>
      ${status}
      <div class="sum">
        <div class="lv">${title}</div>
        <div class="meter ov"><span class="fill" data-key="overall" data-w="${ov ? Math.round(ov.score * 100) : 0}"></span></div>
        <p class="cap">${L("focus.cap", { n: shown.length, all: all.length, pct: pctL(c.minScore, c.lang) })}</p>${topicTags(r, c)}
      </div>
      ${explain ? `<p class="explain">${esc(explain)}</p>` : ""}
      <div class="sec">${L(c.focus ? "focus.techniques" : "panel.top")}</div>
      <div class="rows" style="--th:${Math.round(c.minScore * 100)}%">${rows || `<p class="muted">${L("focus.noTechniques")}</p>`}</div>
      ${allBtn}
      ${log}${claimsSection(r, c)}${c.focus ? mediaSection(r, c) : ""}
      <div class="foot">${explain ? "" : `<span class="note">${L("common.tagline")}</span>`}<span class="meta">${esc(r.source)} · ${r.latencyMs} ms</span></div>
    </div>`;
}

/** One technique: rank · label · score, its bar, the quote. Tapping it opens what the technique means and the research behind it. */
function row(s: Signal, rank: number, c: ViewCtx, open: boolean): string {
  const g = groupOf(s.key);
  const weak = s.score < c.minScore;
  const mark = c.cb ? `<span class="glyph">${GLYPH[g]}</span>` : `<span class="sw"></span>`;
  const quote = s.evidence ? `<div class="ev"><q>${esc(s.evidence)}</q></div>` : "";
  const research = RESEARCH[s.key];
  const why = open ? `<div class="whybox"><p>${esc(techniqueDescription(s.key, c.lang))}</p>${weak ? quote : ""}${research ? `<p class="src">${esc(research)}</p>` : ""}</div>` : "";
  // focus: the research line stays visible for every technique above the threshold (not only after a tap)
  const line = c.focus && !weak && !open && research ? `<p class="rline">${esc(research)}</p>` : "";
  return `
    <div class="row${weak ? " weak" : ""}" data-group="${g}">
      <button class="rbtn" data-why="${esc(s.key)}" aria-expanded="${open}">
        <span class="rank">${rank}</span><span class="lbl">${mark}<span class="name">${esc(techniqueLabel(s.key, c.lang))}</span></span><span class="val">${esc(pctL(s.score, c.lang))}</span>
      </button>
      <div class="meter"><span class="fill" data-key="${esc(s.key)}" data-w="${Math.round(s.score * 100)}"></span></div>
      ${weak ? "" : quote}
      ${why}${line}
    </div>`;
}

function logLine(l: { t: number; key: Signal["key"]; evidence?: string }, c: { cb: boolean; lang: Lang }): string {
  const g = groupOf(l.key);
  const mark = c.cb ? `<span class="glyph">${GLYPH[g]}</span> ` : `<span class="k"></span>`;
  return `<div><span class="t">${mmss(l.t)}</span><span data-group="${g}">${mark}${esc(techniqueLabel(l.key, c.lang))}${l.evidence ? ` · <q>${esc(l.evidence)}</q>` : ""}</span></div>`;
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

/** Focus only: every media verdict, the quiet ones too ("No signs found", "Not checkable"), each with who said so. */
function mediaSection(r: AnalysisResult, c: ViewCtx): string {
  const ms = (r.media ?? []).filter(validVerdict).sort((a, b) => a.mediaIndex - b.mediaIndex);
  if (!ms.length || !c.features.mediaCheck) return "";
  const lines = ms.map((m) => {
    const kind = mediaKind(m) ?? "none";
    const what = t(c.lang, m.type === "image" ? "media.image" : "media.video", { n: m.mediaIndex + 1 });
    const score = kind === "none" && m.label === "unknown" ? "" : ` <b>${esc(pctL(m.aiScore, c.lang))}</b>`;
    return `<div class="mline" data-kind="${kind}"><span class="mk" aria-hidden="true">${c.cb && kind !== "none" ? "■" : ""}</span><span class="mt">${esc(what)} · ${esc(mediaLabel(m, c.lang))}${score}</span><span class="t">${esc(providerLabel(m.provider, c.lang))}</span>${m.reason ? `<div class="ev">${esc(m.reason)}</div>` : ""}</div>`;
  }).join("");
  return `<div class="sec">${esc(t(c.lang, "focus.media"))}</div><div class="media">${lines}<p class="cap">${esc(t(c.lang, "media.hint"))}</p></div>`;
}
