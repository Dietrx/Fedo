import type { FeedItem, ScraperSink } from "@contracts";
import { emitPost } from "./media";

const SCAN_MS = 8;

/** Scope feed mutations to affected posts. Batch the initial scan and large insertions across frames. */
export function watchPosts(
  selector: string,
  extract: (post: HTMLElement) => FeedItem | null,
  attributeFilter: string[],
  sink: ScraperSink,
): () => void {
  if (!document.body) return () => {};
  const anchors = new Map<string, HTMLElement>();
  const entries = new Map<HTMLElement, string>();
  const jobs = new Set<Generator<void>>();
  let scheduled = false;
  let stopped = false;

  function inspect(post: HTMLElement) {
    if (!post.isConnected || entries.has(post)) return;
    let item: FeedItem | null;
    try {
      item = extract(post);
    } catch {
      // Experimental layouts can change between insertion and extraction.
      return;
    }
    if (!item) return;
    entries.set(post, item.id);
    anchors.set(item.id, post);
    emitPost(sink, item, post);
  }

  function* scan(root: Element): Generator<void> {
    if (root.matches(selector)) inspect(root as HTMLElement);
    for (const post of root.querySelectorAll<HTMLElement>(selector)) {
      inspect(post);
      yield;
    }
  }

  function* apply(records: MutationRecord[]): Generator<void> {
    let removed = false;
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement;
      const post = target?.closest<HTMLElement>(selector);
      if (post) inspect(post);
      else if (record.type === "attributes" && target?.isConnected) yield* scan(target);
      else {
        for (const node of record.addedNodes) {
          if (node.nodeType === 1 && node.isConnected) yield* scan(node as Element);
          yield;
        }
      }
      removed ||= record.removedNodes.length > 0;
      yield;
    }
    if (!removed) return;
    for (const [post, id] of entries) {
      if (!post.isConnected) {
        entries.delete(post);
        if (anchors.get(id) === post) {
          anchors.delete(id);
          sink.onItemRemoved?.(id);
        }
      }
      yield;
    }
  }

  function schedule() {
    if (scheduled || stopped) return;
    scheduled = true;
    requestAnimationFrame(drain);
  }

  function drain() {
    scheduled = false;
    if (stopped) return;
    const deadline = performance.now() + SCAN_MS;
    for (const job of jobs) {
      while (performance.now() < deadline) {
        if (!job.next().done) continue;
        jobs.delete(job);
        break;
      }
      if (jobs.has(job)) break;
    }
    if (jobs.size) schedule();
  }

  const observer = new MutationObserver((records) => {
    jobs.add(apply(records));
    schedule();
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributeFilter });
  jobs.add(scan(document.body));
  drain();
  return () => {
    stopped = true;
    observer.disconnect();
    jobs.clear();
  };
}
