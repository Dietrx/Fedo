/**
 * GLUE — content script. Wires scraper → background (AI) → UI.
 * Keep this file thin. Logic belongs in scraper/, ai/ or ui/.
 */
import { DEFAULT_SETTINGS, ESTIMATE_BADGE_DEFAULT, UI_PREFS_KEY, featuresOf, filtersOf, mediaTier, type AnalysisResult, type ScraperSink, type AudioChunk, type FactCheckRequest, type FeedItem, type FilterHit, type FilterPrefs, type LinkVerdict, type MediaVerdict, type OverlayState, type PageCounts, type PageStatus, type PictureBytes, type Platform, type Settings, type TranscriptChunk, type VideoFrames, type VideoProgress } from "@contracts";
import { send } from "@contracts/messages";
// A pure leaf module (rules only). NEVER import "../../ai" here: it would bundle the whole AI path into the page script.
import { linkVerdictOf } from "../../ai/links";
// The same kind of leaf (imports only @contracts and ai/topics.ts): the content-filter categories an item's own words match.
import { localFilterHits } from "../../ai/content-filter";
// The same kind of leaf (imports only @contracts): the order of the picture tiers.
import { mergeVerdicts } from "../../ai/media-rank";
// And one more (imports only @contracts types): what a page itself says about a picture, known before any result.
import { statedVerdicts } from "../../ai/stated";
import { createScraper, detectPlatform, isNewsHost } from "../../scraper";
import { createOverlay } from "../../ui";
import { AUTOMATIC_PICTURE_LOOKS, PICTURE_RETRY_MS, automaticVideoUploads, estimateBadgeOf, isSecondLook, pictureRequest, picturesForFold, retryPicture, tierBeforeResult, wantsPicture } from "./picture-gate";
import { startPictureHand } from "./picture-hand";
import { createPageCheck, pageKeyOf, planRun } from "./page-check";
import { askAgainInMode, askAgainVia, createPostMemory, foldMedia, lookUnanswered, metaOf, onDetached, onRemount, retryOnRemount, transcriptOpen, withVerdict } from "./post-memory";
import { afterLangChange, readerLang } from "./reader-lang";
import { SEEN_DWELL_MS, SEEN_MARGIN, createSeenGate, startPlan, stillWanted } from "./seen-gate";
import { AHEAD_DWELL_MS, AHEAD_MARGIN, aheadWanted, coversEarly, createReaderGate, sameFilters } from "./filter-gate";
import { closeSpeech, createLimitDay, isFinalReason, newNextResult, nextProgress, nextResult, noteAfterText, onLimitDay, pieceRefused, withNextAt, type NextEvent, type NextResult, type VideoEvent } from "./video-reason";
import { finalPass, pieceArrived, pieceSettled } from "./whole-audio";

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
  /** the analyzer's result exactly as it came from `fedo/analyze`; what is shown is always folded from THIS (post-memory.ts `foldMedia`) */
  raw?: AnalysisResult;
  /** the mode `raw` was asked in (true = Cloud): a result of the other mode is not shown again on a re-mount */
  rawCloud?: boolean;
  /** v0.3: AI-generated verdicts from video frames (the analyzer itself only sees pictures and posters); one per media index */
  frameVerdicts?: MediaVerdict[];
  /** Contra: verdicts of the single-picture check; one per media index */
  pictureVerdicts?: MediaVerdict[];
  /** the final pass over the whole audio (whole-audio.ts): pieces with audio that arrived so far */
  audioPieces?: number;
  /** …and a whole session's text that waits until the last pieces are transcribed */
  wholeWaiting?: () => void;
  /** Contra: the link pattern found in the item alone (ai/links.ts, instant), shown while the analysis is still on its way */
  link?: LinkVerdict;
  /** Contra: the content-filter categories found in the item alone (ai/content-filter.ts, instant), shown while the analysis is still on its way */
  filter?: FilterHit[];
  /** Contra: failed transcriptions in a row (two = the video note says so) */
  sttFails?: number;
  /** videos only: what the countdown "next result in …" rests on (video-reason.ts NextResult); gone when the video is over */
  next?: NextResult;
  /** Contra: media indexes the scraper was told to fetch for the single-picture check (each once, four per item) */
  picturesAsked?: Set<number>;
  /** …and those whose check came back without an answer and was sent a second time (once per picture) */
  picturesRetried?: Set<number>;
  /** …and those asked for as the SECOND look at a one-look estimate (feeds only): their check is sent with `confirm` */
  secondLooks?: Set<number>;
  /** a stand-in result (cloud request failed, or the picture look gave no answer) was asked once more on a re-mount: never again */
  retried?: boolean;
}

/**
 * The analyzer's own result with the later verdicts (video stills, single pictures) folded in, in tier order: a later
 * "no signs" never erases a platform label or a statement. Always from `raw`, never from a result that was folded before.
 */
function folded(raw: AnalysisResult, entry: Entry): AnalysisResult {
  // On a feed a single-picture estimate agrees with the analyzer's estimate only when it came from the confirm look (picture-gate.ts).
  const pictures = picturesForFold(entry.item.platform, raw.media, entry.pictureVerdicts, entry.secondLooks);
  return foldMedia(raw, { frames: entry.frameVerdicts, pictures }, mergeVerdicts);
}

/** The sweep for posts whose element left the page runs at most this often (no timer: it rides on `onItem`). */
const SWEEP_EVERY_MS = 5_000;

/** Roughly how long one chunk takes from capture to score — used for the countdown. */
const STT_LATENCY_MS = 6_000;

/**
 * How long the scraper records before it hands over the FIRST piece of a listening session: scraper/video.ts
 * FIRST_CHUNK_MS = 4 s (a piece can end earlier in a pause, from 2.5 s on; later pieces run up to 8 s). With
 * STT_LATENCY_MS this is the first "next result in …" countdown; after the first piece its real length is used.
 */
const FIRST_PIECE_MS = 4_000;

/** Flags the background sets before injecting this script on request (see background.ts → injectInto). */
type FedoWindow = Window & { __FEDO_LOADED__?: boolean };
const fw = window as FedoWindow;

