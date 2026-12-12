/**
 * GLUE: "Check for AI" on a picture the reader has in front of them (owner, 2026-12-09). Contra never takes the click on a
 * picture. It notices (1) an open picture viewer (`lightboxPicture`), (2) a picture that is still under the click point
 * 700 ms after a click, (3) the right-click menu "Check with Contra: is this picture AI?" (`checkAt`, background.ts), and
 * (4) on news pages only, a pointer that rests 600 ms on a large picture (`HOVER_ON_NEWS`), and shows ONE small pill on that
 * picture (ui/picture-check.ts, created on first use). A click on the pill (the view lets only a trusted click through) starts
 * ONE run with a hard 10 s deadline, counted from timestamps:
 *   Local mode  the post's own evidence alone (ai/picture-verdict.ts `localAnswer`): nothing is fetched, nothing is sent.
 *   Cloud mode  a reduced copy of the picture (or its https address) and the post's evidence go to the background, which
 *               answers with `PictureCheck.answer` (ai/picture-answer.ts).
 *
 * R1: every listener is passive and in the capture phase, and none stops an event or its default action; nothing is written
 * into the page and the page is never scrolled. At most `MAX_RUNS_PER_PAGE` sent checks per page load. A late answer never
 * replaces the timeout line by itself: it is kept and shown at the next "Try again" without a new request. A picture that
 * comes back while its run is still under way (the viewer was closed, another photo was shown) gets that run's countdown
 * back, never a second request. Escape never hides a run under way. The log never carries a picture, an address or a quote.
 */
import type { FeedItem, MediaVerdict, PictureAnswer, PictureCheck, PictureCheckRequest, PictureEvidence } from "@contracts";
// A pure leaf (imports only @contracts and ./stated): what the post says about its picture, and the Local-mode answer.
import { localAnswer, postEvidence } from "../../ai/picture-verdict";
import { HOVER_MIN, inTopLayer, lightboxPicture, mediaIndexOf, pictureAt, pictureKey, pictureOwner, uncovered } from "../../scraper/lightbox";
import { pictureCopy, samePicture } from "../../scraper/pictures";
import { createPictureCheckView, type PictureCheckView, type PictureViewState } from "../../ui/picture-check";

export const PICTURE_DEADLINE_MS = 10_000;
export const PICTURE_DWELL_MS = 600;
/** The pill may appear when the pointer rests on a large picture of a news page. The ONE thing of this feature that shows without a click: set to false to switch it off (the click rule and the right-click menu stay). */
export const HOVER_ON_NEWS: boolean = true;
export const MAX_RUNS_PER_PAGE = 60;
const SCAN_AFTER_MS = [250, 700, 1500];
const CLICK_RULE_AT_MS = 700;
const POLL_MS = 400;
const TICK_MS = 250;
const COPY_MAX_MS = 3_000;
const MAX_KEPT = 50;

/** The whole seconds the reader sees: 10 at the start, 1 in the last second, 0 at the deadline. */
export const secondsLeft = (deadlineAt: number, now: number) => Math.max(0, Math.ceil((deadlineAt - now) / 1000));

export interface PictureHandDeps {
  /** Contra is on and the feature "AI media" is on */
  active(): boolean;
  /** Cloud mode (Local mode: nothing is fetched or sent) */
  cloud(): boolean;
  /** may a resting pointer offer the pill here (news pages only) */
  hover(): boolean;
  /** the post that owns a picture, with the media verdicts of its result */
  post(itemId: string): { item: FeedItem; media?: MediaVerdict[] } | undefined;
  /** `fedo/checkPicture` */
  send(picture: PictureCheckRequest): Promise<PictureCheck>;
  view?: (o: { onCheck(): void; onDismiss(): void }) => PictureCheckView;
  find?: typeof lightboxPicture;
  at?: typeof pictureAt;
  free?: typeof uncovered;
  /** default: not in the browser's top layer (a native modal dialog, an open popover) */
  reachable?: (img: HTMLImageElement) => boolean;
  copy?: typeof pictureCopy;
  now?: () => number;
  later?: (fn: () => void, ms: number) => () => void;
  doc?: Document;
}

