/**
 * GLUE — content script. Wires scraper → background (AI) → UI.
 * Keep this file thin. Logic belongs in scraper/, ai/ or ui/.
 */
import { DEFAULT_SETTINGS, featuresOf, type ScraperSink, type AudioChunk, type FactCheckRequest, type FeedItem, type OverlayState, type Platform, type Settings, type TranscriptChunk, type VideoFrames, type VideoProgress } from "@contracts";
import { send } from "@contracts/messages";
import { createScraper, detectPlatform } from "../../scraper";
import { createOverlay } from "../../ui";

interface Entry {
  item: FeedItem;
  anchor: HTMLElement;
  transcript: TranscriptChunk[];
  /** last state shown, so a settings change can re-render without re-analyzing */
  state?: OverlayState;
  /** analysis requests sent for this item; only the newest response may render (transcripts can overtake each other) */
  seq: number;
  /** videos only: how far the speech-to-text has come */
  progress?: VideoProgress;
  /** audio chunks waiting for / in transcription, so the ETA and the "done" moment are honest */
  pendingAudio: number;
  /** the scraper said "no more audio" (video ended, paused, scrolled away). A transcription that is still in flight must not reopen the video. */
  closed?: boolean;
  /** v0.3: AI-generated verdicts from video frames (the analyzer itself only sees pictures and posters) */
  mediaVerdicts?: import("@contracts").MediaVerdict[];
}

/** Frame verdicts (video) win over the analyzer's poster-based verdict for the same media index. */
function withMedia(entry: Entry, result: import("@contracts").AnalysisResult): import("@contracts").AnalysisResult {
  if (!entry.mediaVerdicts?.length) return result;
  const own = new Set(entry.mediaVerdicts.map((v) => v.mediaIndex));
  return { ...result, media: [...(result.media ?? []).filter((m) => !own.has(m.mediaIndex)), ...entry.mediaVerdicts] };
}

/** Roughly how long one chunk takes from capture to score — used for the countdown. */
const STT_LATENCY_MS = 6_000;

/** Flags the background sets before injecting this script on request (see background.ts → injectInto). */
type FedoWindow = Window & { __FEDO_LOADED__?: boolean };
const fw = window as FedoWindow;

/** Feeds that are switched on by a feature flag (X and TikTok are always on, as before v0.3). */
const FLAGGED: Partial<Record<Platform, "reddit" | "facebook" | "instagram">> = { reddit: "reddit", facebook: "facebook", instagram: "instagram" };

function main() {
  // The script can be injected twice (manifest + "Check this page"): the second copy does nothing.
  if (fw.__FEDO_LOADED__) return;
  fw.__FEDO_LOADED__ = true;

  // Registered synchronously, before the first await: the background sends right after injecting this script.
  // Actions wait in a queue until the settings are loaded, and are acknowledged once they really started.
  let controls: { selection(text: string): void; web(): boolean } | undefined;
  const queued: Array<() => void> = [];
  const whenReady = (fn: () => void) => (controls ? fn() : queued.push(fn));
  // Private channel from the background (never a DOM event: the page could read it).
  chrome.runtime.onMessage.addListener((msg: { type?: string; text?: string }, sender, sendResponse: (r: unknown) => void) => {
    if (sender.id !== chrome.runtime.id) return;
    if (msg?.type === "fedo/selection" && typeof msg.text === "string") {
      const text = msg.text;
      whenReady(() => {
        controls!.selection(text);
        sendResponse({ started: true });
      });
      return true;
    }
    if (msg?.type === "fedo/webPage") {
      whenReady(() => sendResponse({ started: controls!.web() }));
      return true;
    }
  });

  run((c) => {
    controls = c;
    for (const fn of queued.splice(0)) fn();
  }).catch((e) => console.error("[fedo]", e));
}

