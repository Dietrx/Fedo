/**
 * GLUE: Cloud mode asks only for posts the reader stops at. A post waits here until its element has been near the screen
 * (`rootMargin`) for `dwellMs` without a break; then its callback runs once. A post flicked past never runs, and costs nothing.
 * Pure: the IntersectionObserver and the timer are injected, so the rules are tested without a browser (seen-gate.test.ts).
 * The page script (content.ts) only wires it: `startPlan` says what a new post does, `stillWanted` whether a callback still may.
 */
import type { Platform } from "@contracts";

/** how long a post must stay near the screen before it is asked for */
export const SEEN_DWELL_MS = 350;
/** "near": on screen, or up to 300 px below it (the next post in reading direction is ready when the reader gets there) */
export const SEEN_MARGIN = "0px 0px 300px 0px";

type ObserverCtor = new (cb: IntersectionObserverCallback, init?: IntersectionObserverInit) => Pick<IntersectionObserver, "observe" | "unobserve" | "disconnect">;

export interface SeenGateOptions {
  dwellMs: number;
  rootMargin?: string;
  /** default: the page's IntersectionObserver; none → every callback runs at once (as before the gate) */
  Observer?: ObserverCtor;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface SeenGate {
  /**
   * `run` once `anchor` has been near the screen for dwellMs. A second wait for the same id replaces anchor and callback; on
   * the same element the running dwell goes on with the new callback.
   */
  wait(id: string, anchor: Element, run: () => void): void;
  /** forget the id: its callback never runs */
  drop(id: string): void;
  /** forget everything and let the observer go; a later wait() starts a new one */
  stop(): void;
  /** ids that wait */
  size(): number;
}

interface Waiting { anchor: Element; run: () => void; timer?: unknown; timing: boolean }

export function createSeenGate(o: SeenGateOptions): SeenGate {
  const Observer: ObserverCtor | undefined = "Observer" in o ? o.Observer : (globalThis as { IntersectionObserver?: ObserverCtor }).IntersectionObserver;
  const setTimer = o.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = o.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const waiting = new Map<string, Waiting>();
  /** which ids wait on an element (normally one) */
  const byAnchor = new Map<Element, Set<string>>();
  /** the last report per observed element: near the screen or not */
  const near = new Map<Element, boolean>();
  let observer: InstanceType<ObserverCtor> | undefined;

  const halt = (w: Waiting) => {
    if (w.timing) clearTimer(w.timer);
    w.timing = false;
    w.timer = undefined;
  };
  const begin = (id: string, w: Waiting) => {
    if (w.timing) return;
    w.timing = true;
    w.timer = setTimer(() => fire(id), o.dwellMs);
  };
  const unlink = (id: string, anchor: Element) => {
    const ids = byAnchor.get(anchor);
    ids?.delete(id);
    if (ids && ids.size) return;
    byAnchor.delete(anchor);
    near.delete(anchor);
    observer?.unobserve(anchor);
  };
  const fire = (id: string) => {
    const w = waiting.get(id);
    if (!w) return;
    w.timing = false;
    waiting.delete(id);
    unlink(id, w.anchor);
    w.run();
  };
  const seen: IntersectionObserverCallback = (entries) => {
    // in arrival order: an element that came and went within one batch ends as "gone"
    for (const e of entries) {
      const ids = byAnchor.get(e.target);
      if (!ids) continue;
      near.set(e.target, e.isIntersecting);
      for (const id of [...ids]) {
        const w = waiting.get(id);
        if (!w) continue;
        if (e.isIntersecting) begin(id, w);
        else halt(w);
      }
    }
  };

  return {
    wait(id, anchor, run) {
      if (!Observer) return run();
      const old = waiting.get(id);
      // The same post on the same element again (reported once more, or started again after a settings change): the
      // running dwell goes on, only the callback is the new one. A page that reports a post often never resets its wait.
      if (old && old.anchor === anchor) {
        old.run = run;
        return;
      }
      if (old) {
        halt(old);
        unlink(id, old.anchor);
      }
      const w: Waiting = { anchor, run, timing: false };
      waiting.set(id, w);
      const ids = byAnchor.get(anchor);
      if (ids) {
        // already observed for another id: its last report holds, a new observe() would report nothing
        ids.add(id);
        if (near.get(anchor)) begin(id, w);
        return;
      }
      byAnchor.set(anchor, new Set([id]));
      observer ??= new Observer(seen, o.rootMargin ? { rootMargin: o.rootMargin } : undefined);
      observer.observe(anchor); // its first report comes on its own
    },
    drop(id) {
      const w = waiting.get(id);
      if (!w) return;
      halt(w);
      waiting.delete(id);
      unlink(id, w.anchor);
    },
    stop() {
      for (const w of waiting.values()) halt(w);
      waiting.clear();
      byAnchor.clear();
      near.clear();
      observer?.disconnect();
      observer = undefined;
    },
    size: () => waiting.size,
  };
}

/**
 * What a new post does (content.ts onItem, and a post that is started again after a settings change):
 *   "now"        show "pending" and analyse at once. Local mode: the answer is instant and free. Web pages: their cards
 *                already wait in the scraper until they were near the screen (scraper/platforms/web.ts), and an article is
 *                what the reader opened.
 *   "wait"       Cloud mode on a feed: nothing is shown or sent until the reader stops at the post.
 *   "wait-shown" the same, but "pending" is shown at once: a link pattern was found in the item, and its cover must be
 *                there before the post scrolls into view.
 */
export function startPlan(o: { cloud: boolean; platform: Platform; link: boolean }): "now" | "wait" | "wait-shown" {
  if (!o.cloud || o.platform === "web") return "now";
  return o.link ? "wait-shown" : "wait";
}

/**
 * When the wait is over: is the post still worth a request? Not when Contra was switched off, the entry is no longer the one
 * the page shows for that id, or the post was analysed meanwhile (a transcript, a settings change: `seq` moved on).
 */
export function stillWanted(o: { enabled: boolean; current: boolean; seqAt: number; seqNow: number }): boolean {
  return o.enabled && o.current && o.seqAt === o.seqNow;
}