type By = "viewer" | "click" | "hover" | "menu";
interface Run {
  deadlineAt: number;
  id: number;
  /** `pictureKey` of its picture */
  key: string;
  /** what the post that owns the picture says (the deadline answers from it when no answer came) */
  evidence: PictureEvidence[];
  /** the post (or article) that owns the picture was read, so its labels and statements were looked at */
  postRead: boolean;
  /** the deadline passed while nothing was shown for it: the timeout line (or the post's evidence) stays */
  expired?: boolean;
  /** its outcome was decided */
  ended?: boolean;
}
interface Current {
  img: HTMLImageElement;
  key: string;
  by: By;
  run?: Run;
}
interface Kept {
  answer: PictureAnswer;
  byAddress: boolean;
  postRead: boolean;
}
/** a run whose outcome is still open: no answer yet and the timeout line not shown */
const live = (run: Run | undefined): run is Run => !!run && !run.ended && !run.expired;

/** Every listener of this file: passive, capture phase. */
const LISTEN = { capture: true, passive: true } as const;
const SECONDS = PICTURE_DEADLINE_MS / 1000;
const notChecked = (why: NonNullable<PictureAnswer["why"]>): PictureAnswer => ({ outcome: "not_checked", why, evidence: [], looks: [] });
const safe = <T>(fn: () => T): T | undefined => {
  try {
    return fn();
  } catch {
    return undefined;
  }
};
type Rect = { left: number; top: number; right: number; bottom: number; width: number; height: number };
const rectOf = (el: Element): Rect | undefined => safe(() => (typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : undefined));

