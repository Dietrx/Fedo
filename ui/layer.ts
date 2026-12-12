/**
 * The page layer: the ONE place where Contra draws per-post things (the result tab, covers, the calm-mode veil, picture badges).
 * One host `<fedo-layer>`, a child of <html>, 0 × 0, absolutely positioned. Every per-post thing is a "box" in it, positioned in
 * document coordinates from the rectangle of its target. So nothing of ours is ever a child of a post or of one of its ancestors:
 * no page flex row or grid can lay our element out, no post changes its size, and a click on a box never bubbles through a post.
 *
 * A post is only READ here (`getBoundingClientRect`, `isConnected`, `contains`), never written to.
 *
 * Budget: all reads of a sync run first, then all writes; at most one sync per animation frame; a post that is not near the screen
 * costs nothing (its boxes are `display: none`). A scroll of the document moves no box in document coordinates, so it only re-runs
 * the occlusion probes (the "light" sync). `contain: layout` makes the host the containing block of everything inside, also of
 * `position: fixed` descendants: nothing in the layer may use `position: fixed`.
 *
 * A leaf: imports nothing.
 */

/**
 * Tunable after a look in a real browser. height: the full line (the pill) · inside: how much of it lies on the post · inset: distance
 * from the post's left and right edge · rest / restMax: height and largest width of the resting chip (ui/styles.ts draws it) ·
 * restMaxCompact: its largest width on a narrow post (data-compact).
 *
 * inside 5 → 2 after a look at logged-out X: the pill covered the lower edge of the reply / repost counts. It stays 2 for the resting
 * chip: the chip can be 140 px wide and then reaches under the first action (reply) of an X post, so it must not lie deeper on the
 * post than the pill did. rest 14 (the limit is 16): with 2 px on the post, 12 px lie below its edge, and 12 px is the top padding of
 * the next X post (from knowledge of X's markup, NOT measured in a browser for this change), so the chip lies on empty space only.
 * The box stays as wide as the post: the full line needs the room, and everything of the box but the chip lets clicks through.
 *
 * restMax 140 → 182 (2026-12-09, owner: marks 30 % bigger). rest stays 14 and inside 2: below the post's edge there are 12 px before
 * X's next post starts, and more than 2 px on the post covered the action counts; the +30 % is inside the chip (ui/styles.ts REST_CSS).
 * It is only wider along the same 2 px. restMaxCompact: narrow teaser cards (data-compact) keep 140, so the unfolded line keeps its
 * room beside the chip.
 */
export const TAB = { height: 20, inside: 2, inset: 12, insetCompact: 4, rest: 14, restMax: 182, restMaxCompact: 140 } as const;
export type BoxKind = "tab" | "cover" | "veil" | "badge";
export interface BoxSpec {
  kind: BoxKind;
  /** the page element whose rectangle the box follows: the post, or a picture / video in it. Never written to. */
  target: HTMLElement;
  /** the item id: boxes of one owner are shown, hidden and dropped together */
  owner: string;
  /** the post element of that owner (for the occlusion probe and the on-screen observer); default = target */
  post?: HTMLElement;
  /** paint order inside the layer; default veil 0, cover 1, tab 2, badge 2; an open tab passes 3 */
  z?: number;
  /** tab only: the narrow form (inset = TAB.insetCompact) */
  compact?: boolean;
}
export interface Layer {
  /** the <fedo-layer> element: created on first use, ALWAYS THE SAME element for the life of the page; re-appended (never re-created) when the page removed it, so children others appended (the tip) survive */
  readonly host: HTMLElement;
  /** add `node` as a box or update its spec; schedules a sync. Calling it again with the same key and node is cheap. */
  put(key: string, node: HTMLElement, spec: BoxSpec): void;
  has(key: string): boolean;
  drop(key: string): void;
  dropOwner(owner: string): void;
  /** override of the layer's own on-screen observer (tests; pages without IntersectionObserver count every owner as on screen) */
  setOnScreen(owner: string, on: boolean): void;
  /** one FULL sync in the next animation frame (coalesced) */
  sync(): void;
  /** reads and writes now (tests, and right after a reader click) */
  flush(): void;
  /** layout reads of the last sync: getBoundingClientRect + elementsFromPoint calls (tests, one debug line) */
  readonly lastReads: number;
  /** remove every box, the host, all listeners and observers */
  destroy(): void;
}