/** Feeds that are switched on by a feature flag (X and TikTok are always on, as before v0.3). */
const FLAGGED: Partial<Record<Platform, "reddit" | "facebook" | "instagram">> = { reddit: "reddit", facebook: "facebook", instagram: "instagram" };

/** Answer to the popup's `fedo/pageStatus`. Until the settings are loaded nothing runs here; `run()` replaces it. */
let pageStatus: () => PageStatus = () => ({ platform: null, auto: false, analysed: 0, withSignals: 0, pending: 0 });

/**
 * Contra: the local day on which the background answered that the day's ceiling for speech-to-text is reached
 * (`TranscriptionResult.limit`). While it is still that day this page sends no further video audio: the answer would be
 * the same. The next local day it asks again (video-reason.ts).
 */
const speechLimit = createLimitDay();

function main() {
  // The script can be injected twice (manifest + "Check this page"): the second copy does nothing.
  if (fw.__FEDO_LOADED__) return;
  fw.__FEDO_LOADED__ = true;

  // Registered synchronously, before the first await: the background sends right after injecting this script.
  // Actions wait in a queue until the settings are loaded, and are acknowledged once they really started.
  let controls: { selection(text: string): void; web(): boolean; picture(src: string): boolean } | undefined;
  const queued: Array<() => void> = [];
  const whenReady = (fn: () => void) => (controls ? fn() : queued.push(fn));
  // Private channel from the background (never a DOM event: the page could read it).
  chrome.runtime.onMessage.addListener((msg: { type?: string; text?: string; src?: string }, sender, sendResponse: (r: unknown) => void) => {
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
    if (msg?.type === "fedo/pictureAt" && typeof msg.src === "string") { const src = msg.src; whenReady(() => sendResponse({ started: controls!.picture(src) })); return true; }
    // The popup's live line, about once a second: answered at once, also before the settings are loaded.
    if (msg?.type === "fedo/pageStatus") sendResponse(pageStatus());
  });

  run((c) => {
    controls = c;
    for (const fn of queued.splice(0)) fn();
  }).catch((e) => console.error("[fedo]", e));
}

