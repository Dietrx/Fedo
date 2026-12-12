/**
 * GLUE: "Check this page" as a run with a beginning, visible progress and a guaranteed end. Pure: the clock and the timers are
 * injected, the page script (content.ts) only wires it (page-check.test.ts runs it with a fake clock).
 *   set       fixed at the click: the page's own item, then the posts on screen or up to one screen below it, nearest first, capped.
 *   start     only members that wait for the reader (seen-gate.ts) are started; done ones count at once; nothing else is touched.
 *   end       as soon as every member is final, else at the deadline. Never extended, never retried.
 *   summary   frozen at the end; a post that finishes later still gets its chip on the page.
 *   page      a run belongs to the page it was started on (`pageKeyOf`): on X the content script survives a navigation inside the
 *             site, so another page shows no run, and a click there replaces a run that is still going on the old page.
 */
import { SIGNAL_KEYS, type AnalysisResult, type FeedItem, type PageCheck, type PageCheckSummary, type SignalKey } from "@contracts";

/** the hard end of a run, from the click */
export const PAGE_CHECK_DEADLINE_MS = 15_000;
/** at most this many posts / cards per run, the page's own item included */
export const PAGE_CHECK_CAP = 12;
/** "near": on screen, or starting up to this many screen heights below it */
export const PAGE_CHECK_SCREENS_BELOW = 1;
/**
 * a page whose reading the click itself started: items reported this long after the click still join. Only a run without any
 * member waits for this window; once it has members it ends the moment they are all final (Local mode: well under a second).
 */
export const PAGE_CHECK_JOIN_MS = 2_000;
/** techniques named in the summary (per page and for the main item) */
export const PAGE_CHECK_TOP = 3;

/** Never a technique of a post: the topic tag and the picture estimate. Keep in step with ui/index.ts `loud`. */
const NOT_COUNTED: ReadonlySet<SignalKey> = new Set<SignalKey>(["political_content", "synthetic_media"]);
const ORDER = new Map<SignalKey, number>(SIGNAL_KEYS.map((k, i) => [k, i]));
const order = (k: SignalKey) => ORDER.get(k) ?? 99;

export interface Candidate { id: string; /** viewport-relative, from getBoundingClientRect() */ top: number; bottom: number; kind?: FeedItem["kind"] }

export const isNear = (c: Pick<Candidate, "top" | "bottom">, viewport: number): boolean =>
  c.bottom > 0 && c.top < viewport * (1 + PAGE_CHECK_SCREENS_BELOW);

/** A draft (the reader's own text) or a marked selection is never part of a run. */
const checkable = (kind: FeedItem["kind"] | undefined) => kind !== "draft" && kind !== "selection";

const trimPath = (p: string) => p.replace(/\/+$/, "");
/** X's single post page: /<user>/status/<id>, also with /photo/1 or /analytics behind it (a viewer over the same page). */
const STATUS = /\/status\/(\d+)/;

/** Query parameters that never pick another page: tracking, and Instagram's picture of a carousel (it changes while the reader stays). */
const NOT_A_PAGE = /^(?:utm_.*|fbclid|gclid|img_index)$/i;
/** The query parameters that pick the page (Facebook's /permalink.php?story_fbid=…, /photo/?fbid=…, /watch/?v=…), in a fixed order. */
const pageQuery = (search: string): [string, string][] =>
  Array.from(new URLSearchParams(search).entries())
    .filter(([k]) => !NOT_A_PAGE.test(k))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/**
 * The page a run belongs to. `/a/status/1` and `/a/status/1/photo/1` are the same page; every other path is its own page, and
 * so is every query that picks one (`/permalink.php?story_fbid=1` and `?story_fbid=2` are two posts).
 */
export function pageKeyOf(pathname: string, search = ""): string {
  const status = STATUS.exec(pathname);
  if (status) return `status:${status[1]}`;
  const query = pageQuery(search);
  return (trimPath(pathname) || "/") + (query.length ? `?${new URLSearchParams(query).toString()}` : "");
}

/**
 * The page's own item: an article; on X the post of /status/<id>; else the item whose own link is this page (same path, and
 * every query parameter of its link has the same value here). undefined = a list.
 */
export function mainIdOf(items: readonly Pick<FeedItem, "id" | "kind" | "url">[], pathname: string, search = ""): string | undefined {
  const article = items.find((i) => i.kind === "article");
  if (article) return article.id;
  const status = STATUS.exec(pathname);
  if (status) return items.find((i) => i.id === `x:${status[1]}`)?.id;
  const here = trimPath(pathname);
  if (!here) return undefined; // a start page is never an item's own page
  const query = new Map(pageQuery(search));
  return items.find((i) => {
    try {
      if (!i.url) return false;
      const own = new URL(i.url);
      return trimPath(own.pathname) === here && pageQuery(own.search).every(([k, v]) => query.get(k) === v);
    } catch {
      return false;
    }
  })?.id;
}

