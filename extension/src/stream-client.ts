/**
 * GLUE — page side of live speech-to-text (v0.5, Chromium). More than thin glue, so it lives outside content.ts,
 * has no chrome.*, no document and no window (everything comes in through `deps`) and has unit tests.
 *
 * The recorder in scraper/video.ts keeps cutting WAV pieces for every capture. This module decides who OWNS a piece:
 * while a live session is healthy the stream owns the audio and the pieces are only HELD here (the last 30 s);
 * when anything breaks they go through the old upload path, so no second of speech is lost and none is sent twice
 * without the worker being told what is already known (`after`).
 *
 * One session per item per page load, opened only when the tap heard the video from its first second. A new stream in
 * mid-speech garbles its first 3-4 seconds (measured), so there is no reconnect and no second session, ever.
 */
import type { AudioChunk, AudioFrame, StreamDown, StreamUp, TranscriptChunk, VideoProgress } from "@contracts";

/** What the glue needs of chrome.runtime.Port. */
export interface PortLike {
  postMessage(m: StreamUp): void;
  disconnect(): void;
  onMessage: { addListener(cb: (m: StreamDown) => void): void };
  onDisconnect: { addListener(cb: () => void): void };
}

/** What the glue needs of content.ts' Entry. */
export interface StreamEntry {
  item: { id: string };
  transcript: TranscriptChunk[];
  closed?: boolean;
  pendingAudio: number;
}

export interface UploadOpts {
  /** spoken text already in the transcript: the piece may repeat it, the worker removes the repeat */
  after?: string;
  /** every segment of this piece must sort behind this video second (the last streamed sentence) */
  minT?: number;
}

/** The worker has this long to answer `open` with `ready`. */
export const READY_TIMEOUT_MS = 5000;
/** No worker message for this long while at least SILENT_MIN_FRAMES were posted = the worker is gone. */
export const WORKER_SILENT_MS = 6000;
export const SILENT_MIN_FRAMES = 30;
/** `pause` must be answered with `settled`, `close` with `end`, within these. */
export const SETTLE_WAIT_MS = 6000;
export const END_WAIT_MS = 8000;
/** Nothing posted for this long: a ping keeps the service worker and its socket alive. */
export const PING_MS = 20_000;
/** Pieces are held for the last HOLD_SEC seconds of video, at most HELD_MAX of them (about 1.3 MB). */
export const HOLD_SEC = 30;
export const HELD_MAX = 12;
/** After a hard switch the pieces of the last RESEND_SEC seconds before the newest text are uploaded again. */
export const RESEND_SEC = 8;
/** 8 s of sound without any text: ask the upload path whether there is speech (witness). */
export const NO_TEXT_FRAMES = 80;
/** 5 s of sound without text: the stream is (or was) lagging, the resend window becomes HOLD_SEC. */
export const SLOW_FRAMES = 50;
export const WITNESS_WORDS = 3;
/** A new capture continues a paused session only when it starts this close to where the last one stopped. */
export const RESUME_BACK_SEC = 1.0;
export const RESUME_AHEAD_SEC = 2.0;
/** A piece that ends at most this far behind what the stream confirmed is not uploaded again. */
export const COVER_SLACK_SEC = 1.0;
export const FAILS_BEFORE_COOLDOWN = 2;
export const COOLDOWN_MS = 300_000;
export const MAX_RECORDS = 200;
export const AFTER_CHARS = 400;
/**
 * The witness piece is sent to the upload path under this id suffix. ai/stt.ts keeps "what was said before" per item
 * id and answers a piece that only repeats that context with nothing (its echo guard). The same piece is uploaded
 * again after a failover: asked under the item's own id, the witness answer would be that context, and the sentence
 * that proved the stream wrong would be the one that never reaches the transcript.
 */
export const WITNESS_ID_SUFFIX = "#witness";