interface Rect { left: number; top: number; width: number; height: number }
const Z: Record<BoxKind, number> = { veil: 0, cover: 1, tab: 2, badge: 2 };
/** the keys that can move the page (close a dialog, scroll, open a post); typing a post must cost nothing */
const SYNC_KEYS: ReadonlySet<string> = new Set(["Escape", "Enter", " ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End"]);
/** light sync: at most one per LIGHT_EVERY ms while the document scrolls, and one more LIGHT_AFTER ms after the last scroll event */
const LIGHT_EVERY = 120;
const LIGHT_AFTER = 150;
/** a click or key can start a page transition: one more full sync after it */
const AGAIN_AFTER = 300;

/** Pure geometry, document coordinates relative to the layer origin. `t` and `origin` are viewport rects. */
export function boxRect(kind: BoxKind, t: { left: number; top: number; width: number; height: number }, origin: { left: number; top: number }, compact?: boolean):
  { left: number; top: number; width?: number; height?: number; maxWidth?: number } {
  const left = t.left - origin.left, top = t.top - origin.top;
  if (kind === "tab") {
    const inset = compact ? TAB.insetCompact : TAB.inset;
    return { left: left + inset, top: top + t.height - TAB.inside, width: Math.max(0, t.width - 2 * inset) };
  }
  if (kind === "badge") return { left: left + 8, top: top + 8, maxWidth: Math.max(0, t.width - 16) };
  return { left, top, width: t.width, height: t.height };
}

interface Box {
  key: string;
  node: HTMLElement;
  spec: BoxSpec;
  /** the target's rectangle of the last full sync, relative to the layer origin (document coordinates): what the light sync works with */
  doc?: Rect;
  /** the inline values written last, so an unchanged value is never written again */
  css: Map<string, string>;
}
interface Owner { post: HTMLElement; near?: boolean; boxes: number }
interface Plan { show: boolean; left?: number; top?: number; width?: number; height?: number; maxWidth?: number; hidden: boolean; clip: string }
const OFF: Plan = { show: false, hidden: false, clip: "" };