/** The ids of a run, fixed at the click: main item first, then near posts in reading order, `cap` in all. Never a draft or a selection. */
export function chooseSet(cands: readonly Candidate[], o: { viewport: number; mainId?: string; cap?: number }): string[] {
  const ok = cands.filter((c) => checkable(c.kind));
  const main = ok.find((c) => c.id === o.mainId);
  const rest = ok.filter((c) => c !== main && isNear(c, o.viewport)).sort((a, b) => a.top - b.top);
  return [...(main ? [main] : []), ...rest].slice(0, o.cap ?? PAGE_CHECK_CAP).map((c) => c.id);
}

/** One post the page script knows, as seen at the click: its item and where its element is (viewport-relative). */
export interface PostOnPage { item: Pick<FeedItem, "id" | "kind" | "url">; top: number; bottom: number }
/** Where the reader is: the page's path and query and the height of the screen. */
export interface PageView { pathname: string; search?: string; viewport: number }
export interface RunPlan { ids: string[]; mainId?: string; open: boolean; key: string }

/**
 * What a click on "Check this page" becomes (content.ts reads the positions once and passes them in). `startedNow` = the click itself
 * started the reading of this page (nothing was known before): only then does the run wait PAGE_CHECK_JOIN_MS for the first items.
 * A page whose reading already ran and that has nothing on or near the screen ends at once with nothing found (no waiting countdown).
 */
export function planRun(posts: readonly PostOnPage[], page: PageView & { startedNow: boolean }): RunPlan {
  const ok = posts.filter((p) => checkable(p.item.kind));
  const mainId = mainIdOf(ok.map((p) => p.item), page.pathname, page.search);
  const ids = chooseSet(ok.map((p) => ({ id: p.item.id, top: p.top, bottom: p.bottom, kind: p.item.kind })), { viewport: page.viewport, mainId });
  return { ids, ...(mainId && ids.includes(mainId) ? { mainId } : {}), open: page.startedNow, key: pageKeyOf(page.pathname, page.search) };
}

/** What the page script knows about one member right now. undefined (from `read`) = the post is gone. */
export interface MemberView {
  /** the shown state; missing = nothing shown yet (it waits for the reader) */
  status?: "pending" | "done" | "error";
  /** analysis requests sent so far (content.ts Entry.seq) */
  seq: number;
  /** the result as shown, when status is "done" */
  result?: AnalysisResult;
  kind?: FeedItem["kind"];
  /** its video is being listened to right now */
  listening?: boolean;
}
/** Waits for the reader and was never asked: the run starts it. Done, failed and in-flight members are left alone. */
export const needsStart = (v: MemberView | undefined): boolean => !!v && v.seq === 0 && v.status !== "done" && v.status !== "error";
export const isFinal = (v: MemberView | undefined): boolean => !v || v.status === "done" || v.status === "error";

/** The techniques of a result at or above the reader's threshold, strongest first (ties: contract order). */
export const loudKeys = (r: Pick<AnalysisResult, "signals">, minScore: number): SignalKey[] =>
  r.signals
    .filter((s) => s.score >= minScore && !NOT_COUNTED.has(s.key))
    .sort((a, b) => b.score - a.score || order(a.key) - order(b.key))
    .map((s) => s.key);

/**
 * The result of a run from its members as they are now. checked + unfinished + failed = members:
 *   checked     a finished result       unfinished  still being analysed (its result still appears on the page)
 *   failed      the analysis failed, or the post is gone (no result will come)
 */
export function summarize(members: readonly { id: string; view: MemberView | undefined }[], o: { mainId?: string; minScore: number }): PageCheckSummary {
  let checked = 0, withSignals = 0, failed = 0;
  const posts = new Map<SignalKey, number>();
  let main: PageCheckSummary["main"];
  for (const m of members) {
    const r = m.view?.status === "done" ? m.view.result : undefined;
    const keys = r ? [...new Set(loudKeys(r, o.minScore))] : [];
    const lost = !r && isFinal(m.view);
    if (r) {
      checked++;
      if (keys.length) withSignals++;
      for (const k of keys) posts.set(k, (posts.get(k) ?? 0) + 1);
    } else if (lost) failed++;
    if (m.id === o.mainId) {
      main = {
        kind: m.view?.kind === "article" ? "article" : "post",
        finished: !!r,
        ...(lost ? { failed: true } : {}),
        ...(r
          ? { level: r.overall?.level ?? "none", techniques: keys.slice(0, PAGE_CHECK_TOP), claims: r.claims?.length ?? 0, ...(r.coverage === "insufficient" ? { insufficient: true } : {}) }
          : {}),
      };
    }
  }
  const top = [...posts].sort((a, b) => b[1] - a[1] || order(a[0]) - order(b[0])).slice(0, PAGE_CHECK_TOP).map(([key, n]) => ({ key, n }));
  return { checked, withSignals, unfinished: members.length - checked - failed, ...(failed ? { failed } : {}), top, ...(main ? { main } : {}) };
}