async function run(ready: (controls: { selection(text: string): void; web(): boolean }) => void) {
  // A change while the first read is on its way (e.g. the user picks Local right now) must not be lost: catch it here,
  // the real listener below takes over in the same tick as the read returns.
  let early: Settings | undefined;
  const earlyListener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === "local" && changes.settings) early = { ...DEFAULT_SETTINGS, ...(changes.settings.newValue as Partial<Settings>) };
  };
  chrome.storage.onChanged.addListener(earlyListener);
  let settings: Settings = { ...DEFAULT_SETTINGS, ...(await send({ type: "fedo/getSettings" })) };
  chrome.storage.onChanged.removeListener(earlyListener);
  if (early) settings = early;
  const feed = detectPlatform(location.hostname);
  const flag = feed ? FLAGGED[feed] : undefined;
  /** set by "Check this page": the user asked for this one page */
  let webRequested = false;
  // A feed whose flag is off behaves like any other website: nothing runs (no Buddy, no observer) unless asked for.
  // Fedo switched off: nothing runs at all; switching it on starts the scraper, which picks up the posts in view.
  const desired = (): Platform | null => (!settings.enabled ? null : feed && (!flag || featuresOf(settings)[flag]) ? feed : webRequested ? "web" : null);

  const overlayOptions = () => ({
    minScore: settings.minScore,
    calmMode: settings.calmMode,
    features: featuresOf(settings),
    cloud: (settings.mode ?? "local") === "cloud",
    actions: { factCheck: (req: FactCheckRequest) => send({ type: "fedo/factCheck", req }) },
  });
  // Created on first use only: an inactive page gets no Buddy.
  let overlay: ReturnType<typeof createOverlay> | undefined;
  const ui = () => (overlay ??= createOverlay(overlayOptions()));
  const items = new Map<string, Entry>();

  // Text the user marked on the page + "Check with Fedo" in the context menu.
  const checkSelection = (text: string) => {
    const claim = text.trim().replace(/\s+/g, " ");
    // The paragraph around the marked text tells the checker WHAT "it doubled" refers to (and keys the cache by it).
    const node = document.getSelection()?.anchorNode;
    const block = (node instanceof Element ? node : node?.parentElement)?.closest("article, p, li, blockquote, td, section, div");
    const context = (block?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 1000) || undefined;
    // no `lang`: the overlay fills in the reader's Fedo language, so the answer comes back in the language of the UI
    if (claim) ui().showFactCheck?.({ claim, url: location.href, context: context && context !== claim ? context : undefined });
  };

  function show(entry: Entry, state: OverlayState) {
    entry.state = state.status === "error" || !entry.progress ? state : { ...state, progress: entry.progress };
    // only items of the running scraper: a late answer for a feed that was just switched off must not bring the Buddy back
    if (settings.enabled && items.get(entry.item.id) === entry) ui().render(entry.item.id, entry.anchor, entry.state);
  }

  /** Re-render the current state (e.g. progress changed, analysis unchanged). */
  function refresh(entry: Entry) {
    show(entry, entry.state ?? { status: "pending" });
  }

  function setProgress(entry: Entry, patch: Partial<VideoProgress>) {
    entry.progress = { phase: "listening", coveredSec: 0, ...entry.progress, ...patch };
    refresh(entry);
  }

  /** Video over: close the transcript (no more LIVE) and score it one last time. */
  function finish(entry: Entry, atSec: number) {
    entry.closed = true;
    for (const c of entry.transcript) c.isFinal = true;
    setProgress(entry, { phase: "done", coveredSec: atSec, etaAt: undefined });
    if (entry.transcript.length) analyze(entry);
  }

  function analyze(entry: Entry) {
    const seq = ++entry.seq;
    const input = entry.transcript.length ? { kind: "transcript" as const, item: entry.item, transcript: entry.transcript } : { kind: "post" as const, item: entry.item };
    send({ type: "fedo/analyze", input })
      .then((result) => seq === entry.seq && show(entry, { status: "done", result: withMedia(entry, result) }))
      .catch((e) => seq === entry.seq && !entry.transcript.length && show(entry, { status: "error", message: String(e) }));
  }

  // Popup changes apply live: no tab reload needed. Registered on every page, also inactive ones, so switching a
  // feed (Reddit, Facebook, Instagram) on or off starts or stops it right away.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.settings) return;
    const next: Settings = { ...DEFAULT_SETTINGS, ...(changes.settings.newValue as Partial<Settings>) };
    const wasEnabled = settings.enabled;
    settings = next;
    if (overlay) {
      overlay.clear();
      overlay = undefined;
    }
    sync();
    if (!settings.enabled) return;
    for (const entry of items.values()) {
      if (!entry.state || (!wasEnabled && entry.state.status === "pending")) {
        show(entry, { status: "pending" });
        analyze(entry);
      } else {
        ui().render(entry.item.id, entry.anchor, entry.state);
      }
    }
  });

  const sink: ScraperSink = {
    // Local mode / switched off: the scraper fetches nothing of its own (captions, media, local speech-to-text).
    networkAllowed: () => settings.enabled && (settings.mode ?? "local") === "cloud",

    onAudioUnavailable(itemId) {
      const entry = items.get(itemId);
      if (entry && settings.enabled && !entry.progress) setProgress(entry, { phase: "unavailable", reason: "browser" });
    },

    onItem(item, anchor) {
      const entry: Entry = { item, anchor, transcript: [], seq: 0, pendingAudio: 0 };
      items.set(item.id, entry);
      if (!settings.enabled) return; // remembered; analyzed as soon as the user switches Fedo on
      show(entry, { status: "pending" });
      analyze(entry);
    },

    onTranscript(chunk) {
      const entry = items.get(chunk.itemId);
      if (!entry) return;
      // replace the trailing non-final chunk, append otherwise
      if (entry.transcript.at(-1)?.isFinal === false) entry.transcript.pop();
      entry.transcript.push(chunk);
      if (settings.enabled) analyze(entry); // errors keep the last good result on screen (see analyze)
    },

    // Captured video audio → speech-to-text in the background → the transcript pipeline (timeline, LIVE, throttled scoring).
    async onAudio(chunk: AudioChunk) {
      const entry = items.get(chunk.itemId);
      if (!entry || !settings.enabled) return;
      if (entry.progress?.phase === "unavailable") return;
      const duration = chunk.durationSec ?? entry.progress?.durationSec;
      if (!chunk.audio) {
        // Silent first chunk while the player is muted → tell the user instead of pretending.
        if (!chunk.ended && entry.progress?.coveredSec === undefined) setProgress(entry, { phase: "muted", coveredSec: 0, durationSec: duration });
        else if (chunk.ended) finish(entry, chunk.t1);
        return;
      }
      // Audio again with nothing in flight = the user pressed play again → a new listening session.
      if (entry.closed && entry.pendingAudio === 0) entry.closed = false;
      entry.pendingAudio++;
      const remainingSec = duration ? Math.max(0, duration - chunk.t1) : 0;
      setProgress(entry, {
        phase: "transcribing",
        durationSec: duration,
        // Without a known duration there is nothing to count down to: the old value hit 0 after 6 s ("finishing…") mid-video.
        etaAt: duration ? Date.now() + remainingSec * 1000 + STT_LATENCY_MS : undefined,
      });
      try {
        const res = await send({ type: "fedo/transcribe", chunk });
        if (!res.configured) {
          setProgress(entry, { phase: "unavailable" });
          return;
        }
        // Everything before this chunk is final now; the newest sentence stays "open" while the video plays,
        // so the AI keeps the LIVE badge until the last chunk arrives.
        for (const c of entry.transcript) c.isFinal = true;
        const chunks: TranscriptChunk[] = res.segments.map((seg, i) => ({
          itemId: chunk.itemId,
          text: seg.text,
          isFinal: chunk.ended || entry.closed === true || i < res.segments.length - 1,
          t: seg.t,
          source: "stt",
        }));
        entry.transcript.push(...chunks);
        entry.pendingAudio--;
        const over = (chunk.ended || entry.closed === true) && !entry.pendingAudio;
        setProgress(entry, { phase: over ? "done" : "listening", coveredSec: chunk.t1, durationSec: duration, etaAt: over ? undefined : entry.progress?.etaAt });
        if (chunks.length) analyze(entry);
        else if (chunk.ended) finish(entry, chunk.t1);
      } catch (e) {
        entry.pendingAudio--;
        console.warn("[fedo] transcription failed", e);
        setProgress(entry, { phase: (chunk.ended || entry.closed === true) && !entry.pendingAudio ? "done" : "listening" });
      }
    },

    // v0.3: still frames of a playing video → AI-generated check in the background → merged into the result.
    onFrames(frames: VideoFrames) {
      const entry = items.get(frames.itemId);
      if (!entry || !settings.enabled || !featuresOf(settings).mediaCheck) return;
      send({ type: "fedo/checkFrames", frames, item: entry.item })
        .then((verdict) => {
          entry.mediaVerdicts = [...(entry.mediaVerdicts ?? []).filter((v) => v.mediaIndex !== verdict.mediaIndex), verdict];
          if (entry.state?.status === "done") show(entry, { ...entry.state, result: withMedia(entry, entry.state.result) });
        })
        .catch((e) => console.warn("[fedo] frame check failed", e));
    },

    onItemRemoved(itemId) {
      items.delete(itemId);
      overlay?.remove(itemId);
    },
  };

  let platform: Platform | null = null;
  let stopScraper: (() => void) | undefined;
  /** Start, stop or switch the scraper to match the settings. Switching drops the old items and their hints. */
  function sync() {
    const want = desired();
    if (want === platform) return;
    stopScraper?.();
    stopScraper = undefined;
    for (const id of items.keys()) overlay?.remove(id);
    items.clear();
    platform = want;
    if (!platform) return;
    ui();
    stopScraper = createScraper(platform).start(sink);
  }
  sync();

  ready({
    selection: checkSelection,
    web() {
      webRequested = true;
      sync();
      return platform !== null;
    },
  });
}

main();