function createLayer(doc: Document): Layer {
  const win: (Window & typeof globalThis) | undefined = typeof window !== "undefined" ? window : undefined;
  const host = doc.createElement("fedo-layer") as HTMLElement;
  for (const [k, v] of [
    ["position", "absolute"], ["left", "0"], ["top", "0"], ["width", "0"], ["height", "0"], ["margin", "0"], ["padding", "0"], ["border", "0"],
    ["overflow", "visible"], ["pointer-events", "none"], ["z-index", "2147482000"], ["display", "block"], ["contain", "layout style"],
  ] as const) host.style.setProperty(k, v, "important");
  const attach = () => { try { if (!host.isConnected) doc.documentElement.appendChild(host); } catch { /* no <html> to hang on */ } };
  attach();

  const boxes = new Map<string, Box>();
  const owners = new Map<string, Owner>();
  const forced = new Map<string, boolean>();
  let alive = true;
  let lastReads = 0;
  let reads = 0;
  let said = false;

  // ── scheduling: every trigger only raises `want` and books ONE frame ─────────────────────
  let want: 0 | 1 | 2 = 0;
  let booked = false;
  let running = false;
  function book(level: 1 | 2) {
    if (!alive) return;
    if (level > want) want = level;
    if (booked) return;
    booked = true;
    const raf: (cb: () => void) => unknown = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (cb) => setTimeout(cb, 16);
    raf(() => { booked = false; run(); });
  }
  function run() {
    if (!alive || running) return;
    const level = want;
    want = 0;
    if (!level) return;
    running = true;
    try { if (level === 2) full(); else light(); } catch { /* a throwing page API never reaches render() */ } finally { running = false; }
  }
  const sync = () => book(2);

  // ── observers: which posts are near the screen, and which changed their size ──────────────
  const io = typeof IntersectionObserver === "function"
    ? new IntersectionObserver((recs) => {
        let changed = false;
        for (const r of recs) for (const o of owners.values()) {
          if (o.post !== r.target || o.near === r.isIntersecting) continue;
          o.near = r.isIntersecting;
          changed = true;
        }
        // an owner that comes near gets its boxes placed BEFORE the post is visible; one that left is hidden without a read
        if (changed) sync();
      }, { rootMargin: "300px 0px", threshold: 0 })
    : undefined;
  // a resize of ANY tracked post (or of the page) shifts what is below it: everything on screen is measured again
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => sync()) : undefined;
  try { if (doc.body) ro?.observe(doc.body); } catch { /* not observable */ }
  /** Before the observer's first answer an owner counts as on screen (one read; a missing or silent observer must never hide every box). */
  const isOn = (owner: string) => forced.get(owner) ?? owners.get(owner)?.near ?? true;
  function watch(o: Owner, on: boolean) {
    try {
      if (on) { io?.observe(o.post); ro?.observe(o.post); } else { io?.unobserve(o.post); ro?.unobserve(o.post); }
    } catch { /* an element the observer refuses */ }
  }

  // ── triggers ─────────────────────────────────────────────────────────────────────────────
  let lightAt = -Infinity;
  let trail: ReturnType<typeof setTimeout> | undefined;
  let again: ReturnType<typeof setTimeout> | undefined;
  function onScroll(ev: Event) {
    // an inner scroller moves its posts in document coordinates: measure again
    if (ev.target !== doc) { sync(); return; }
    const now = Date.now();
    if (now - lightAt >= LIGHT_EVERY) { lightAt = now; book(1); }
    clearTimeout(trail);
    // the scroll came to rest: ONE full sync. A target in a sticky or fixed container moved in document coordinates while the
    // page scrolled; the light syncs above cannot see that (one rect read per near target, which the next tick would spend anyway).
    trail = setTimeout(() => { lightAt = Date.now(); book(2); }, LIGHT_AFTER);
  }
  function twice() {
    sync();
    clearTimeout(again);
    again = setTimeout(sync, AGAIN_AFTER);
  }
  const onKey = (ev: Event) => { if (SYNC_KEYS.has((ev as KeyboardEvent).key)) twice(); };
  const listen = { capture: true, passive: true } as const;
  try {
    win?.addEventListener?.("resize", sync);
    doc.addEventListener("scroll", onScroll, listen);
    doc.addEventListener("click", twice, listen);
    doc.addEventListener("keydown", onKey, listen);
  } catch { /* a document without events */ }

  // ── boxes ────────────────────────────────────────────────────────────────────────────────
  function write(b: Box, name: string, value: string) {
    if (b.css.get(name) === value) return;
    b.css.set(name, value);
    try { if (value) b.node.style.setProperty(name, value, "important"); else b.node.style.removeProperty(name); } catch { /* a node without a style */ }
  }
  const px = (n: number) => `${Math.round(n)}px`;

  function put(key: string, node: HTMLElement, spec: BoxSpec) {
    if (!alive) return;
    attach();
    let b = boxes.get(key);
    if (b && (b.node !== node || b.spec.owner !== spec.owner)) { drop(key); b = undefined; }
    if (!b) {
      b = { key, node, spec, css: new Map() };
      boxes.set(key, b);
      write(b, "position", "absolute");
      write(b, "margin", "0");
      write(b, "display", "none");
      const o = owners.get(spec.owner);
      if (o) o.boxes++;
      else { const fresh: Owner = { post: spec.post ?? spec.target, boxes: 1 }; owners.set(spec.owner, fresh); watch(fresh, true); }
    } else {
      if (b.spec.target !== spec.target) b.doc = undefined;
      b.spec = spec;
    }
    try { if (node.parentNode !== host) host.appendChild(node); } catch { /* the node cannot be moved */ }
    // the owner's post: named by the spec, or the target of a box that sits on the post itself (X re-mounted the post on a new element)
    const post = spec.post ?? (spec.kind === "badge" ? undefined : spec.target);
    const o = owners.get(spec.owner);
    if (o && post && o.post !== post) { watch(o, false); o.post = post; o.near = undefined; watch(o, true); }
    sync();
  }

  function drop(key: string) {
    const b = boxes.get(key);
    if (!b) return;
    boxes.delete(key);
    try { if (b.node.parentNode === host) host.removeChild(b.node); } catch { /* already gone */ }
    const o = owners.get(b.spec.owner);
    if (o && --o.boxes <= 0) { watch(o, false); owners.delete(b.spec.owner); }
  }

  function dropOwner(owner: string) {
    for (const b of [...boxes.values()]) if (b.spec.owner === owner) drop(b.key);
  }

  // ── reads ────────────────────────────────────────────────────────────────────────────────
  function rectOf(el: Element): Rect | undefined {
    reads++;
    try {
      const r = el.getBoundingClientRect();
      return [r.left, r.top, r.width, r.height].every((n) => typeof n === "number" && Number.isFinite(n)) ? { left: r.left, top: r.top, width: r.width, height: r.height } : undefined;
    } catch { return undefined; }
  }
  const viewport = (): { vw: number; vh: number } => {
    try { return { vw: win?.innerWidth || doc.documentElement.clientWidth || 0, vh: win?.innerHeight || doc.documentElement.clientHeight || 0 }; } catch { return { vw: 0, vh: 0 }; }
  };
  const ours = (el: Element) => el === host || host.contains(el) || (typeof el.tagName === "string" && el.tagName.toUpperCase().startsWith("FEDO-"));

  /**
   * Is the topmost PAGE element at this point something else than the post (a sticky header, a dialog, the photo viewer)?
   * No site selectors: "foreign" = neither inside the post nor an ancestor of it. A point outside the viewport counts as hidden, unprobed.
   */
  function foreign(post: HTMLElement, x: number, y: number, vw: number, vh: number): boolean {
    if (x < 0 || y < 0 || (vw && x >= vw) || (vh && y >= vh)) return true;
    reads++;
    try {
      const hit = doc.elementsFromPoint(x, y).find((el) => !ours(el));
      return !hit || !(post.contains(hit) || hit.contains(post));
    } catch { return true; }
  }

  /**
   * A badge whose picture is NOT inside its owner's post (a news article: the post is the headline block, the body pictures lie
   * elsewhere). Such a box does not follow the post's on-screen state, and its probe asks about the picture's own surroundings.
   */
  function apart(b: Box): boolean {
    if (b.spec.kind !== "badge") return false;
    const post = b.spec.post ?? owners.get(b.spec.owner)?.post;
    try { return !!post && post !== b.spec.target && !post.contains(b.spec.target); } catch { return false; }
  }
  /** on screen as far as the layer knows: an `apart` box only obeys an explicit override, never the post's observer */
  const shown = (b: Box) => (apart(b) ? forced.get(b.spec.owner) ?? true : isOn(b.spec.owner));

  /**
   * `r` = the target's viewport rectangle. Badge: one point. Tab: up to three points along the pill (it can be as wide as the post;
   * a page popup over its middle must hide it too). Cover and veil: three, and a clip to the part the page leaves free.
   */
  function probe(b: Box, r: Rect, vw: number, vh: number): { hidden: boolean; clip: string } {
    const free = { hidden: false, clip: "" };
    if (typeof doc.elementsFromPoint !== "function") return free;
    const kind = b.spec.kind;
    const post = b.spec.post ?? (kind === "badge" ? owners.get(b.spec.owner)?.post ?? b.spec.target : b.spec.target);
    if (kind === "tab") {
      const inset = b.spec.compact ? TAB.insetCompact : TAB.inset;
      const first = r.left + inset + 6, last = Math.max(first, r.left + r.width - inset - 6), y = r.top + r.height - 3;
      const xs: number[] = [];
      for (const x of [first, first + 114, first + 228]) { const at = Math.min(x, last); if (!xs.includes(at)) xs.push(at); }
      return { hidden: xs.some((x) => foreign(post, x, y, vw, vh)), clip: "" };
    }
    if (kind === "badge") {
      // the picture's parent stands in for the post when the picture lies outside it: an overlay of the same figure is not
      // foreign, a sticky header over the picture still is
      const own = apart(b) ? b.spec.target.parentElement ?? b.spec.target : post;
      return { hidden: foreign(own, r.left + 12, r.top + 12, vw, vh), clip: "" };
    }
    // the visible part of the post; none (the post is off screen) → nothing to hide from, and a covered post must never show through
    const top = Math.max(r.top, 0), bottom = vh ? Math.min(r.top + r.height, vh) : r.top + r.height;
    const l = Math.max(r.left, 0), rt = vw ? Math.min(r.left + r.width, vw) : r.left + r.width;
    if (bottom - top <= 0 || rt - l <= 0) return free;
    const x = (l + rt) / 2, mid = (top + bottom) / 2;
    if (foreign(post, x, mid, vw, vh)) return { hidden: true, clip: "" };
    if (bottom - top < 12) return free;
    /** between a foreign y and a free y: the free y next to the edge of the page's layer (at most 8 steps, 2 px) */
    const edge = (bad: number, good: number) => {
      for (let i = 0; i < 8 && Math.abs(good - bad) > 2; i++) { const m = (bad + good) / 2; if (foreign(post, x, m, vw, vh)) bad = m; else good = m; }
      return good;
    };
    const ct = foreign(post, x, top + 4, vw, vh) ? Math.max(0, Math.ceil(edge(top + 4, mid) - r.top)) : 0;
    const cb = foreign(post, x, bottom - 4, vw, vh) ? Math.max(0, Math.ceil(r.top + r.height - edge(bottom - 4, mid))) : 0;
    return { hidden: false, clip: ct || cb ? `inset(${ct}px 0 ${cb}px 0)` : "" };
  }

  // ── writes ───────────────────────────────────────────────────────────────────────────────
  function apply(b: Box, p: Plan) {
    if (!p.show) { write(b, "display", "none"); return; }
    write(b, "left", px(p.left ?? 0));
    write(b, "top", px(p.top ?? 0));
    write(b, "width", p.width === undefined ? "" : px(p.width));
    write(b, "height", p.height === undefined ? "" : px(p.height));
    write(b, "max-width", p.maxWidth === undefined ? "" : px(p.maxWidth));
    write(b, "z-index", String(b.spec.z ?? Z[b.spec.kind]));
    look(b, p);
    write(b, "display", "block");
  }
  /** Hidden = `visibility: hidden`: keeps the focus order sane and costs no layout. */
  function look(b: Box, p: { hidden: boolean; clip: string }) {
    write(b, "visibility", p.hidden ? "hidden" : "");
    write(b, "clip-path", p.hidden ? "" : p.clip);
  }

  /** FULL sync: the origin, one rectangle per on-screen target, the probes; then every write. */
  function full() {
    reads = 0;
    // also without a box: the hover tip (ui/tip.ts) is a plain child of the host and needs it back when the page removed it
    // (layouts without per-post boxes: hud, buddy, focus). No read, and no write while the host is still in the page.
    attach();
    if (!boxes.size) { lastReads = 0; return; }
    const origin = rectOf(host);
    const { vw, vh } = viewport();
    const rects = new Map<HTMLElement, Rect | undefined>();
    const plans: [Box, Plan][] = [];
    const gone: string[] = [];
    for (const b of boxes.values()) {
      // not near the screen: hidden without a single read
      if (!shown(b)) { plans.push([b, OFF]); continue; }
      const el = b.spec.target;
      if (!el.isConnected) { gone.push(b.key); continue; }
      if (!rects.has(el)) rects.set(el, rectOf(el));
      const r = rects.get(el);
      if (!origin || !r || (r.width === 0 && r.height === 0)) { b.doc = undefined; plans.push([b, OFF]); continue; }
      b.doc = { left: r.left - origin.left, top: r.top - origin.top, width: r.width, height: r.height };
      plans.push([b, { show: true, ...boxRect(b.spec.kind, r, origin, b.spec.compact), ...probe(b, r, vw, vh) }]);
    }
    lastReads = reads;
    for (const key of gone) drop(key);
    for (const [b, p] of plans) apply(b, p);
    if (!said) {
      said = true;
      try { console.debug("[fedo:ui] layer", { boxes: boxes.size, reads: lastReads, probe: typeof doc.elementsFromPoint === "function" }); } catch { /* no console */ }
    }
  }

  /** LIGHT sync (the document scrolled): no box moved in document coordinates. One read for the origin, then only the probes. */
  function light() {
    reads = 0;
    if (!boxes.size) { lastReads = 0; return; }
    attach();
    const origin = rectOf(host);
    const { vw, vh } = viewport();
    const looks: [Box, { hidden: boolean; clip: string }][] = [];
    if (origin) for (const b of boxes.values()) {
      if (!b.doc || !shown(b)) continue;
      looks.push([b, probe(b, { left: b.doc.left + origin.left, top: b.doc.top + origin.top, width: b.doc.width, height: b.doc.height }, vw, vh)]);
    }
    lastReads = reads;
    for (const [b, p] of looks) look(b, p);
  }

  const api: Layer = {
    host,
    put,
    has: (key) => boxes.has(key),
    drop,
    dropOwner,
    setOnScreen(owner, on) { if (forced.get(owner) !== on) { forced.set(owner, on); sync(); } },
    sync,
    flush() {
      if (!alive || running) return;
      booked = false;
      want = 0;
      running = true;
      try { full(); } catch { /* never throws into the caller */ } finally { running = false; }
    },
    get lastReads() { return lastReads; },
    destroy() {
      if (!alive) return;
      alive = false;
      clearTimeout(trail);
      clearTimeout(again);
      try {
        win?.removeEventListener?.("resize", sync);
        doc.removeEventListener("scroll", onScroll, listen);
        doc.removeEventListener("click", twice, listen);
        doc.removeEventListener("keydown", onKey, listen);
      } catch { /* a document without events */ }
      try { io?.disconnect(); ro?.disconnect(); } catch { /* nothing observed */ }
      for (const b of boxes.values()) { try { b.node.remove(); } catch { /* already gone */ } }
      boxes.clear();
      owners.clear();
      forced.clear();
      try { host.remove(); } catch { /* already gone */ }
      if (current === api) current = undefined;
    },
  };
  return api;
}

let current: Layer | undefined;
/** ONE layer per page (module-level). A stored layer whose host belongs to another document (a test installed a fresh DOM) is destroyed and replaced. */
export function getLayer(): Layer {
  if (current && current.host.ownerDocument !== document) { try { current.destroy(); } catch { /* the old document is gone */ } current = undefined; }
  return (current ??= createLayer(document));
}