/** Same rule as ai/transcript.ts (own copy: the glue imports nothing from ai/). */
const ENDS_SENTENCE = /[.!?…]["'”’)\]]*\s*$/u;
const wordCount = (text: string) => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
const round1 = (n: number) => Math.round(n * 10) / 10;
/** Array.prototype.findLast is ES2023; the project compiles against ES2022. */
function findLast<T>(list: readonly T[], test: (value: T) => boolean): T | undefined {
  for (let i = list.length - 1; i >= 0; i--) if (test(list[i]!)) return list[i];
  return undefined;
}

/** What is known about an item's stream. Outlives the Entry (a recycled post must not get a second session). */
interface StreamRecord {
  spentSec: number;
  /** the budget is used up: nothing more is uploaded for this item */
  done?: true;
}

/**
 * What a session wrote into ONE Entry's transcript. Kept per Entry object, not per item id: content.ts makes a new
 * Entry (with an empty transcript) when a post is unmounted and comes back, and "the stream already delivered this"
 * is only true for the transcript the text is in.
 */
interface Coverage {
  /** the stream delivered the text up to this video second: pieces that end before it are never uploaded */
  coveredTo: number;
  /** t of the newest streamed sentence */
  liveT?: number;
  /** streamed text reaches at most this far: a piece that starts before it may repeat streamed words */
  textTo?: number;
}

type Timer = ReturnType<typeof setTimeout>;

interface Session<E> {
  entry: E;
  port: PortLike;
  state: "opening" | "on" | "paused" | "closing" | "over";
  /** `ready` arrived (a session can be paused before it) */
  ready: boolean;
  /** paused only: `settled` arrived, the pause is finished and nothing is held any more */
  settled: boolean;
  /** live chunks by sentence number, held by reference (never found by position in entry.transcript) */
  chunks: Map<number, TranscriptChunk>;
  newest?: TranscriptChunk;
  held: AudioChunk[];
  lastT: number;
  upTo: number;
  sawText: boolean;
  framesSinceMsg: number;
  lastMsgAt: number;
  framesSinceText: number;
  quietFromT: number;
  sawGap: boolean;
  /** a witness call is on its way (one at a time) */
  witnessing: boolean;
  /** a witness was asked and the stream has not delivered a word since: its "all text is there" is not believed yet */
  doubt: boolean;
  /** an ended piece is held: the entry must be finished at this video second once the stream confirmed its text */
  finishAt?: number;
  /** closing while the capture goes on: the held pieces are routed, not thrown away, when `end` arrives */
  handover: boolean;
  timers: { ready?: Timer; settle?: Timer; end?: Timer; ping?: Timer };
}

interface Queue {
  items: { piece: AudioChunk; /** picked by the failover rule: not dropped as covered */ forced: boolean }[];
  /** the open live sentence the session left behind */
  frozen?: TranscriptChunk;
}

export function createStreamClient<E extends StreamEntry>(deps: {
  connect(): PortLike;
  upload(entry: E, chunk: AudioChunk, opts?: UploadOpts): Promise<void>;
  /**
   * The upload path's text for one piece, without touching the transcript (witness). The piece comes as a copy with
   * WITNESS_ID_SUFFIX behind its item id, to be passed on as it is: the call must leave no trace in the context the
   * upload path keeps for the video.
   */
  hears(chunk: AudioChunk): Promise<string>;
  finish(entry: E, atSec: number): void;
  reopen(entry: E): void;
  analyze(entry: E): void;
  progress(entry: E, patch: Partial<VideoProgress>): void;
  allowed(): boolean;
  visible(): boolean;
}): {
  /** A frame of the tap. false = this capture is not (or no longer) streamed. */
  frame(entry: E | undefined, frame: AudioFrame): boolean;
  /** A piece of the recorder. true = taken (held, queued or dropped) · opts = upload it with these · undefined = today's path. */
  take(entry: E, chunk: AudioChunk): true | UploadOpts | undefined;
  drop(itemId: string): void;
  closeAll(): void;
} {
  const records = new Map<string, StreamRecord>();
  const coverage = new WeakMap<E, Coverage>();
  const sessions = new Map<E, Session<E>>();
  const queues = new Map<E, Queue>();
  /** this build cannot stream (the worker said `unconfigured`) */
  let never = false;
  /** opens that failed before `ready`, in a row */
  let fails = 0;
  let offUntil = 0;

  // ── records ────────────────────────────────────────────────────────────────────────────

  function recordOf(itemId: string): StreamRecord | undefined {
    const rec = records.get(itemId);
    if (rec) {
      // Map keeps insertion order: re-inserting makes this the newest, so the oldest unused one is evicted first.
      records.delete(itemId);
      records.set(itemId, rec);
    }
    return rec;
  }

  function newRecord(itemId: string): StreamRecord {
    const rec: StreamRecord = { spentSec: 0 };
    records.set(itemId, rec);
    while (records.size > MAX_RECORDS) records.delete(records.keys().next().value as string);
    return rec;
  }

  /** The coverage of the Entry a session writes into; created with the session. */
  function coverOf(entry: E): Coverage {
    let cov = coverage.get(entry);
    if (!cov) coverage.set(entry, (cov = { coveredTo: 0 }));
    return cov;
  }

  /**
   * content.ts made a new Entry for this post without a word to the glue (X re-mounts an article). What still runs
   * for the old Entry writes into a transcript nobody reads any more: it is ended here, silently.
   */
  function leaveBehind(entry: E): void {
    for (const s of [...sessions.values()]) {
      if (s.entry === entry || s.entry.item.id !== entry.item.id) continue;
      shut(s);
      s.held = [];
    }
    for (const [old, q] of [...queues]) {
      if (old === entry || old.item.id !== entry.item.id) continue;
      queues.delete(old);
      q.items.length = 0;
    }
  }

  // ── the upload path after a session ───────────────────────────────────────────────────────

  /** The spoken text the worker gets as context for a piece that may repeat it. */
  function tail(entry: E): string {
    return entry.transcript
      .filter((c) => c.source === "stt" && c.text.trim())
      .map((c) => c.text.trim())
      .join(" ")
      .slice(-AFTER_CHARS);
  }

  /** Who owns a piece of an item that had a session: nobody (the stream delivered it) or the upload path, with what it must know. */
  function route(entry: E, piece: AudioChunk, forced: boolean): UploadOpts | "drop" {
    const rec = recordOf(entry.item.id);
    if (!rec) return {};
    // No coverage = an Entry that came after the session (recycled post): none of the streamed text is in it, so
    // every piece is uploaded as if the video had never been streamed. Only the budget still counts for the item.
    const cov = coverage.get(entry);
    if (rec.done || (cov && !forced && piece.audio && piece.t1 <= cov.coveredTo + COVER_SLACK_SEC)) {
      // The piece is not uploaded, but "this was the last one" still has to reach the entry.
      if (piece.ended && !entry.closed) deps.finish(entry, piece.t1);
      return "drop";
    }
    const opts: UploadOpts = {};
    if (!cov) return opts;
    const known = piece.audio && cov.textTo !== undefined && piece.t0 < cov.textTo ? tail(entry) : "";
    if (known) opts.after = known;
    if (cov.liveT !== undefined) opts.minT = cov.liveT;
    return opts;
  }

  /** One loop per entry, strictly one upload after another: text must never overtake earlier text. */
  async function drain(entry: E, q: Queue): Promise<void> {
    for (let next = q.items.shift(); next; next = q.items.shift()) {
      const opts = route(entry, next.piece, next.forced);
      if (opts === "drop") continue;
      try {
        await deps.upload(entry, next.piece, opts);
      } catch {
        // upload() reports its own failures; the pieces behind it still go
      }
    }
    if (queues.get(entry) !== q) return; // emptied by drop() / closeAll()
    queues.delete(entry);
    // Nothing was appended behind the sentence the stream left open: mark it as cut off, so later text starts a new
    // sentence instead of being glued to a fragment whose continuation was never heard.
    const last = findLast(entry.transcript, (c) => c.source === "stt");
    if (q.frozen && last === q.frozen && !ENDS_SENTENCE.test(q.frozen.text)) q.frozen.text += " …";
  }

  function startQueue(entry: E, pieces: AudioChunk[], forced: boolean, frozen?: TranscriptChunk): void {
    const q: Queue = { items: pieces.map((piece) => ({ piece, forced })), frozen };
    queues.set(entry, q);
    void drain(entry, q);
  }

  /** Local mode, captions took over, item gone: nothing more is uploaded. A last piece that was waiting still closes the entry. */
  function emptyQueue(entry: E): void {
    const q = queues.get(entry);
    if (!q) return;
    queues.delete(entry);
    const last = findLast(q.items, (i) => i.piece.ended);
    q.items.length = 0;
    if (last && !entry.closed) deps.finish(entry, last.piece.t1);
  }

  // ── session plumbing ───────────────────────────────────────────────────────────────────────

  /** End of the session on this side: no timer, no port, no message handled any more. */
  function shut(s: Session<E>): void {
    s.state = "over";
    for (const timer of Object.values(s.timers)) clearTimeout(timer);
    s.timers = {};
    try {
      s.port.disconnect();
    } catch {
      // already gone
    }
    if (sessions.get(s.entry) === s) sessions.delete(s.entry);
  }

  /** false = the port is dead: the session has failed over, the caller stops. */
  function post(s: Session<E>, m: StreamUp): boolean {
    try {
      s.port.postMessage(m);
    } catch {
      fail(s, "failed"); // a port that throws is a port that disconnected
      return false;
    }
    clearTimeout(s.timers.ping);
    s.timers.ping = setTimeout(() => s.state !== "over" && post(s, { type: "ping" }), PING_MS);
    return true;
  }

  /** The ended piece of this listening session was held instead of uploaded: its "video over" is still owed. */
  function finishOwed(s: Session<E>): void {
    if (s.finishAt !== undefined && !s.entry.closed) deps.finish(s.entry, s.finishAt);
    s.finishAt = undefined;
  }

  function strike(): void {
    if (++fails < FAILS_BEFORE_COOLDOWN) return;
    fails = 0;
    offUntil = Date.now() + COOLDOWN_MS;
  }

  /** The session is gone without a clean end: whatever the stream did not deliver goes through the upload path. */
  function fail(s: Session<E>, reason: "unconfigured" | "consent" | "budget" | "failed"): void {
    if (s.state === "over") return;
    const { entry } = s;
    const beforeReady = !s.ready;
    shut(s);
    const held = s.held;
    s.held = [];
    if (reason === "consent") {
      // Local mode / switched off: nothing leaves the page any more, also not the held pieces.
      finishOwed(s);
      return;
    }
    const rec = recordOf(entry.item.id) ?? newRecord(entry.item.id);
    if (reason === "budget") {
      rec.done = true;
      finishOwed(s);
      return;
    }
    if (reason === "unconfigured") never = true;
    if (beforeReady) strike();

    // The open sentence stays as it is (the uploads continue behind it), unless it is too short to be worth keeping:
    // its audio is in the held pieces and comes back with them.
    let frozen = s.newest && !s.newest.isFinal ? s.newest : undefined;
    if (frozen && wordCount(frozen.text) < WITNESS_WORDS && !ENDS_SENTENCE.test(frozen.text)) {
      const at = entry.transcript.indexOf(frozen);
      if (at >= 0) entry.transcript.splice(at, 1);
      frozen = undefined;
    }
    const cov = coverOf(entry);
    const from = s.sawText ? s.upTo - (s.sawGap ? HOLD_SEC : RESEND_SEC) : -Infinity;
    if (Number.isFinite(from)) cov.coveredTo = Math.max(cov.coveredTo, from);
    if (s.sawText) cov.textTo = Math.max(cov.textTo ?? 0, s.upTo);
    startQueue(entry, held.filter((p) => !p.audio || p.t1 > from), true, frozen);
  }

  function onMessage(s: Session<E>, m: StreamDown): void {
    if (s.state === "over") return;
    const { entry } = s;
    const rec = recordOf(entry.item.id) ?? newRecord(entry.item.id);
    const cov = coverOf(entry);
    // Every message proves the worker is alive.
    s.framesSinceMsg = 0;
    s.lastMsgAt = Date.now();
    switch (m.type) {
      case "ready":
        clearTimeout(s.timers.ready);
        s.ready = true;
        if (s.state === "opening") s.state = "on";
        fails = 0;
        return;
      case "ack":
        rec.spentSec = m.spentSec;
        return;
      case "text": {
        s.doubt = false; // the stream answered for itself: a witness that is still on its way has nothing to decide
        let chunk = s.chunks.get(m.seg);
        if (chunk) {
          chunk.text = m.text;
          // Late words for a video that is already finished: it is scored once more, the sentence stays final.
          if (entry.closed) deps.analyze(entry);
        } else {
          // A new sentence began, so the one before it is complete. The newest stays open while the video is listened
          // to (same rule as the upload path): `partial` stays true and the LIVE badge stays.
          const prev = s.newest;
          if (prev) prev.isFinal = true;
          chunk = { itemId: entry.item.id, text: m.text, t: prev ? round1(Math.max(m.t, prev.t + 0.1)) : m.t, isFinal: entry.closed === true, source: "stt" };
          entry.transcript.push(chunk);
          s.chunks.set(m.seg, chunk);
          s.newest = chunk;
          deps.analyze(entry);
        }
        s.upTo = Math.max(s.upTo, m.upTo);
        cov.liveT = Math.max(cov.liveT ?? chunk.t, chunk.t);
        s.sawText = true;
        s.framesSinceText = 0;
        s.quietFromT = s.lastT;
        // A finished (paused) video stays "done": late words must not bring "listening" back.
        if (!entry.closed) deps.progress(entry, { phase: "listening", coveredSec: s.upTo });
        return;
      }
      case "settled":
        rec.spentSec = m.spentSec;
        if (s.state !== "paused" || s.settled) return; // a resume came first
        if (s.doubt) {
          // The worker needs no text to say "settled". While a witness is still out on whether this stream hears the
          // speech at all, its word is not taken: the held pieces are uploaded instead of thrown away.
          fail(s, "failed");
          return;
        }
        clearTimeout(s.timers.settle);
        s.settled = true;
        cov.coveredTo = Math.max(cov.coveredTo, m.t);
        if (s.sawText) cov.textTo = Math.max(cov.textTo ?? 0, m.t);
        s.held = [];
        deps.finish(entry, s.finishAt ?? m.t);
        s.finishAt = undefined;
        return;
      case "end": {
        rec.spentSec = m.spentSec;
        if (!m.complete || (s.doubt && m.why !== "budget")) {
          // The provider did not confirm the text in time, or a witness is still out on whether it heard the speech
          // (see `settled`): nothing is silently dropped, the held pieces are uploaded.
          fail(s, "failed");
          return;
        }
        const running = s.state === "opening" || s.state === "on";
        shut(s);
        const held = s.held;
        s.held = [];
        // How far the confirmed text reaches = the last frame the WORKER took. "closed" answers this side's own
        // `close`: the port keeps the order and nothing was posted behind it, so that is lastT. Every other end was
        // the worker's decision (a video in another tab, budget, idle): it stopped taking audio at a moment this side
        // cannot see, while frames kept being posted until this message arrived. Then only what the worker said itself
        // is certain: `settled` (already in coveredTo) and the upTo of its text.
        const heardTo = m.why === "closed" ? s.lastT : s.sawText ? s.upTo : -Infinity;
        cov.coveredTo = Math.max(cov.coveredTo, heardTo);
        if (s.sawText) cov.textTo = Math.max(cov.textTo ?? 0, s.lastT);
        if (m.why === "budget") {
          rec.done = true;
          if (!entry.closed) deps.finish(entry, s.lastT);
        } else if (s.handover || running || cov.coveredTo < s.lastT) {
          // The capture goes on, or it is not certain that the stream heard everything that is held: pieces the
          // stream heard are dropped, the one across the cut gets `after`, a last piece finishes the entry either way.
          startQueue(entry, held, false);
        } else if (!entry.closed) {
          deps.finish(entry, s.finishAt ?? s.lastT);
        }
        return;
      }
      case "down":
        rec.spentSec = m.spentSec;
        fail(s, m.reason);
        return;
    }
  }

  // ── frames ───────────────────────────────────────────────────────────────────────────────

  function open(entry: E, frame: AudioFrame): boolean {
    const id = entry.item.id;
    if (never || Date.now() < offUntil || !deps.allowed() || !deps.visible()) return false;
    if (records.has(id)) {
      leaveBehind(entry);
      return false; // one session per item per page
    }
    // Only a video heard from its first second, that has no spoken text from anywhere else.
    if (!frame.start?.fromStart || entry.pendingAudio !== 0) return false;
    if (entry.transcript.some((c) => c.source === "stt" || c.source === "captions")) return false;
    const rec = newRecord(id);
    coverOf(entry);
    let port: PortLike;
    try {
      port = deps.connect();
    } catch {
      strike();
      return false;
    }
    // One stream at a time: the worker retires every other session when it gets this `open`. Told by this side
    // first, the other session ends with why "closed", which says exactly how far its text reaches (see `end`);
    // retired by the worker it would be "replaced", and its last piece would have to be uploaded again to be safe.
    for (const other of [...sessions.values()]) if (other.state !== "closing") close(other, other.state !== "paused");
    const s: Session<E> = {
      entry,
      port,
      state: "opening",
      ready: false,
      settled: false,
      chunks: new Map(),
      held: [],
      lastT: frame.t,
      upTo: frame.start.t,
      sawText: false,
      framesSinceMsg: 0,
      lastMsgAt: Date.now(),
      framesSinceText: 0,
      quietFromT: frame.start.t,
      sawGap: false,
      witnessing: false,
      doubt: false,
      handover: false,
      timers: {},
    };
    sessions.set(entry, s);
    port.onMessage.addListener((m) => onMessage(s, m));
    port.onDisconnect.addListener(() => fail(s, "failed"));
    s.timers.ready = setTimeout(() => fail(s, "failed"), READY_TIMEOUT_MS);
    if (!post(s, { type: "open", itemId: id, t: frame.start.t, spentSec: rec.spentSec })) return false;
    if (!audio(s, frame)) return false;
    // An earlier play that was silent or too short for a piece ended with the goodbye piece, which closed the entry.
    // Sound again = listening again (the rule of content.ts' upload path): otherwise every streamed sentence would be
    // final and scored the moment its first word arrives.
    if (entry.closed) deps.reopen(entry);
    return true;
  }

  function audio(s: Session<E>, frame: AudioFrame): boolean {
    if (!post(s, { type: "audio", pcm: frame.pcm, t: frame.t })) return false;
    s.lastT = Math.max(s.lastT, frame.t);
    s.framesSinceMsg++;
    // The no-text counters start with `ready`: until then the worker only queues, and no word can have come.
    if (s.ready) {
      if (++s.framesSinceText >= SLOW_FRAMES) s.sawGap = true;
      witness(s);
    }
    return true;
  }

  /** For good, in order: the worker commits, confirms the text with `end`, and only then pieces are dropped or uploaded. */
  function close(s: Session<E>, handover: boolean): void {
    if (!post(s, { type: "close", t: s.lastT })) return;
    clearTimeout(s.timers.settle);
    s.state = "closing";
    s.handover = handover;
    s.timers.end = setTimeout(() => fail(s, "failed"), END_WAIT_MS);
  }

  function end(s: Session<E>, frame: AudioFrame): boolean {
    if (s.state !== "opening" && s.state !== "on") return false;
    s.lastT = Math.max(s.lastT, frame.t);
    if (frame.end === "paused") {
      if (!post(s, { type: "pause", t: s.lastT })) return false;
      s.state = "paused";
      s.settled = false;
      s.timers.settle = setTimeout(() => fail(s, "failed"), SETTLE_WAIT_MS);
    } else {
      // "failed": the tap gave up but the capture goes on, so its pieces are still needed after the cut.
      close(s, frame.end === "failed");
    }
    return true;
  }

  /** A new capture for a paused session: the same turn goes on only when the video goes on where it stopped. */
  function resume(s: Session<E>, frame: AudioFrame): boolean {
    const jump = frame.start ? frame.start.t - s.lastT : NaN;
    if (!(jump >= -RESUME_BACK_SEC && jump <= RESUME_AHEAD_SEC)) {
      // Seek, replay, or a pause that moved: a stream that restarts in mid-speech garbles, so this capture is the
      // upload path. Its pieces wait for `end` like after a tap failure, because only then is it known how far the
      // stream's text reaches (coveredTo).
      close(s, true);
      return false;
    }
    clearTimeout(s.timers.settle);
    s.timers.settle = undefined;
    // The pause is over: nothing is owed for it, and its last piece is an ordinary held piece again.
    s.finishAt = undefined;
    s.held = s.held.filter((p) => p.audio).map((p) => (p.ended ? { ...p, ended: false } : p));
    s.state = s.ready ? "on" : "opening";
    s.settled = false;
    deps.reopen(s.entry);
    if (s.newest) s.newest.isFinal = false;
    s.framesSinceText = 0;
    s.quietFromT = frame.start!.t;
    return audio(s, frame);
  }

  /**
   * Sound for 8 s and not one word: either there is no speech (music) or the stream misses it. The upload path is the
   * witness: one held piece from that stretch is transcribed the old way and its word count decides.
   */
  function witness(s: Session<E>): void {
    if (s.state !== "on" || s.witnessing || s.framesSinceText < NO_TEXT_FRAMES) return;
    const piece = findLast(s.held, (p) => !!p.audio && p.t0 >= s.quietFromT - 1.0);
    if (!piece) return; // asked again with the next frame and the next piece
    s.witnessing = true;
    s.doubt = true;
    const verdict = (text: string | undefined) => {
      s.witnessing = false;
      const open = s.doubt;
      s.doubt = false;
      if (s.state === "over" || !open) return; // text arrived meanwhile: the stream answered for itself
      if (text !== undefined && wordCount(text) >= WITNESS_WORDS) {
        fail(s, "failed");
        return;
      }
      s.framesSinceText = 0;
      if (text !== undefined) s.quietFromT = s.lastT;
    };
    let asked: Promise<string>;
    try {
      asked = deps.hears({ ...piece, itemId: piece.itemId + WITNESS_ID_SUFFIX });
    } catch (e) {
      asked = Promise.reject(e);
    }
    asked.then(verdict, () => verdict(undefined)); // no answer is no verdict: ask again after the next 8 s
  }

  function hold(s: Session<E>, chunk: AudioChunk): void {
    let piece = chunk;
    if (piece.ended && (s.state === "opening" || s.state === "on")) {
      // The end of frames always comes before the last piece of a capture (scraper/video.ts), so a last piece while
      // frames flow belongs to the capture BEFORE a resume: it is plain audio, nothing ends with it.
      if (!piece.audio) return;
      piece = { ...piece, ended: false };
    }
    s.held.push(piece);
    s.held = s.held.filter((p) => p.t1 >= piece.t1 - HOLD_SEC).slice(-HELD_MAX);
    if (piece.ended) s.finishAt = piece.t1;
    // Not for a finished entry (a replay that waits for `end`): if the stream covered the piece it is dropped without a
    // trace and "done" must still stand; if it is uploaded, the upload path sets its own progress.
    if (!s.entry.closed) deps.progress(s.entry, piece.durationSec !== undefined ? { phase: "listening", durationSec: piece.durationSec } : { phase: "listening" });
    witness(s);
  }

  return {
    frame(entry, frame) {
      if (!entry) return false;
      const s = sessions.get(entry);
      if (frame.end) return s ? end(s, frame) : false;
      if (!s) return frame.seq === 0 && open(entry, frame);
      if (s.state === "paused") return frame.seq === 0 && resume(s, frame);
      if (s.state !== "opening" && s.state !== "on") return false;
      // Counted since the LAST worker message, so silence (no frames) can never trip it.
      if (s.framesSinceMsg >= SILENT_MIN_FRAMES && Date.now() - s.lastMsgAt > WORKER_SILENT_MS) {
        fail(s, "failed");
        return false;
      }
      return audio(s, frame);
    },

    take(entry, chunk) {
      // "The player is muted" is a notice, not audio: the existing path tells the user.
      if (!chunk.audio && !chunk.ended) return undefined;
      const s = sessions.get(entry);
      if (s && !(s.state === "paused" && s.settled)) {
        hold(s, chunk);
        return true;
      }
      if (!records.has(entry.item.id)) return undefined; // never streamed: today's path, untouched
      if (!s) leaveBehind(entry);
      const q = queues.get(entry);
      if (q) {
        q.items.push({ piece: chunk, forced: false }); // nothing overtakes the pieces that are being uploaded
        return true;
      }
      const opts = route(entry, chunk, false);
      return opts === "drop" ? true : opts;
    },

    drop(itemId) {
      for (const s of [...sessions.values()]) {
        if (s.entry.item.id !== itemId) continue;
        shut(s);
        s.held = [];
        finishOwed(s);
      }
      for (const entry of [...queues.keys()]) if (entry.item.id === itemId) emptyQueue(entry);
    },

    closeAll() {
      for (const s of [...sessions.values()]) {
        shut(s);
        s.held = [];
        finishOwed(s);
      }
      for (const entry of [...queues.keys()]) emptyQueue(entry);
    },
  };
}