export function startPictureHand(deps: PictureHandDeps): { checkAt(src: string): boolean; stop(): void } {
  const doc = deps.doc ?? document;
  const win: Window | undefined = doc.defaultView ?? undefined;
  const now = deps.now ?? Date.now;
  const later =
    deps.later ??
    ((fn: () => void, ms: number) => {
      const h = setTimeout(fn, ms);
      return () => clearTimeout(h);
    });
  const find = deps.find ?? lightboxPicture;
  const at = deps.at ?? pictureAt;
  const free = deps.free ?? uncovered;
  const reachable = deps.reachable ?? ((img: HTMLImageElement) => !inTopLayer(img));
  const copy = deps.copy ?? pictureCopy;

  let view: PictureCheckView | undefined;
  /** created on first use only: a page where nothing is offered gets no element */
  const v = (): PictureCheckView => (view ??= (deps.view ?? createPictureCheckView)({ onCheck: () => void start().catch(failed), onDismiss: () => safely(dismiss) }));

  let current: Current | undefined;
  /** what the view shows for `current` now */
  let shown: PictureViewState | undefined;
  /** answers of this page by `pictureKey`, oldest dropped beyond `MAX_KEPT`; a "not_checked" answer is never kept */
  const kept = new Map<string, Kept>();
  /** Cloud runs under way by `pictureKey` (removed when their answer comes or their deadline is shown): a picture that comes back gets its run's countdown, not a second request */
  const running = new Map<string, Run>();
  const dismissed = new Set<string>();
  let lastClick: { x: number; y: number } | undefined;
  let clicks = 0;
  let runs = 0;
  let sent = 0;
  let pointer: { x: number; y: number } | undefined;
  let stopPoll: (() => void) | undefined;
  let stopTick: (() => void) | undefined;
  let stopDwell: (() => void) | undefined;
  let stopped = false;

  // ── timers (each one cancelled by stop()) ─────────────────────────────────────────────────────────
  const timers = new Set<() => void>();
  function after(fn: () => void, ms: number): () => void {
    let live = true;
    const cancel = () => {
      if (!live) return;
      live = false;
      timers.delete(cancel);
      off();
    };
    const off = later(() => {
      if (!live) return;
      live = false;
      timers.delete(cancel);
      if (!stopped) safely(fn);
    }, ms);
    timers.add(cancel);
    return cancel;
  }
  /** a bug here must never reach the page's own event handling; the log names the error kind only (never an address) */
  function failed(e: unknown): void {
    console.debug("[fedo] picture check by hand failed:", e instanceof Error ? e.name : "error");
  }
  function safely(fn: () => void): void {
    try {
      fn();
    } catch (e) {
      failed(e);
    }
  }

  // ── reads ──────────────────────────────────────────────────────────────────────────────────────────
  const pathOf = (): string => safe(() => doc.location?.pathname) ?? "";
  const windowView = () => ({ width: win?.innerWidth || 0, height: win?.innerHeight || 0 });
  const viewerPicture = () => safe(() => find(doc, windowView(), pathOf()));
  const inside = (img: HTMLImageElement, x: number, y: number): boolean => {
    const r = rectOf(img);
    return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };
  /** the picture's rectangle lies wholly outside the window (unknown window size: nothing can be told) */
  const outside = (img: HTMLImageElement): boolean => {
    const r = rectOf(img);
    const { width, height } = windowView();
    if (!r || !width || !height) return false;
    return r.bottom <= 0 || r.right <= 0 || r.top >= height || r.left >= width;
  };

  // ── what is on screen ──────────────────────────────────────────────────────────────────────────────
  function show(state: PictureViewState): void {
    if (!current) return;
    shown = state;
    v().show(current.img, state);
  }
  function offer(img: HTMLImageElement, by: By): void {
    if (stopped || !deps.active()) return;
    const key = safe(() => pictureKey(img)) ?? "";
    // no address: nothing could be copied or remembered
    if (!key || dismissed.has(key)) return;
    if (current && (current.img === img || current.key === key)) {
      // The same picture. A stronger reason than a resting pointer keeps it (it no longer goes with the pointer).
      if (by !== "hover") current.by = by;
      if (current.img === img) view?.place();
      else {
        // the page drew the same picture anew (another element, another size): the pill and a run under way follow it
        current.img = img;
        if (shown) v().show(img, shown);
      }
      poll();
      return;
    }
    stopTicking();
    const have = kept.get(key);
    const cur: Current = { img, key, by };
    current = cur;
    if (have) show({ phase: "done", ...have });
    else if (!resume(cur)) show({ phase: "ready" });
    poll();
  }
  /** This picture's run is still under way (its pill went away, or another picture was current): the pill gets that run back. */
  function resume(cur: Current): boolean {
    const run = running.get(cur.key);
    if (!live(run)) return false;
    cur.run = run;
    const n = secondsLeft(run.deadlineAt, now());
    if (n > 0) {
      show({ phase: "running", seconds: n });
      startTicking(cur, run, n);
    } else deadline(cur, run);
    return true;
  }
  /** nothing on screen, nothing current; a run under way for the dropped picture finishes silently and its answer is kept */
  function drop(): void {
    stopTicking();
    stopPolling();
    current = undefined;
    shown = undefined;
    view?.hide();
  }
  /** × on the pill: this picture gets no pill again on this page (the menu can still ask for it) */
  function dismiss(): void {
    if (current) dismissed.add(current.key);
    drop();
  }

  // ── the poll: only while something is current ──────────────────────────────────────────────────────
  function poll(): void {
    if (stopPoll || stopped) return;
    const step = () => {
      stopPoll = undefined;
      const cur = current;
      if (!cur) return;
      if (!deps.active() || cur.img.isConnected === false || outside(cur.img)) return drop();
      if (cur.by === "viewer" && viewerPicture() !== cur.img) scan();
      else view?.place();
      if (current && !stopPoll) stopPoll = after(step, POLL_MS);
    };
    stopPoll = after(step, POLL_MS);
  }
  function stopPolling(): void {
    stopPoll?.();
    stopPoll = undefined;
  }

  // ── the rules that offer the pill ──────────────────────────────────────────────────────────────────
  /**
   * THE VIEWER RULE: an open viewer's picture gets the pill (also when another picture is current); a viewer picture that is
   * gone takes the pill with it. THE CLICK RULE (`clickRule`: a scan 700 ms or later after the newest click): nothing found,
   * nothing current → the qualifying, uncovered picture under the click point.
   */
  function scan(clickRule = false): void {
    if (stopped) return;
    if (!deps.active()) {
      if (current) drop();
      return;
    }
    const img = viewerPicture();
    if (img) return offer(img, "viewer");
    if (current?.by === "viewer") return drop();
    const click = lastClick;
    if (current || !clickRule || !click) return;
    const hit = safe(() => at(click.x, click.y, doc));
    if (hit && safe(() => free(hit, doc))) offer(hit, "click");
  }
  const scansAfter = (delays: readonly number[], clickRule?: (ms: number) => boolean) => {
    for (const ms of delays) after(() => scan(clickRule?.(ms) ?? false), ms);
  };
  /** THE HOVER RULE (news pages): the pointer rested `PICTURE_DWELL_MS` */
  function dwell(): void {
    stopDwell = undefined;
    const p = pointer;
    if (!p || !deps.active()) return;
    if (current && (current.run || shown?.phase !== "ready" || current.by === "viewer")) return;
    const img = safe(() => at(p.x, p.y, doc, HOVER_MIN));
    if (img) offer(img, "hover");
    else if (current?.by === "hover" && shown?.phase === "ready") drop();
  }

  // ── a run ──────────────────────────────────────────────────────────────────────────────────────────
  function remember(key: string, k: Kept): void {
    kept.delete(key);
    kept.set(key, k);
    if (kept.size > MAX_KEPT) {
      const oldest = kept.keys().next().value;
      if (oldest !== undefined) kept.delete(oldest);
    }
  }
  /** The outcome of `run` on `cur`: kept unless "not_checked"; shown only while that run is the newest of the current picture. */
  function finish(cur: Current, run: Run, answer: PictureAnswer, byAddress = false): void {
    if (answer.outcome !== "not_checked") remember(cur.key, { answer, byAddress, postRead: run.postRead });
    if (running.get(run.key) === run) running.delete(run.key);
    // the timeout line is showing: a late answer never replaces it by itself ("Try again" shows the kept answer at once)
    if (stopped || run.expired || run.ended) return;
    run.ended = true;
    if (current?.key !== cur.key || current.run !== run) return;
    stopTicking();
    show(answer.outcome === "not_checked" ? { phase: "failed", why: answer.why ?? "no-answer", seconds: SECONDS } : { phase: "done", answer, byAddress, postRead: run.postRead });
  }
  /** The deadline of a run on screen: the post's own evidence still answers; else the timeout line. */
  function deadline(cur: Current, run: Run): void {
    if (run.evidence.length) finish(cur, run, localAnswer(run.evidence));
    else show({ phase: "failed", why: "timeout", seconds: SECONDS });
    run.expired = true;
    if (running.get(run.key) === run) running.delete(run.key);
  }
  /** `from`: the number on screen now (10 at the start, fewer when a run is shown again) */
  function startTicking(cur: Current, run: Run, from = SECONDS): void {
    stopTicking();
    let last = from;
    const step = () => {
      stopTick = undefined;
      if (current !== cur || cur.run !== run || !live(run)) return;
      const n = secondsLeft(run.deadlineAt, now());
      if (n > 0) {
        if (n !== last) {
          last = n;
          show({ phase: "running", seconds: n });
        }
        stopTick = after(step, TICK_MS);
        return;
      }
      deadline(cur, run);
    };
    stopTick = after(step, TICK_MS);
  }
  function stopTicking(): void {
    stopTick?.();
    stopTick = undefined;
  }
  /** the picture copy (pictureCopy: bytes, else the https address), or undefined after `COPY_MAX_MS` */
  function copyWithin(img: HTMLImageElement): Promise<string | undefined> {
    return new Promise((resolve) => {
      let done = false;
      const end = (value: unknown) => {
        if (done) return;
        done = true;
        cancel();
        resolve(typeof value === "string" && value ? value : undefined);
      };
      const cancel = after(() => end(undefined), COPY_MAX_MS);
      let copied: Promise<string | undefined>;
      try {
        copied = Promise.resolve(copy(img));
      } catch {
        copied = Promise.resolve(undefined);
      }
      copied.then(end, () => end(undefined));
    });
  }
  /** "Check for AI" / "Try again" on the pill (the view's `onCheck`), and the menu. */
  async function start(): Promise<void> {
    const cur = current;
    if (stopped || !cur || !deps.active()) return;
    const have = kept.get(cur.key);
    if (have) {
      stopTicking();
      show({ phase: "done", ...have });
      return;
    }
    // a run under way (the menu asked again while the countdown runs), also one from before this pill (never a second request)
    if (live(cur.run) || resume(cur)) return;
    const t0 = now();
    // undefined = no post was read (no owner found, the post is not in memory, reading failed): the card then claims no absence
    const read = safe(() => {
      const owner = pictureOwner(cur.img, pathOf());
      const post = owner.itemId ? deps.post(owner.itemId) : undefined;
      if (!post) return undefined;
      const index = owner.mediaIndex ?? mediaIndexOf(cur.img, post.item.media, owner.photo);
      return postEvidence(post.item, index, post.media);
    });
    const evidence = read ?? [];
    const run: Run = { deadlineAt: t0 + PICTURE_DEADLINE_MS, id: ++runs, key: cur.key, evidence, postRead: read !== undefined };
    cur.run = run;
    // LOCAL: the evidence alone, at once; nothing is fetched, nothing is sent, no countdown.
    if (!deps.cloud()) return finish(cur, run, localAnswer(evidence));
    if (sent >= MAX_RUNS_PER_PAGE) return finish(cur, run, evidence.length ? localAnswer(evidence) : notChecked("page-limit"));
    running.set(cur.key, run);
    show({ phase: "running", seconds: SECONDS });
    startTicking(cur, run);
    const preview = await copyWithin(cur.img);
    if (stopped) return;
    if (!preview) return finish(cur, run, evidence.length ? localAnswer(evidence) : notChecked("bad-file"));
    sent++;
    const byAddress = preview.startsWith("https://");
    console.debug("[fedo] picture check by hand:", byAddress ? "by address" : "bytes");
    let check: PictureCheck | undefined;
    try {
      // no itemId: the background routes a reader-started check by `explain`
      check = await deps.send({ preview, explain: true, evidence, deadlineAt: run.deadlineAt });
    } catch {
      check = undefined;
    }
    finish(cur, run, check?.answer ?? notChecked(check?.why ?? "no-answer"), byAddress);
  }

  // ── THE MENU RULE ──────────────────────────────────────────────────────────────────────────────────
  /** the largest connected <img> showing `src` exactly, else the largest one showing the same picture (`pictureKey`) */
  function pictureFor(src: string): HTMLImageElement | undefined {
    const wanted = samePicture(src);
    let exact: HTMLImageElement | undefined;
    let same: HTMLImageElement | undefined;
    let exactArea = -1;
    let sameArea = -1;
    for (const img of Array.from(doc.querySelectorAll("img"))) {
      if (img.isConnected === false) continue;
      const r = rectOf(img);
      const area = r ? Math.max(0, r.width) * Math.max(0, r.height) : 0;
      if (img.currentSrc === src || img.src === src) {
        if (area > exactArea) [exact, exactArea] = [img, area];
      } else if (wanted && area > sameArea && safe(() => pictureKey(img)) === wanted) [same, sameArea] = [img, area];
    }
    return exact ?? same;
  }
  function checkAt(src: string): boolean {
    const img = !stopped && typeof src === "string" && src ? safe(() => pictureFor(src)) : undefined;
    const key = img ? safe(() => pictureKey(img)) : undefined;
    if (!img || !key || !deps.active() || !safe(() => reachable(img))) {
      console.debug("[fedo] picture check: no reachable picture for the menu");
      return false;
    }
    dismissed.delete(key);
    offer(img, "menu");
    if (current?.key !== key) {
      console.debug("[fedo] picture check: no reachable picture for the menu");
      return false;
    }
    if (!kept.has(key)) void start().catch(failed);
    return true;
  }

  // ── listeners: passive, capture phase, never stop an event or its default action ──────────────────
  const firstOf = (ev: Event): unknown => (typeof ev.composedPath === "function" ? ev.composedPath()[0] : ev.target);
  const onClick = (ev: Event) => {
    // our own pill and card: the view handles them
    if (view && view.contains(firstOf(ev))) return;
    const m = ev as MouseEvent;
    lastClick = { x: m.clientX, y: m.clientY };
    const mine = ++clicks;
    scansAfter(SCAN_AFTER_MS, (ms) => ms >= CLICK_RULE_AT_MS && mine === clicks);
  };
  const onKey = (ev: Event) => {
    const key = (ev as KeyboardEvent).key;
    if (key === "Escape") {
      // a key meant for the page never hides a run under way (it is paid for, and its answer would go unseen)
      if (view?.open) view.closeCard();
      else if (current && current.by !== "viewer" && !live(current.run)) drop();
      scansAfter([250]);
    } else if (key === "ArrowLeft" || key === "ArrowRight" || key === "Enter") scansAfter([250, 700]);
  };
  const onPlace = () => {
    if (current) view?.place();
  };
  const onMove = (ev: Event) => {
    if (!HOVER_ON_NEWS || !deps.hover()) return;
    const m = ev as PointerEvent;
    // the browser repeats the last move after a scroll: the same point is no new rest
    if (pointer && pointer.x === m.clientX && pointer.y === m.clientY) return;
    pointer = { x: m.clientX, y: m.clientY };
    // a hover pill that is still only an offer goes as soon as the pointer leaves its picture (the pill lies inside it)
    if (current?.by === "hover" && shown?.phase === "ready" && !inside(current.img, pointer.x, pointer.y)) drop();
    stopDwell?.();
    stopDwell = after(dwell, PICTURE_DWELL_MS);
  };
  const onPopstate = () => scansAfter(SCAN_AFTER_MS);

  const listeners: [EventTarget, string, (ev: Event) => void][] = [];
  const listen = (target: EventTarget | undefined, type: string, fn: (ev: Event) => void) => {
    if (!target) return;
    const guarded = (ev: Event) => {
      if (!stopped) safely(() => fn(ev));
    };
    target.addEventListener(type, guarded, LISTEN);
    listeners.push([target, type, guarded]);
  };
  listen(doc, "click", onClick);
  listen(doc, "keydown", onKey);
  listen(doc, "scroll", onPlace);
  listen(doc, "pointermove", onMove);
  listen(win, "popstate", onPopstate);
  listen(win, "resize", onPlace);
  // a page opened directly on a /photo/ address: X may draw its viewer late, so the same three reads as after a click
  scansAfter(SCAN_AFTER_MS);

  return {
    checkAt,
    stop() {
      if (stopped) return;
      stopped = true;
      for (const [target, type, fn] of listeners.splice(0)) target.removeEventListener(type, fn, LISTEN);
      for (const cancel of [...timers]) cancel();
      stopPoll = stopTick = stopDwell = undefined;
      current = undefined;
      shown = undefined;
      view?.destroy();
    },
  };
}