async function run(ready: (controls: { selection(text: string): void; web(): boolean; picture(src: string): boolean }) => void) {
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
  /** a built-in news site: the page check starts by itself there (feature `newsSites`), no click needed */
  const news = isNewsHost(location.hostname);
  const newsAuto = () => news && featuresOf(settings).newsSites !== false;
  const cloud = () => (settings.mode ?? "local") === "cloud";
  /** set by "Check this page": the user asked for this one page */
  let webRequested = false;
  // A feed whose flag is off behaves like any other website: nothing runs (no Buddy, no observer) unless asked for.
  // Fedo switched off: nothing runs at all; switching it on starts the scraper, which picks up the posts in view.
  // "Check this page" stays as it is for every other site.
  const desired = (): Platform | null => (!settings.enabled ? null : feed && (!flag || featuresOf(settings)[flag]) ? feed : webRequested || newsAuto() ? "web" : null);

  /** what can change while an overlay lives (`OverlayRenderer.configure`) */
  const liveOptions = () => ({ minScore: settings.minScore, calmMode: settings.calmMode, features: featuresOf(settings), cloud: cloud() });
  const overlayOptions = () => ({ ...liveOptions(), actions: { factCheck: (req: FactCheckRequest) => send({ type: "fedo/factCheck", req }) } });
  // Created on first use only: an inactive page gets no Buddy.
  let overlay: ReturnType<typeof createOverlay> | undefined;
  const ui = () => (overlay ??= createOverlay(overlayOptions()));
  const items = new Map<string, Entry>();
  /** The reader's content-filter switches (the dashboard card), kept current by the two prefs readers below. */
  let filters: FilterPrefs = {};
  /** the platform of the post that is being put into the gate (set in start(), read by the gate's choice below) */
  let gatePlatform: Platform | null = null;
  /**
   * Cloud mode: posts that wait until the reader stops at them (seen-gate.ts); `start` below decides who waits.
   * While a cloud-only filter category is on (Cloud mode, X), waiting posts are asked for about two screens ahead, so their
   * cover can be there in time; otherwise exactly the gate as before (filter-gate.ts).
   */
  const seen = createReaderGate(createSeenGate({ dwellMs: SEEN_DWELL_MS, rootMargin: SEEN_MARGIN }), createSeenGate({ dwellMs: AHEAD_DWELL_MS, rootMargin: AHEAD_MARGIN }), () => aheadWanted(filters, cloud(), gatePlatform));
  /** finished posts whose element left the page (X recycles list rows): a re-mount shows them again without a request */
  const memory = createPostMemory<Entry>();
  /** "Check this page" as a run with a deadline (page-check.ts). A run belongs to the page it was started on (`pageKeyOf`). */
  const pageCheck = createPageCheck({
    now: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    read: (id) => {
      const e = items.get(id) ?? memory.peek(id);
      if (!e) return undefined;
      const s = e.state;
      return { status: s?.status, seq: e.seq, result: s?.status === "done" ? s.result : undefined, kind: e.item.kind, listening: e.progress?.phase === "listening" || e.progress?.phase === "transcribing" };
    },
    start: (id) => {
      const e = items.get(id);
      if (e) start(e, true);
    },
    minScore: () => settings.minScore,
  });
  let sweptAt = 0;
  /** The reader's switch "AI? badge on pictures (experimental)": only then an estimate gets a second look (picture-gate.ts). */
  let estimateBadge: boolean = ESTIMATE_BADGE_DEFAULT;
  let prefsSeen = false;
  chrome.storage.local
    .get(UI_PREFS_KEY)
    .then((got) => {
      // a change that arrived while this read was on its way is newer
      if (!prefsSeen) {
        estimateBadge = estimateBadgeOf(got[UI_PREFS_KEY]);
        filtersChanged(filtersOf(got[UI_PREFS_KEY]));
      }
    })
    .catch((e) => console.debug("[fedo] ui preferences not readable, estimate switch stays at its default", e));

  /** The entry's result was made in the other mode (Local / Cloud) than the one that is on now. */
  const otherMode = (entry: Entry) => entry.rawCloud !== undefined && entry.rawCloud !== cloud();

  /**
   * The entry a scraper event is for. UNVERIFIED: whether a page ever detaches a post's element and attaches THE SAME
   * element again. The scraper does not report the post a second time then, and its entry would sit in the memory while
   * the element is back in the page. So an entry of the memory whose element is in the page again goes on here.
   */
  function entryOf(itemId: string): Entry | undefined {
    const live = items.get(itemId);
    if (live || !memory.peek(itemId)?.anchor.isConnected) return live;
    const back = memory.take(itemId)!;
    items.set(itemId, back);
    console.debug("[fedo] same element back in the page", itemId);
    return back;
  }

  const forgetMemory = () => {
    for (const id of memory.clear()) overlay?.remove(id);
  };

  /**
   * An entry whose element is no longer in the page (post-memory.ts decides). Returns how many ids were forgotten.
   * "keep": the ui keeps its record (it takes the boxes of a detached element out of the layer by itself) and is only
   * told about the ids that fall out of the memory.
   */
  function detached(itemId: string, entry: Entry, inFlight: boolean): number {
    // Reported as removed while its element is still in the page (an id that was replaced on the same element): as before.
    const decision = entry.anchor.isConnected ? "forget" : onDetached(entry.state, { transcriptOpen: transcriptOpen(entry), inFlight });
    if (decision === "leave") return 0;
    items.delete(itemId);
    seen.drop(itemId);
    // a result of the other mode (the reader switched while the post was on the page) is not worth remembering
    if (decision === "forget" || otherMode(entry)) {
      overlay?.remove(itemId);
      return 1;
    }
    const gone = memory.put(itemId, entry);
    for (const old of gone) overlay?.remove(old);
    return gone.length;
  }

  /** Bounds memory where no scraper reports removed posts (X, news pages): entries whose element left the page. */
  function sweep() {
    const now = Date.now();
    if (now - sweptAt < SWEEP_EVERY_MS) return;
    sweptAt = now;
    let forgot = 0;
    for (const [id, entry] of [...items]) {
      if (!entry.anchor.isConnected) forgot += detached(id, entry, entry.seq > 0 && entry.state?.status === "pending");
    }
    if (forgot) console.debug("[fedo] forgot", forgot, "posts");
  }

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

  /**
   * The state of an item whose analysis is on its way: the early link verdict and the early content-filter hits travel with it.
   * The hits go also when they are empty: the item was read again (X can report a post twice) and an older hit must not stay.
   */
  const pending = (entry: Entry): OverlayState => ({ status: "pending", ...(entry.link ? { link: entry.link } : {}), ...(entry.filter ? { filter: entry.filter } : {}) });

  function show(entry: Entry, state: OverlayState) {
    if (state.status === "error") entry.state = state;
    else {
      // What the scraper knows about the item travels with every state: the ui need not guess the author from the page.
      const meta = metaOf(entry.item);
      // The countdown to the next result travels with the note while the video is listened to, and never otherwise.
      if (entry.progress) entry.state = { ...state, meta, progress: withNextAt(entry.progress, entry.next, STT_LATENCY_MS) };
      else {
        // no progress any more (e.g. "Local mode" cleared after the switch to Cloud): the old note must not stay in the state
        const { progress: _gone, ...rest } = state;
        entry.state = { ...rest, meta };
      }
    }
    // only items of the running scraper: a late answer for a feed that was just switched off must not bring the Buddy back
    if (settings.enabled && items.get(entry.item.id) === entry) ui().render(entry.item.id, entry.anchor, entry.state);
    pageCheck.poke(); // a run of "Check this page" ends as soon as its last post is final
  }

  /** Re-render the current state (e.g. progress changed, analysis unchanged). */
  function refresh(entry: Entry) {
    show(entry, entry.state ?? pending(entry));
  }

  /**
   * A post to analyse. Local mode: at once, as always (the answer is instant and free). Cloud mode on a feed: only once the
   * reader stops at it, so the post read now does not queue behind posts flicked past, and nobody pays for those. The rules
   * are in seen-gate.ts. "Check this page" starts the posts of its run at once (force).
   */
  function start(entry: Entry, force = false) {
    const id = entry.item.id;
    // `force`: the reader pressed "Check this page" and this post is in the run (page-check.ts): it does not wait for the reader
    const plan = force ? "now" : startPlan({ cloud: cloud(), platform: entry.item.platform, link: !!entry.link || coversEarly(entry.filter, filters, entry.item.platform) });
    if (plan === "now") {
      seen.drop(id);
      show(entry, pending(entry));
      return analyze(entry);
    }
    if (plan === "wait-shown") show(entry, pending(entry)); // a scam cover must not wait, nor the cover of the reader's content filter
    const seqAt = entry.seq;
    gatePlatform = entry.item.platform;
    seen.wait(id, entry.anchor, () => {
      if (!stillWanted({ enabled: settings.enabled, current: items.get(id) === entry, seqAt, seqNow: entry.seq })) return;
      show(entry, pending(entry));
      analyze(entry);
    });
  }

  /** A video event (scraper notice, speech-to-text answer, mode change) → the video note. The rules live in video-reason.ts. */
  function apply(entry: Entry, ev: VideoEvent) {
    if (!settings.enabled) return;
    const next = nextProgress(entry.progress, ev);
    if (next === "keep") return;
    entry.progress = next;
    refresh(entry);
  }

  function setProgress(entry: Entry, patch: Partial<VideoProgress>) {
    entry.progress = { phase: "listening", coveredSec: 0, ...entry.progress, ...patch };
    refresh(entry);
  }

  /** What the countdown "next result in …" rests on: told before the note changes, so the same render shows both. */
  const countdown = (entry: Entry, ev: NextEvent) => nextResult((entry.next ??= newNextResult()), ev);

  /**
   * The day's ceiling for speech-to-text is reached: the video note says so. What was heard before stays on screen and
   * gets final: a spoken sentence that was still open is closed and scored once more (no LIVE while nothing follows).
   */
  function limitReached(entry: Entry) {
    apply(entry, { type: "stt-limit" });
    if (closeSpeech(entry.transcript)) analyze(entry);
  }
  /** What the limit makes of a scraper notice on this page today (video-reason.ts onLimitDay). */
  const limitSays = (notice: Parameters<typeof onLimitDay>[0]) => onLimitDay(notice, { active: speechLimit.active(), cloud: cloud() });

  /** Video over: close the transcript (no more LIVE) and score it one last time. */
  function finish(entry: Entry, atSec: number) {
    entry.closed = true;
    entry.next = undefined; // no next result: a new listening session starts its countdown anew
    const wasOpen = entry.transcript.some((c) => c.isFinal === false);
    for (const c of entry.transcript) c.isFinal = true;
    if (isFinalReason(entry.progress)) return;
    if (entry.transcript.length) {
      // The day's speech limit ended the listening before the video did: its note stays ("whole video analyzed" would not
      // be true), and the text is scored again only if a sentence was still open.
      if (entry.progress?.phase === "unavailable" && entry.progress.reason === "limit") {
        if (wasOpen) analyze(entry);
        return;
      }
      setProgress(entry, { phase: "done", coveredSec: atSec, etaAt: undefined, reason: undefined });
      analyze(entry);
      return;
    }
    // Nothing was heard. A muted player keeps its note (un-muting can still change that), and so does a video that
    // could not be listened to for a named reason; otherwise it ended without anything audible.
    if (entry.progress?.phase === "muted" || entry.progress?.phase === "unavailable") return;
    setProgress(entry, { phase: "done", coveredSec: atSec, etaAt: undefined, reason: "silent" });
  }

  /** `keep`: a finished result is on screen and stays there if this request fails (the one more try on a re-mount). */
  function analyze(entry: Entry, keep = false) {
    const seq = ++entry.seq;
    const askedInCloud = cloud();
    const input = entry.transcript.length ? { kind: "transcript" as const, item: entry.item, transcript: entry.transcript } : { kind: "post" as const, item: entry.item };
    send({ type: "fedo/analyze", input })
      .then((result) => {
        if (seq !== entry.seq) return;
        // The reader switched Local / Cloud while this was on its way: its answer is of the old mode. Not shown; asked once more
        // in the mode that is on now (a new seq, the new mode, so that answer is shown); in Cloud mode through the reader gate
        // (`start`). The rules are in post-memory.ts.
        if (askAgainInMode({ askedInCloud, cloudNow: cloud(), enabled: settings.enabled, current: items.get(entry.item.id) === entry })) {
          return askAgainVia({ cloudNow: cloud(), listening: entry.transcript.length > 0 }) === "start" ? start(entry) : analyze(entry, keep);
        }
        entry.raw = result;
        entry.rawCloud = askedInCloud;
        // a listened video: the text of every answered piece is in this result, the countdown moves on to the next piece
        if (entry.next) nextResult(entry.next, { type: "shown" });
        show(entry, { status: "done", result: folded(result, entry) });
      })
      .catch((e) => seq === entry.seq && !entry.transcript.length && !keep && show(entry, { status: "error", message: String(e) }));
  }

  // Popup changes apply live: no tab reload needed. Registered on every page, also inactive ones, so switching a
  // feed (Reddit, Facebook, Instagram) on or off starts or stops it right away.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.settings) settingsChanged({ ...DEFAULT_SETTINGS, ...(changes.settings.newValue as Partial<Settings>) });
    if (changes[UI_PREFS_KEY]) {
      prefsSeen = true;
      estimateBadge = estimateBadgeOf(changes[UI_PREFS_KEY].newValue);
      filtersChanged(filtersOf(changes[UI_PREFS_KEY].newValue));
      languageChanged(changes[UI_PREFS_KEY].oldValue, changes[UI_PREFS_KEY].newValue);
    }
  });

  function settingsChanged(next: Settings) {
    const wasEnabled = settings.enabled;
    const wasCloud = cloud();
    settings = next;
    // Remembered results belong to the mode they were made in, and nothing is remembered while Contra is switched off.
    if (!settings.enabled || cloud() !== wasCloud) forgetMemory();
    // The living overlay takes the new settings in place: nothing is destroyed and rebuilt, so nothing is counted twice
    // and open panels survive. Only an overlay without `configure` (older ui) is cleared and rebuilt as before.
    let configured = false;
    if (overlay) {
      if (settings.enabled && overlay.configure) {
        overlay.configure(liveOptions());
        configured = true;
      } else {
        overlay.clear();
        overlay = undefined;
      }
    }
    const ran = platform;
    sync();
    // A feed that was just switched off behaves like any other website again: no Buddy stays behind.
    if (overlay && ran && !platform) {
      overlay.clear();
      overlay = undefined;
    }
    if (!settings.enabled) return;
    // A video first played in Local mode said "Local mode" for good: the switch to Cloud takes that note away.
    if (cloud()) for (const entry of items.values()) apply(entry, { type: "mode-cloud" });
    for (const entry of items.values()) {
      // `seq === 0`: never asked. An entry the scraper reported a moment ago (sync() above started it again) and that
      // onItem already asked for has seq 1; asking once more here sent every post in view twice after switching on.
      // A never-asked entry is a post that waits for the reader in Cloud mode: start() lets it wait again (no request),
      // and after a switch to Local mode analyses it at once.
      if (!entry.state || (entry.state.status === "pending" && entry.seq === 0)) {
        start(entry);
      } else if (!configured) {
        ui().render(entry.item.id, entry.anchor, entry.state);
      }
    }
  }

  /**
   * The reader switched a content-filter category on or off. Posts that are already rendered are re-drawn by the overlay
   * itself (it watches the same key). Here: posts that still wait for the reader are started again, so an early match is
   * shown at once and the right gate (near / ahead) holds them. No request is sent by this.
   */
  function filtersChanged(next: FilterPrefs) {
    if (sameFilters(filters, next)) return;
    filters = next;
    if (!settings.enabled) return;
    // the same condition as the loop at the end of settingsChanged (`seq === 0`: never asked)
    for (const entry of items.values()) if (!entry.state || (entry.state.status === "pending" && entry.seq === 0)) start(entry);
  }

  /**
   * The reader picked another language (the popup's preferences). The overlay re-renders every fixed text by itself;
   * here only text a MODEL wrote in the old language is dealt with (the decision is in reader-lang.ts):
   * verdicts of single pictures and video frames keep their estimate and lose their sentence (they are never produced
   * again, so nothing is sent or paid twice); a new analysis is asked only for entries whose analyzer result itself
   * holds model-written text, the newest 20 at most.
   */
  function languageChanged(before: unknown, after: unknown) {
    const tag = typeof navigator !== "undefined" ? navigator.language : undefined;
    if (readerLang(before, tag) === readerLang(after, tag)) return;
    // remembered results hold sentences in the old language: a post that comes back is analysed again
    forgetMemory();
    if (!settings.enabled) return;
    const again: Entry[] = [];
    for (const entry of items.values()) {
      const done = entry.state?.status === "done" ? entry.state : undefined;
      // The glue's own verdicts are never produced again: they keep their estimate and lose their sentence.
      entry.frameVerdicts = afterLangChange(undefined, entry.frameVerdicts).own;
      entry.pictureVerdicts = afterLangChange(undefined, entry.pictureVerdicts).own;
      if (!done) continue;
      const result = entry.raw ? folded(entry.raw, entry) : done.result;
      show(entry, { ...done, result });
      // Asked again only when what is SHOWN still holds a model-written sentence. The analyzer's own verdict stays in the
      // fold unless a later one outranks it, so the folded result is asked, not the raw one minus the later indexes.
      if (afterLangChange(result, undefined).reanalyse) again.push(entry);
    }
    again.sort((a, b) => b.item.scrapedAt - a.item.scrapedAt);
    for (const entry of again.slice(0, 20)) analyze(entry);
    console.debug("[fedo] language changed:", again.length ? `${Math.min(20, again.length)} of ${again.length} asked again` : "nothing asked again");
  }

  const sink: ScraperSink = {
    // Local mode / switched off: the scraper fetches nothing of its own (captions, media, local speech-to-text).
    networkAllowed: () => settings.enabled && cloud(),

    // The scraper says WHY a video cannot be heard ("browser" when it does not say: older scraper).
    onAudioUnavailable(itemId, why = "browser") {
      const entry = entryOf(itemId);
      // a web page's video is never listened to (picture-gate.ts automaticVideoUploads): no note
      if (entry && automaticVideoUploads(entry.item.platform)) apply(entry, { type: "unavailable", why });
    },

    // Capture of an audible video started (also: a muted video was un-muted) → "listening" from second 0.
    onListening(itemId, durationSec) {
      const entry = entryOf(itemId);
      // a web page's video is never listened to (picture-gate.ts automaticVideoUploads): no "Listening"
      if (!entry || !automaticVideoUploads(entry.item.platform)) return;
      // The day's speech limit was reached on this page today: "Listening" would promise what today cannot deliver.
      if (limitSays("listening") === "note") return limitReached(entry);
      countdown(entry, { type: "listening", now: Date.now(), firstPieceMs: FIRST_PIECE_MS });
      apply(entry, { type: "listening", durationSec });
    },

    onItem(item, anchor) {
      sweep();
      // A post the page mounted again (X recycles list rows): the SAME entry object goes on, so an answer that is still on
      // its way lands on it, and picture verdicts and `picturesAsked` are not lost.
      const known = items.get(item.id) ?? memory.take(item.id);
      const entry: Entry = known ?? { item, anchor, transcript: [], seq: 0, pendingAudio: 0 };
      entry.item = item;
      entry.anchor = anchor;
      // The link pattern needs the item only: it is there before the analysis answers. A bug there must never stop the item.
      try {
        entry.link = linkVerdictOf(item);
      } catch (e) {
        console.debug("[fedo] early link verdict failed", e);
      }
      // The content-filter categories that the item's own words show (topics word lists, word rule): there before the analysis answers. A bug there must never stop the item.
      try {
        entry.filter = localFilterHits({ kind: "post", item });
      } catch (e) {
        console.debug("[fedo] early content-filter hits failed", e);
      }
      items.set(item.id, entry);
      if (!settings.enabled) return; // remembered; analyzed as soon as the user switches Fedo on
      if (known) {
        // A finished Cloud result that is only a stand-in (the cloud request failed and the local engine answered, or the
        // picture look gave no answer) is asked ONCE more; the known result stays on screen meanwhile, no "pending".
        const finished = known.state?.status === "done" && !otherMode(known) ? known.state : undefined;
        const raw = finished && known.raw;
        if (finished && raw && retryOnRemount({ askedInCloud: known.rawCloud === true, source: raw.source, lookUnanswered: lookUnanswered(item, raw), retried: known.retried === true })) {
          known.retried = true;
          console.debug("[fedo] re-mount", item.id, "asked once more");
          show(known, { ...finished, result: folded(raw, known) });
          return analyze(known, true);
        }
        // a result of the other mode (the reader switched meanwhile) is asked again, like a new post
        const decision = otherMode(known) ? "fresh" : onRemount({ state: known.state, inFlight: known.seq > 0 && known.state?.status === "pending" });
        // UNVERIFIED: that X gives a re-mounted row the same item id on both paths (GraphQL and DOM). This line shows it.
        console.debug("[fedo] re-mount", item.id, decision);
        if (decision === "show" && known.state?.status === "done") {
          // the finished state on the new element, folded again from the analyzer's own result; no request, no "pending"
          return show(known, { ...known.state, result: known.raw ? folded(known.raw, known) : known.state.result });
        }
        if (decision === "wait") return show(known, known.state ?? pending(known));
      }
      start(entry);
      offerToCheck(entry); // AFTER start: a run that the click itself started still takes the page's first items
    },

    onTranscript(chunk) {
      const entry = entryOf(chunk.itemId);
      if (!entry) return;
      // replace the trailing non-final chunk, append otherwise
      if (entry.transcript.at(-1)?.isFinal === false) entry.transcript.pop();
      entry.transcript.push(chunk);
      if (settings.enabled) analyze(entry); // errors keep the last good result on screen (see analyze)
    },

    // Captured video audio → speech-to-text in the background → the transcript pipeline (timeline, LIVE, throttled scoring).
    async onAudio(chunk: AudioChunk) {
      const entry = entryOf(chunk.itemId);
      // a web page's audio never leaves the browser by itself (picture-gate.ts automaticVideoUploads): no send, no note
      if (!entry || !settings.enabled || !automaticVideoUploads(entry.item.platform)) return;
      // Only what nothing on this page can change ends the listening: other reasons (Local mode, a failed piece, …) can pass.
      if (isFinalReason(entry.progress)) return;
      // The whole session once more, after its last piece: its text replaces the pieced text (whole-audio.ts).
      // The video is already "done" for the reader, so nothing below runs for it: no progress, no pendingAudio.
      if (chunk.whole) {
        // The day's speech limit was reached on this page today: the second upload would be refused as well.
        if (limitSays("whole") === "skip") return;
        finalPass(entry, chunk, (whole) => send({ type: "fedo/transcribe", chunk: whole }), () => {
          if (settings.enabled && items.get(chunk.itemId) === entry) analyze(entry);
        })
          .then((outcome) => console.debug("[fedo] final pass over the audio:", outcome, `${chunk.t0.toFixed(1)}–${chunk.t1.toFixed(1)}s`))
          .catch((e) => console.warn("[fedo] final pass over the audio failed", e));
        return;
      }
      const duration = chunk.durationSec ?? entry.progress?.durationSec;
      if (!chunk.audio) {
        // EVERY empty chunk that is not the end is the scraper's muted notice (at start, for every muted piece, on a
        // volume change) → say so instead of pretending, also after "listening". Un-muting comes as onListening.
        // On a limit day "Unmute the video" would promise what today cannot deliver: the limit note instead.
        if (chunk.ended) finish(entry, chunk.t1);
        else if (limitSays("muted") === "note") limitReached(entry);
        else apply(entry, { type: "muted", durationSec: duration, limitOver: !speechLimit.active() });
        return;
      }
      // Local mode: speech is never sent. (The scraper does not capture then; this is the piece that was on its way.)
      if (!cloud()) return apply(entry, { type: "not-configured", cloud: false });
      // This build has no speech-to-text: asking again for every piece would only make the note flicker.
      if (entry.progress?.phase === "unavailable" && entry.progress.reason === "setup") return;
      // The day's speech limit was reached on this page today: the answer would be the same, so the piece is not sent.
      if (limitSays("piece") === "note") {
        limitReached(entry);
        if (chunk.ended) finish(entry, chunk.t1);
        return;
      }
      // Audio again with nothing in flight = the user pressed play again → a new listening session.
      if (entry.closed && entry.pendingAudio === 0) entry.closed = false;
      entry.pendingAudio++;
      pieceArrived(entry);
      // The countdown: the result of this piece is the next one, and the piece after it will be about as long.
      const sentAt = Date.now();
      countdown(entry, { type: "sent", now: sentAt, pieceSec: chunk.t1 - chunk.t0 });
      const remainingSec = duration ? Math.max(0, duration - chunk.t1) : 0;
      setProgress(entry, {
        phase: "transcribing",
        durationSec: duration,
        // Without a known duration there is nothing to count down to: the old value hit 0 after 6 s ("finishing…") mid-video.
        etaAt: duration ? Date.now() + remainingSec * 1000 + STT_LATENCY_MS : undefined,
      });
      // A refusal belongs to the day the piece was sent on, also when its answer comes back after midnight.
      const askedAt = Date.now();
      try {
        const res = await send({ type: "fedo/transcribe", chunk });
        if (!res.configured) {
          entry.pendingAudio--;
          countdown(entry, { type: "answered", sentAt, text: false });
          pieceSettled(entry);
          // Cloud mode and still "not configured" = no speech-to-text endpoint in this build; the mode may also have changed meanwhile.
          apply(entry, { type: "not-configured", cloud: cloud() });
          return;
        }
        if (res.limit === "day") {
          // Not sent: the day's ceiling for speech-to-text is reached (background, speech-budget.ts). Nothing more is
          // asked from this page today; what was heard before stays and gets final (video-reason.ts pieceRefused).
          if (!speechLimit.active()) console.debug("[fedo] speech-to-text: the day's limit is reached, no more video audio is sent from this page today");
          countdown(entry, { type: "answered", sentAt, text: false });
          pieceRefused(entry, {
            askedAt,
            ended: chunk.ended,
            limit: speechLimit,
            note: () => limitReached(entry),
            finish: () => finish(entry, chunk.t1),
            settled: () => pieceSettled(entry),
          });
          return;
        }
        // The day's limit was reached while this piece was on its way (a later piece was refused): its text counts, and
        // nothing follows it today, so its last sentence is not left open and the note stays.
        const stopped = speechLimit.active();
        entry.sttFails = 0;
        // Everything before this chunk is final now; the newest sentence stays "open" while the video plays,
        // so the AI keeps the LIVE badge until the last chunk arrives.
        for (const c of entry.transcript) c.isFinal = true;
        const chunks: TranscriptChunk[] = res.segments.map((seg, i) => ({
          itemId: chunk.itemId,
          text: seg.text,
          isFinal: chunk.ended || entry.closed === true || stopped || i < res.segments.length - 1,
          t: seg.t,
          source: "stt",
        }));
        entry.transcript.push(...chunks);
        entry.pendingAudio--;
        // with words: their result is still to come (analyze below); without: nothing follows from this piece
        countdown(entry, { type: "answered", sentAt, text: chunks.length > 0 });
        const over = (chunk.ended || entry.closed === true) && !entry.pendingAudio;
        // A text that comes back while the player is muted must not flip the note back to "listening".
        // A reason that can pass (a failed piece before, "no sound yet") is over now; a final one stays.
        // Switched to Local mode while this piece was on its way: its text counts, the note says Local mode.
        // The limit note only for a video that is not heard to its end (video-reason.ts noteAfterText).
        const note = noteAfterText({ cloud: cloud(), stopped, over, limited: entry.progress?.phase === "unavailable" && entry.progress.reason === "limit" });
        if (note === "local") apply(entry, { type: "not-configured", cloud: false });
        else if (note === "limit" && !isFinalReason(entry.progress)) {
          if (entry.progress) entry.progress = { ...entry.progress, coveredSec: chunk.t1 };
          apply(entry, { type: "stt-limit" });
        } else if (!isFinalReason(entry.progress)) {
          setProgress(entry, { phase: over ? "done" : entry.progress?.phase === "muted" ? "muted" : "listening", coveredSec: chunk.t1, durationSec: duration, etaAt: over ? undefined : entry.progress?.etaAt, reason: undefined });
        }
        if (chunks.length) analyze(entry);
        // also the last piece of a video that was already closed and in which nothing at all was heard
        else if (chunk.ended || (over && !entry.transcript.length)) finish(entry, chunk.t1);
        pieceSettled(entry);
      } catch (e) {
        entry.pendingAudio--;
        console.warn("[fedo] transcription failed", e);
        entry.sttFails = (entry.sttFails ?? 0) + 1;
        countdown(entry, { type: "answered", sentAt, text: false });
        apply(entry, { type: "stt-failed", inARow: entry.sttFails });
        // One failed piece: carry on as before. Two in a row: the note now says that speech-to-text did not answer.
        if (entry.progress?.phase !== "unavailable") {
          const over = (chunk.ended || entry.closed === true) && !entry.pendingAudio;
          setProgress(entry, { phase: over ? "done" : entry.progress?.phase === "muted" ? "muted" : "listening" });
        }
        pieceSettled(entry);
      }
    },

    // v0.4: a still frame every few seconds → the text shown in the video is read in the background and joins the
    // transcript as its own kind of line. Fire and forget: nothing in the audio path waits for it.
    onTextFrames(frames: VideoFrames) {
      const entry = entryOf(frames.itemId);
      // a web page's still frames never leave the browser by themselves (picture-gate.ts automaticVideoUploads)
      if (!entry || !settings.enabled || !cloud() || !automaticVideoUploads(entry.item.platform)) return;
      send({ type: "fedo/readFrames", frames })
        .then((lines) => {
          if (!lines.length || items.get(frames.itemId) !== entry) return;
          entry.transcript.push(...lines.map((line): TranscriptChunk => ({ itemId: frames.itemId, text: line.text, isFinal: true, t: line.t, source: "screen" })));
          if (settings.enabled) analyze(entry);
        })
        .catch((e) => console.warn("[fedo] reading video text failed", e));
    },

    // v0.3: still frames of a playing video → AI-generated check in the background → merged into the result.
    onFrames(frames: VideoFrames) {
      if (!AUTOMATIC_PICTURE_LOOKS) return; // the video-stills look is an estimate too
      const entry = entryOf(frames.itemId);
      if (!entry || !settings.enabled || !featuresOf(settings).mediaCheck) return;
      send({ type: "fedo/checkFrames", frames, item: entry.item })
        .then((verdict) => {
          // "not checked" changes nothing. Kept also when the post scrolled away meanwhile: show() draws only entries of the
          // running scraper, and the verdict is there when the post comes back.
          if (!verdict || mediaTier(verdict) === "unchecked") return;
          entry.frameVerdicts = withVerdict(entry.frameVerdicts, verdict);
          if (entry.state?.status === "done" && entry.raw) show(entry, { ...entry.state, result: folded(entry.raw, entry) });
        })
        .catch((e) => console.warn("[fedo] frame check failed", e));
    },

    // Contra: asked by the scraper right before it fetches a picture's bytes. The rule is in picture-gate.ts.
    wantsPicture(itemId, mediaIndex) {
      if (!AUTOMATIC_PICTURE_LOOKS) return false; // no picture is estimated by itself; the reader starts a check (picture-hand.ts)
      const entry = entryOf(itemId);
      if (!entry) return false;
      const shown = entry.state?.status === "done" ? entry.state.result : undefined;
      const asked = (entry.picturesAsked ??= new Set());
      // The shown result is already folded. Before it is there (web pages), a later verdict of our own counts.
      const at = (m: MediaVerdict) => m.mediaIndex === mediaIndex;
      const verdict = shown?.media?.find(at) ?? entry.pictureVerdicts?.find(at) ?? entry.frameVerdicts?.find(at);
      // Web pages ask before the result: a picture whose own caption says it is AI-made is known from the item alone.
      const tier = verdict ? mediaTier(verdict) : shown ? undefined : tierBeforeResult(entry.item, mediaIndex, statedVerdicts);
      const yes = wantsPicture({
        enabled: settings.enabled,
        cloud: cloud(),
        mediaCheck: featuresOf(settings).mediaCheck,
        platform: entry.item.platform,
        mediaType: entry.item.media[mediaIndex]?.type,
        platformLabelled: entry.item.labels?.aiGenerated === true,
        done: !!shown,
        tier,
        looks: verdict?.looks,
        recheck: verdict?.recheck === true,
        estimateBadge,
        alreadyAsked: asked.has(mediaIndex),
        askedForItem: asked.size,
      });
      if (yes) asked.add(mediaIndex);
      // A yes for a feed picture that already has an estimate is the second look: its check asks the confirm look.
      if (yes && isSecondLook({ platform: entry.item.platform, tier })) (entry.secondLooks ??= new Set()).add(mediaIndex);
      return yes;
    },

    // Contra: one picture of an item, reduced in the page → single-picture check in the background → merged into the result.
    onPicture(p: PictureBytes) {
      // The post left the page while its picture was fetched (its entry sits in the memory): the bytes are used all the
      // same. The scraper fetches every picture only once, so dropping them would leave the picture unchecked for good.
      const entry = entryOf(p.itemId) ?? memory.peek(p.itemId);
      if (!entry || !settings.enabled || !cloud() || !featuresOf(settings).mediaCheck || typeof p.image !== "string") return;
      // Bytes (a data URL), or on a web page whose picture host lets nobody read them: the picture's own address.
      const bytes = p.image.startsWith("data:image/");
      if (!bytes && !(entry.item.platform === "web" && p.image.startsWith("https://"))) return console.debug("[fedo] picture dropped: neither bytes nor an address on a web page");
      console.debug("[fedo] picture check:", bytes ? "bytes" : "by address");
      const again = () => {
        // the same guards as above, at the time of sending: settings can change in six seconds, and the page can move on
        if (!settings.enabled || !cloud() || !featuresOf(settings).mediaCheck) return;
        if (items.get(p.itemId) !== entry && memory.peek(p.itemId) !== entry) return;
        console.debug("[fedo] picture check: no answer, sent once more");
        ask();
      };
      // The request is built at EVERY send, also the retry (picture-gate.ts `pictureRequest`): the second look at a one-look
      // estimate (see `wantsPicture` above) asks the confirm look, and is not sent at all once the reader switched the badge off.
      const ask = (): void => {
        const picture = pictureRequest(p, entry.secondLooks, estimateBadge);
        if (!picture) return console.debug("[fedo] picture check: second look not sent, the badge switch is off");
        void send({ type: "fedo/checkPicture", picture })
        .then((check) => {
          // No answer (the per-minute picture budget refused it, or a timeout): the picture is fetched only once, so the
          // same bytes are sent ONE more time a little later (picture-gate.ts). Every other "not checked" stands.
          const retried = (entry.picturesRetried ??= new Set());
          if (retryPicture(check, retried.has(p.mediaIndex))) {
            retried.add(p.mediaIndex);
            setTimeout(again, PICTURE_RETRY_MS);
            return;
          }
          // "unchecked" = nothing was estimated (not checked, cannot tell): it changes nothing on the page. The tier, not the
          // label: a generator's mark the model read is a "said" verdict and carries the label "unknown" on purpose.
          if (!check?.verdict || mediaTier(check.verdict) === "unchecked") return;
          // Stored also when the post scrolled away while the picture was checked (the entry sits in the memory then):
          // the picture is never asked again (`picturesAsked`), so dropping the answer would lose its badge for good.
          // show() draws only entries of the running scraper; the verdict appears when the post comes back.
          entry.pictureVerdicts = withVerdict(entry.pictureVerdicts, { ...check.verdict, mediaIndex: p.mediaIndex });
          // Result not there yet: analyze() folds the verdict in as soon as it arrives.
          if (entry.state?.status === "done" && entry.raw) show(entry, { ...entry.state, result: folded(entry.raw, entry) });
        })
        .catch((e) => console.warn("[fedo] picture check failed", e));
      };
      ask();
    },

    onItemRemoved(itemId) {
      const entry = items.get(itemId);
      // An entry the scraper removed while its answer is on its way is forgotten as before (never "leave").
      if (entry) detached(itemId, entry, false);
    },
  };
  // The scraper samples and encodes still frames of every playing video only when the sink HAS `onFrames` (scraper/video.ts).
  // While no picture is looked at by itself, the handler would drop them all: no handler, no sampling.
  if (!AUTOMATIC_PICTURE_LOOKS) delete sink.onFrames;

  let platform: Platform | null = null;
  let stopScraper: (() => void) | undefined;

  /** Used when the overlay has no `counts()` (older ui) or is not there: what the page script itself knows. */
  const fallbackCounts = (): PageCounts => {
    const counts = { analysed: 0, withSignals: 0, pending: 0 };
    for (const entry of items.values()) {
      if (entry.state?.status === "done") counts.analysed++;
      else if (entry.state?.status === "pending") counts.pending++;
    }
    return counts;
  };
  /** Where the reader is: the page's path and query and the height of the screen (page-check.ts). */
  const pageView = () => ({ pathname: location.pathname, search: location.search, viewport: window.innerHeight });
  /**
   * "Check this page" was pressed: the posts on and near the screen become one run with a deadline (page-check.ts `planRun`).
   * Reads each known post's position once; changes nothing on the page.
   */
  function beginCheck(startedNow: boolean) {
    const posts = [...items.values()].filter((e) => e.anchor.isConnected).map((e) => {
      const r = e.anchor.getBoundingClientRect();
      return { item: e.item, top: r.top, bottom: r.bottom };
    });
    pageCheck.begin(planRun(posts, { ...pageView(), startedNow }));
  }
  /** While a run still takes members (the click itself started the reading): a post reported now may join (page-check.ts `offer`). */
  function offerToCheck(entry: Entry) {
    if (!pageCheck.collecting()) return;
    const r = entry.anchor.getBoundingClientRect();
    pageCheck.offer({ item: entry.item, top: r.top, bottom: r.bottom }, pageView());
  }
  pageStatus = () => {
    let counts: PageCounts | undefined;
    try {
      counts = overlay?.counts?.();
    } catch (e) {
      console.debug("[fedo] overlay counts failed, own count used", e);
    }
    // only the run of THIS page: after a navigation inside the site (X keeps this script) another page shows none
    const run = pageCheck.status(pageKeyOf(location.pathname, location.search));
    return { platform, auto: newsAuto(), ...(counts ?? fallbackCounts()), ...(run ? { check: run } : {}) };
  };
  /** Start, stop or switch the scraper to match the settings. Switching drops the old items and their hints. */
  function sync() {
    const want = desired();
    if (want === platform) return;
    stopScraper?.();
    stopScraper = undefined;
    seen.stop();
    for (const id of items.keys()) overlay?.remove(id);
    items.clear();
    pageCheck.cancel(); // its posts are gone
    forgetMemory();
    platform = want;
    if (!platform) return;
    ui();
    stopScraper = createScraper(platform).start(sink);
  }
  // Contra: "Check for AI" on a picture the reader opened, clicked, chose from the menu or rests on (picture-hand.ts). Runs on every page this script runs on.
  const pictureHand = startPictureHand({ active: () => settings.enabled && featuresOf(settings).mediaCheck !== false, cloud, hover: () => platform === "web", post: (itemId) => { const e = entryOf(itemId) ?? memory.peek(itemId); return e ? { item: e.item, media: (e.state?.status === "done" ? e.state.result.media : undefined) ?? e.raw?.media } : undefined; }, send: (picture) => send({ type: "fedo/checkPicture", picture }) });
  sync();

  ready({
    selection: checkSelection,
    picture: (src) => pictureHand.checkAt(src),
    web() {
      const ran = platform;
      webRequested = true;
      sync();
      // The click is a run with a deadline (page-check.ts). A bug there must never make the page check answer "not started".
      if (platform !== null) {
        try {
          beginCheck(ran === null);
        } catch (e) {
          console.debug("[fedo] page check run failed to begin", e);
        }
      }
      return platform !== null;
    },
  });
}

main();
