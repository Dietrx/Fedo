/**
 * Exactly one transcript job at a time — the video the user is watching. Switching videos aborts the old job
 * (no chunk of a left-behind video reaches the sink), and caption files are prefetched as soon as an item is
 * known so `FeedItem.captions` can be filled before the user even reaches the video.
 */
import type { ScraperSink } from "@contracts";
import { cuesToText, fetchCaptions, paceCues, type Cue } from "./captions";
import { sttAvailable, transcribeFromUrl } from "./stt";

export interface TranscriptTarget {
  itemId: string;
  video: HTMLVideoElement;
  /** WebVTT URL variants, tried in order. */
  captionUrls?: string[];
  /** direct media URL (mp4) for the STT fallback */
  mediaUrl?: string;
  language?: string;
}

export interface TranscriptController {
  /** Start loading the caption file for an item that will probably be watched soon. */
  prefetch(itemId: string, captionUrls: string[]): void;
  /** Full caption text if the file already arrived — for `FeedItem.captions` at `onItem` time. */
  captionsNow(itemId: string): string | undefined;
  /** Make this item the (only) live transcript job. An aborted job can be retried. */
  setActive(target: TranscriptTarget): void;
  stop(): void;
}

export function createTranscriptController(sink: ScraperSink, opts: { sttEndpoint?: string; log?: (...a: unknown[]) => void } = {}): TranscriptController {
  const log = opts.log ?? (() => {});
  const networkAllowed = () => sink.networkAllowed?.() !== false;
  const pending = new Map<string, Promise<Cue[] | undefined>>();
  const ready = new Map<string, Cue[]>();
  let current: { itemId: string; abort: AbortController; stopPace?: () => void } | undefined;

  async function requestCaptions(urls: string[]): Promise<Cue[] | undefined> {
    let lastError: unknown = new Error("captions: no url");
    for (const url of urls) {
      // Consent can change while a CDN request is in flight, before trying its next variant.
      if (!networkAllowed()) return;
      try {
        return await fetchCaptions(url);
      } catch (e) {
        lastError = e;
      }
    }
    throw lastError;
  }

  const load = (itemId: string, urls: string[]): Promise<Cue[] | undefined> | undefined => {
    if (!networkAllowed()) return;
    let p = pending.get(itemId);
    if (!p) {
      p = requestCaptions(urls)
        .then((cues) => {
          // A denied variant is a deferred load, so a later permitted call can retry it.
          if (cues === undefined) pending.delete(itemId);
          else ready.set(itemId, cues);
          return cues;
        })
        .catch((e) => {
          log("captions failed", itemId, String(e));
          return [];
        });
      pending.set(itemId, p);
    }
    return p;
  };

  const stop = () => {
    if (!current) return;
    current.abort.abort();
    current.stopPace?.();
    current = undefined;
  };

  return {
    prefetch(itemId, captionUrls) {
      void load(itemId, captionUrls);
    },
    captionsNow(itemId) {
      const cues = ready.get(itemId);
      return cues?.length ? cuesToText(cues) : undefined;
    },
    setActive(target) {
      if (current?.itemId === target.itemId && !current.abort.signal.aborted) return;
      stop();
      if (!sink.onTranscript) return;
      const abort = new AbortController();
      const job = { itemId: target.itemId, abort, stopPace: undefined as (() => void) | undefined };
      current = job;
      // The source names the path that produced the text, including when a failed caption track falls back to STT.
      const emit = (text: string, t: number, source: "captions" | "stt") => {
        if (abort.signal.aborted || !text) return;
        sink.onTranscript!({ itemId: target.itemId, text, isFinal: true, t, source });
      };

      if (target.captionUrls?.length) {
        const captions = load(target.itemId, target.captionUrls);
        if (!captions) {
          abort.abort();
          return;
        }
        void captions.then((cues) => {
          if (abort.signal.aborted || current !== job) return;
          if (cues === undefined) {
            abort.abort();
            return;
          }
          if (!cues.length) return startStt();
          job.stopPace = paceCues(cues, target.video, (c) => emit(c.text, c.t, "captions"));
        });
        return;
      }
      startStt();

      function sttAllowed() {
        if (abort.signal.aborted) return false;
        if (networkAllowed()) return true;
        abort.abort();
        return false;
      }

      function startStt() {
        const mediaUrl = target.mediaUrl;
        if (!mediaUrl || !sttAllowed()) return;
        void sttAvailable(opts.sttEndpoint, abort.signal).then((ok) => {
          if (!sttAllowed() || !ok) return;
          transcribeFromUrl(mediaUrl, {
            endpoint: opts.sttEndpoint,
            language: target.language && target.language !== "un" ? target.language : undefined,
            signal: abort.signal,
            networkAllowed: sttAllowed,
            onChunk: (c) => emit(c.text, c.t, "stt"),
          }).catch((e) => {
            if (sttAllowed()) log("stt failed", target.itemId, String(e));
          });
        });
      }
    },
    stop,
  };
}