export interface PageCheckDeps {
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  read(id: string): MemberView | undefined;
  /** analyse this post now, past the seen gate */
  start(id: string): void;
  /** the reader's threshold at the moment the run ends */
  minScore(): number;
  deadlineMs?: number;
  joinMs?: number;
  cap?: number;
}
export interface PageCheckRunner {
  /**
   * "Check this page" was pressed. false = a run of the same page (`key`) is going: nothing is started a second time.
   * A run of another page that is still going is replaced (the reader moved on inside the site). `open`: see PAGE_CHECK_JOIN_MS.
   */
  begin(o: { ids: readonly string[]; mainId?: string; open?: boolean; key?: string }): boolean;
  /** a run is going and still takes members */
  collecting(): boolean;
  /** a post was reported while the run still takes members: it joins when it is on the run's page, the page's own item or near, and there is room */
  offer(post: PostOnPage, page: PageView): boolean;
  /** something changed for a post: ends the run early once every member is final */
  poke(): void;
  /** the page's items were dropped (Contra off, scraper switched): no run, no result */
  cancel(): void;
  /** for `PageStatus.check`; undefined = no run on this page (`key`: the page asked about; missing = any page) */
  status(key?: string): PageCheck | undefined;
}

export function createPageCheck(d: PageCheckDeps): PageCheckRunner {
  const deadlineMs = d.deadlineMs ?? PAGE_CHECK_DEADLINE_MS, joinMs = d.joinMs ?? PAGE_CHECK_JOIN_MS, cap = d.cap ?? PAGE_CHECK_CAP;
  interface Run {
    key?: string;
    startedAt: number;
    deadlineAt: number;
    ids: string[];
    mainId?: string;
    collecting: boolean;
    finished: boolean;
    done: number;
    summary?: PageCheckSummary;
    deadline?: unknown;
    join?: unknown;
  }
  let run: Run | undefined;
  /** true while members are being started: their own "pending" must not end the run half-way */
  let admitting = false;

  const stopTimers = (r: Run) => {
    if (r.deadline !== undefined) d.clearTimer(r.deadline);
    if (r.join !== undefined) d.clearTimer(r.join);
    r.deadline = r.join = undefined;
  };
  const finish = (r: Run) => {
    if (r.finished) return;
    const all = r.ids.map((id) => ({ id, view: d.read(id) }));
    r.finished = true;
    r.collecting = false;
    r.done = all.filter((m) => isFinal(m.view)).length;
    r.summary = summarize(all, { mainId: r.mainId, minScore: d.minScore() });
    stopTimers(r);
  };
  const poke = () => {
    const r = run;
    if (!r || r.finished || admitting) return;
    if (d.now() >= r.deadlineAt) return finish(r);
    // every member final: the result at once. Only a run that still takes members and has none yet waits (the page is being read).
    if ((!r.collecting || r.ids.length > 0) && r.ids.every((id) => isFinal(d.read(id)))) finish(r);
  };
  const admit = (r: Run, id: string) => {
    r.ids.push(id);
    admitting = true;
    try {
      if (needsStart(d.read(id))) d.start(id);
    } finally {
      admitting = false;
    }
  };
  const drop = () => {
    if (run) {
      stopTimers(run);
      run.finished = true;
    }
    run = undefined;
  };

  return {
    begin(o) {
      if (run && !run.finished) {
        if (run.key === o.key) return false;
        drop(); // a run of the page the reader left: its posts keep their analyses, the run itself is over
      }
      const startedAt = d.now();
      const r: Run = { key: o.key, startedAt, deadlineAt: startedAt + deadlineMs, ids: [], mainId: o.mainId, collecting: o.open === true, finished: false, done: 0 };
      run = r;
      r.deadline = d.setTimer(() => finish(r), deadlineMs);
      if (r.collecting) {
        r.join = d.setTimer(() => {
          r.join = undefined;
          r.collecting = false;
          if (run === r) poke();
        }, joinMs);
      }
      for (const id of [...new Set(o.ids)].slice(0, cap)) admit(r, id);
      poke();
      return true;
    },
    collecting: () => !!run && !run.finished && run.collecting,
    offer(post, page) {
      const r = run;
      const id = post.item.id;
      if (!r || r.finished || !r.collecting || r.ids.includes(id) || r.ids.length >= cap || !checkable(post.item.kind)) return false;
      if (r.key !== undefined && pageKeyOf(page.pathname, page.search) !== r.key) return false;
      const main = mainIdOf([post.item], page.pathname, page.search) === id;
      if (!main && !isNear(post, page.viewport)) return false;
      if (main && r.mainId === undefined) r.mainId = id;
      admit(r, id);
      return true;
    },
    poke,
    cancel: drop,
    status(key) {
      poke(); // a throttled timer must not keep a run alive past its deadline
      const r = run;
      if (!r || (key !== undefined && r.key !== key)) return undefined;
      const base = { startedAt: r.startedAt, deadlineAt: r.deadlineAt, total: r.ids.length };
      if (!r.finished || !r.summary) {
        return { ...base, done: r.ids.filter((id) => isFinal(d.read(id))).length, finished: false, ...(r.collecting ? { collecting: true } : {}) };
      }
      const listening = r.ids.filter((id) => d.read(id)?.listening === true).length;
      return { ...base, done: r.done, finished: true, summary: { ...r.summary, ...(listening ? { listening } : {}) } };
    },
  };
}
