/**
 * GLUE: collects items and hands them over in one call, at most every `delayMs`. Pure: no chrome.*, the timer is injected.
 * Used by the background's exposure log (background.ts): one storage read and one write per flush instead of one per post.
 *
 * - add() starts ONE timer when none runs. Later adds do not restart it, so a steady stream still flushes every `delayMs`.
 * - flushNow() hands over what waits at once (the timer is cancelled) and resolves when every flush so far has finished.
 * - Flushes run one after another on an internal chain, never two at the same time. queue(task) runs a task on that chain;
 *   its promise rejects when the task fails (a failed clear is not reported as done), and the chain goes on.
 * - A flush that throws is logged with console.debug and its items are dropped: no retry loop. flushNow() never rejects.
 * - clear() drops what waits (a flush that already runs is not stopped).
 */

export interface BatcherOptions<T> {
  delayMs: number;
  flush: (items: T[]) => Promise<void>;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface Batcher<T> {
  add(item: T): void;
  flushNow(): Promise<void>;
  /** Runs `task` on the flush chain, after every flush that was started before it. Rejects when `task` fails; the chain goes on. */
  queue(task: () => Promise<void>): Promise<void>;
  clear(): void;
  /** items that wait for the next flush */
  size(): number;
}

export function createBatcher<T>(o: BatcherOptions<T>): Batcher<T> {
  const setTimer = o.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = o.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let waiting: T[] = [];
  let timer: unknown;
  let armed = false;
  let chain: Promise<void> = Promise.resolve();

  const disarm = () => {
    if (armed) clearTimer(timer);
    armed = false;
    timer = undefined;
  };
  const queue = (task: () => Promise<void>): Promise<void> => {
    const done = chain.then(task);
    chain = done.catch((e) => console.debug("[fedo] batch task failed, its items are dropped", String((e as Error)?.message ?? e)));
    return done;
  };
  const run = (): Promise<void> => {
    disarm();
    if (!waiting.length) return chain;
    const items = waiting;
    waiting = [];
    void queue(() => o.flush(items)); // a failure is logged by the chain
    return chain;
  };

  return {
    add(item) {
      waiting.push(item);
      if (armed) return;
      armed = true;
      timer = setTimer(() => {
        armed = false;
        timer = undefined;
        void run();
      }, o.delayMs);
    },
    flushNow: run,
    queue,
    clear() {
      disarm();
      waiting = [];
    },
    size: () => waiting.length,
  };
}
