/**
 * v0.5 LIVE SPEECH-TO-TEXT. Next to the upload path (stt.ts: pieces of 2.5–8 s, text 5–10 s after a sentence) this
 * streams the sound of ONE playing video to OpenAI's realtime transcription socket and gets the words back about a
 * second after they were said:
 *
 *   page ── StreamUp {open, audio…, pause, close} ──► this file ── WebSocket ──► gpt-live-transcribe
 *   page ◄── StreamDown {ready, text…, settled, end | down} ──┘
 *
 * Everything below follows from what was measured against the live API (2026-12-06):
 *   - A video is ONE turn. Commits inside a video cost accuracy (each new turn starts without context), so exactly
 *     one commit is sent per session, when it is closed for good. Deltas arrive without any commit.
 *   - The model keeps the last one or two words back until more audio comes. 1.5 s of exact zero samples flush
 *     them, so zeros are appended whenever the audio stops (pause, silence inside the video).
 *   - A stream that starts in mid-speech garbles its first 3–4 s. So a session that broke is NEVER reopened; the
 *     page is told (`down`) and goes on with the upload path.
 *   - Faster than real time works (3x measured): audio that queued up while the socket opened is sent in a burst.
 *   - The API gives no timing. Sentence times are estimated from how much audio had been sent when the first word
 *     of a sentence arrived (about 1.2 s lag measured).
 *
 * The key travels in the WebSocket subprotocol (the only place a service worker can put it) and is never logged;
 * server errors are logged by type and code only.
 * Rule of this folder: no `chrome.*`, no `document`, and no WebSocket access at module load (Node 20 has none).
 */
import type { AnalyzerConfig, StreamDown, StreamUp } from "@contracts";
import { OPENAI_LIVE_STT_MODEL, providerOf } from "./provider";
import { createSentenceStream } from "./stream-text";
import { isPhantom } from "./stt";

/** What this file needs of a WebSocket. Tests pass a fake through `deps.socket`. */
export interface SocketLike {
  readyState: number;
  bufferedAmount: number;
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onerror: (() => void) | null;
  onclose: (() => void) | null;
}

export interface LiveTranscriber {
  /** false = this build never streams (STT_LIVE=off, no key, not OpenAI's /audio/transcriptions, no WebSocket). */
  readonly available: boolean;
  /** One call per port. `scope` tells tabs and frames apart; `post` sends to that port. */
  connect(scope: string, post: (m: StreamDown) => void): { message(m: StreamUp): void; disconnect(): void };
  /** Local mode or Fedo off: every socket is closed at once, nothing more is sent. */
  closeAll(): void;
}

/** Until `session.updated` (measured: 1.1–1.8 s). */
const OPEN_TIMEOUT_MS = 4000;
/** Audio frames waiting to be sent (6 s). More means the socket is not coming, or not keeping up. */
const BACKLOG_MAX = 60;
/** One 100 ms frame per 33 ms = 3x real time, the measured speed. */
const SEND_EVERY_MS = 33;
/** 1.5 s of exact zeros, the measured flush. One frame = 2400 samples PCM16 = 4800 zero bytes. */
const ZERO_FRAMES = 15;
const ZERO_FRAME = "A".repeat(6400);
/** The tap sends no silence. No frame for this long = the video is silent → flush the words still held back. */
const GAP_FLUSH_MS = 600;
/** After a pause: the text counts as complete when nothing came for this long behind the zeros… */
const SETTLE_QUIET_MS = 2000;
/** …and at the latest this long after them (measured: complete within 3 s). */
const SETTLE_MAX_MS = 4000;
/** `completed` came ~0.5 s after the commit. */
const COMMIT_WAIT_MS = 5000;
/** A paused session is kept this long (measured: 120 s idle, then accurate). */
const IDLE_CLOSE_MS = 120_000;
/** Per video and page load, zeros included (measured: one turn of 174 s). */
const MAX_STREAM_SEC = 170;
/** Not worth a socket. */
const MIN_LEFT_SEC = 5;
/** A word arrives about this long after it was sent… */
const LAG_MS = 1200;
/** …and never sooner than this. */
const LAG_MIN_MS = 1000;
/** The page takes a silent worker for a dead one; an `ack` every 2 s of audio tells it otherwise. */
const ACK_EVERY = 20;
/** Bytes the socket has not written yet. */
const BUFFERED_MAX = 512_000;
/** Audio from this far before the latest was heard already (replay, loop). */
const HEARD_BACK_SEC = 1.0;
/** A stock line counts as invented only with this much silence around it. */
const PHANTOM_GAP_MS = 5000;
const MAX_TRACKED = 50;
const FRAME_MS = 100;

const DELTA = "conversation.item.input_audio_transcription.delta";
const COMPLETED = "conversation.item.input_audio_transcription.completed";
const FAILED = "conversation.item.input_audio_transcription.failed";

type EndWhy = Extract<StreamDown, { type: "end" }>["why"];
interface Queued {
  pcm: string;
  /** video time at the end of the frame; zeros carry the time of the audio before them */
  t: number;
  zero: boolean;
}
interface Session {
  /** closed for good, in order: send what is queued, commit once, wait for the confirmed text */
  retire(why: EndWhy): void;
  /** closed at once: no zeros, no commit. With a reason the page is told `down`. */
  drop(reason?: "consent"): void;
  message(m: StreamUp): void;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
/** Server strings go to the log only when they look like an identifier. */
const token = (v: unknown) => (typeof v === "string" && /^[\w.-]{1,60}$/.test(v) ? v : "?");

export function createLiveTranscriber(
  config: AnalyzerConfig,
  deps: { socket?: (url: string, protocols: string[]) => SocketLike; allowed?: () => boolean } = {},
): LiveTranscriber {
  const allowed = deps.allowed ?? (() => true);
  const sessions = new Set<Session>();
  /** Seconds streamed per video. Outlives the session, so a video that is opened again cannot start at zero. */
  const spentByItem = new Map<string, number>();

  const available = () =>
    config.sttLive !== "off" &&
    !!config.sttApiKey &&
    !!config.sttApiUrl &&
    providerOf(config.sttApiUrl) === "openai" &&
    /\/audio\/transcriptions\/?$/.test(config.sttApiUrl) &&
    (!!deps.socket || typeof globalThis.WebSocket === "function");

  function connectSocket(): SocketLike {
    const url = `wss://${new URL(config.sttApiUrl!).host}/v1/realtime?intent=transcription`;
    // A service worker cannot set headers on a WebSocket: the key goes into the subprotocol list. Never log this list.
    const protocols = ["realtime", "openai-insecure-api-key." + config.sttApiKey];
    if (deps.socket) return deps.socket(url, protocols);
    return new globalThis.WebSocket(url, protocols) as unknown as SocketLike;
  }

  function closeAll() {
    for (const s of [...sessions]) s.drop("consent");
  }

  function open(scope: string, first: Extract<StreamUp, { type: "open" }>, post: (m: StreamDown) => void): Session | undefined {
    const key = `${scope}:${first.itemId}`;
    const claimed = typeof first.spentSec === "number" && Number.isFinite(first.spentSec) ? Math.max(0, first.spentSec) : 0;
    const before = Math.max(claimed, spentByItem.get(key) ?? 0);
    if (!available()) return void post({ type: "down", reason: "unconfigured", spentSec: before });
    if (!allowed()) return void post({ type: "down", reason: "consent", spentSec: before });
    if (MAX_STREAM_SEC - before <= MIN_LEFT_SEC) return void post({ type: "down", reason: "budget", spentSec: before });
    // One stream at a time (13 sockets at once: text 10–19 s late). The older video goes on with the upload path.
    for (const s of [...sessions]) s.retire("replaced");

    const openT = Number.isFinite(first.t) ? first.t : 0;
    const leftFrames = Math.round((MAX_STREAM_SEC - before) * 10);
    let state: "opening" | "live" | "ending" | "closed" = "opening";
    /** `session.updated` came: the socket takes audio */
    let ready = false;
    let socket: SocketLike | undefined;
    let configured = false;
    let endWhy: EndWhy = "closed";
    let committed = false;

    let paused = false;
    const queue: Queued[] = [];
    let queuedAudio = 0;
    /** frames appended so far, zeros included: 100 ms each */
    let sentFrames = 0;
    let audioSent = 0;
    let lastSendAt = -Infinity;
    /** audio ms sent → video time of that frame */
    const anchors: { ms: number; t: number }[] = [];
    let heardT = -Infinity;
    let lastT = openT;
    /** audio was queued behind the last zeros → the model still holds words back */
    let unflushed = false;
    /** when the last zero frame went out */
    let flushedAt: number | undefined;
    /** a `pause` waits for its `settled`. zerosAt is set once everything queued was sent. */
    let settling: { t: number; waited: boolean; zerosAt?: number } | undefined;

    /** the deltas of the one turn in arrival order, never edited */
    let raw = "";
    const sentences = createSentenceStream();
    const segT = new Map<number, number>();
    let lastSegT = openT;
    let lastDeltaAt: number | undefined;
    /** sentences that began after PHANTOM_GAP_MS without text (or as the very first) */
    const alone = new Set<number>();
    const withdrawn = new Set<number>();

    let openTimer: ReturnType<typeof setTimeout> | undefined;
    let pumpTimer: ReturnType<typeof setTimeout> | undefined;
    let gapTimer: ReturnType<typeof setTimeout> | undefined;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    let commitTimer: ReturnType<typeof setTimeout> | undefined;

    const now = () => Date.now();
    const spentSec = () => round1(before + sentFrames / 10);
    function note() {
      spentByItem.delete(key); // re-insert → Map order = least recently used first
      spentByItem.set(key, spentSec());
      if (spentByItem.size > MAX_TRACKED) spentByItem.delete(spentByItem.keys().next().value!);
    }

    /** Video time of the audio that had been sent after `ms` of the stream. */
    function tAt(ms: number): number {
      if (!anchors.length) return lastT;
      let lo = 0;
      let hi = anchors.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (anchors[mid]!.ms >= ms) hi = mid;
        else lo = mid + 1;
      }
      return anchors[lo]!.t;
    }

    function teardown() {
      state = "closed";
      for (const timer of [openTimer, pumpTimer, gapTimer, settleTimer, idleTimer, commitTimer]) clearTimeout(timer);
      openTimer = pumpTimer = gapTimer = settleTimer = idleTimer = commitTimer = undefined;
      queue.length = 0;
      queuedAudio = 0;
      settling = undefined;
      sessions.delete(self);
      note();
      if (socket) {
        socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
        try {
          socket.close();
        } catch {
          // already gone
        }
      }
    }

    /**
     * Anything that breaks. There is no reconnect: a new stream in mid-speech garbles 3–4 s, the upload path does not.
     * While the session was being closed in order, the page still gets its `end`, marked as not confirmed.
     */
    function fail(what: string) {
      if (state === "closed") return;
      const ending = state === "ending";
      console.warn(`[fedo:ai] live stt stopped: ${what}`);
      teardown();
      post(ending ? { type: "end", why: endWhy, spentSec: spentSec(), complete: false } : { type: "down", reason: "failed", spentSec: spentSec() });
    }

    function send(event: unknown): boolean {
      try {
        socket!.send(JSON.stringify(event));
        return true;
      } catch {
        fail("send refused");
        return false;
      }
    }

    // ── audio out: one path for audio and zeros ─────────────────────────────────────────

    function pump() {
      if (pumpTimer === undefined && ready && state !== "closed") step();
    }

    function step() {
      pumpTimer = undefined;
      if (state === "closed") return;
      if (!queue.length) return drained();
      const wait = lastSendAt + SEND_EVERY_MS - now();
      if (wait > 0) {
        pumpTimer = setTimeout(step, wait);
        return;
      }
      // The fetch gate of the background does not see sockets: Local mode is checked here, before every frame.
      if (!allowed()) return closeAll();
      if (socket!.bufferedAmount > BUFFERED_MAX) return fail("socket does not drain");
      const frame = queue.shift()!;
      if (!send({ type: "input_audio_buffer.append", audio: frame.pcm })) return;
      lastSendAt = now();
      sentFrames++;
      anchors.push({ ms: sentFrames * FRAME_MS, t: frame.t });
      if (frame.zero) flushedAt = lastSendAt;
      else {
        queuedAudio--;
        if (++audioSent % ACK_EVERY === 0) {
          note();
          post({ type: "ack", spentSec: spentSec() });
        }
      }
      if (queue.length) pumpTimer = setTimeout(step, SEND_EVERY_MS);
      else drained();
    }

    /** Everything queued is with the provider. */
    function drained() {
      if (state === "ending") return commit();
      if (settling && settling.zerosAt === undefined) {
        settling.zerosAt = settling.waited ? now() : (flushedAt ?? now());
        settle();
      }
    }

    function flush() {
      const room = leftFrames - sentFrames - queue.length;
      for (let i = 0; i < Math.min(ZERO_FRAMES, room); i++) queue.push({ pcm: ZERO_FRAME, t: lastT, zero: true });
      unflushed = false;
    }

    function armGap() {
      clearTimeout(gapTimer);
      gapTimer = setTimeout(() => {
        gapTimer = undefined;
        // Still opening: nothing was appended yet, so there is nothing to flush. Armed again once the socket is live.
        if (state !== "live" || !unflushed || paused) return;
        flush();
        pump();
      }, GAP_FLUSH_MS);
    }

    function audio(m: Extract<StreamUp, { type: "audio" }>) {
      if (state === "ending" || state === "closed") return;
      if (typeof m.pcm !== "string" || !m.pcm || !Number.isFinite(m.t)) return;
      if (m.t < heardT - HEARD_BACK_SEC) return;
      if (!allowed()) return closeAll();
      if (sentFrames + queue.length + 1 > leftFrames) return retire("budget");
      queue.push({ pcm: m.pcm, t: m.t, zero: false });
      if (++queuedAudio > BACKLOG_MAX) return fail("backlog");
      heardT = Math.max(heardT, m.t);
      lastT = m.t;
      paused = false;
      unflushed = true;
      clearTimeout(settleTimer);
      clearTimeout(idleTimer);
      settleTimer = idleTimer = undefined;
      settling = undefined;
      armGap();
      pump();
    }

    // ── pause: flush, then tell the page when the text is complete. Same turn, no commit ──

    function pause(m: Extract<StreamUp, { type: "pause" }>) {
      if (state === "ending" || state === "closed") return;
      paused = true;
      clearTimeout(gapTimer);
      clearTimeout(settleTimer);
      clearTimeout(idleTimer);
      gapTimer = settleTimer = idleTimer = undefined;
      if (unflushed) flush();
      settling = { t: Number.isFinite(m.t) ? m.t : lastT, waited: queue.length > 0 };
      if (queue.length) pump();
      else drained();
    }

    function settle() {
      settleTimer = undefined;
      if (!settling || settling.zerosAt === undefined || state === "closed") return;
      const due = Math.min(Math.max(settling.zerosAt, lastDeltaAt ?? 0) + SETTLE_QUIET_MS, settling.zerosAt + SETTLE_MAX_MS);
      if (due > now()) {
        // Deltas that arrive meanwhile move `due`; it is worked out again when this fires.
        settleTimer = setTimeout(settle, due - now());
        return;
      }
      const t = settling.t;
      settling = undefined;
      closeOpenSentence();
      note();
      post({ type: "settled", t, spentSec: spentSec() });
      idleTimer = setTimeout(() => retire("idle"), IDLE_CLOSE_MS);
    }

    // ── closed for good ─────────────────────────────────────────────────────────────────

    function retire(why: EndWhy) {
      if (state === "ending" || state === "closed") return;
      state = "ending";
      endWhy = why;
      for (const timer of [gapTimer, settleTimer, idleTimer]) clearTimeout(timer);
      gapTimer = settleTimer = idleTimer = undefined;
      settling = undefined;
      // Nothing appended and nothing waiting: there is no turn to confirm.
      if (!queue.length && sentFrames === 0) return finish();
      // Still opening: the open timeout is running; the queue goes out once the socket takes audio.
      pump();
    }

    /** Exactly one per session. Only reached with audio appended: a session without any ends in retire(). */
    function commit() {
      if (committed) return;
      committed = true;
      if (!send({ type: "input_audio_buffer.commit" })) return;
      commitTimer = setTimeout(() => fail("no completed after the commit"), COMMIT_WAIT_MS);
    }

    function finish() {
      closeOpenSentence();
      teardown();
      post({ type: "end", why: endWhy, spentSec: spentSec(), complete: true });
    }

    // ── text in ─────────────────────────────────────────────────────────────────────────

    function onDelta(delta: string) {
      const at = now();
      const gap = lastDeltaAt === undefined || at - lastDeltaAt >= PHANTOM_GAP_MS;
      const wasOpen = sentences.open()?.seg;
      raw += delta;
      lastDeltaAt = at;
      const updates = sentences.push(delta);
      const nowOpen = sentences.open()?.seg;
      const sentMs = sentFrames * FRAME_MS;
      // An upper bound of how far the text has come: the word cannot be younger than the shortest lag.
      const upTo = round1(tAt(sentMs - LAG_MIN_MS));
      let firstNew = true;
      for (const u of updates) {
        let t = segT.get(u.seg);
        if (t === undefined) {
          // Fixed at the first word of a sentence. The first sentence starts where the stream started.
          t = u.seg === 0 ? openT : Math.max(openT, round1(Math.max(lastSegT + 0.1, tAt(sentMs - LAG_MS))));
          segT.set(u.seg, t);
          lastSegT = t;
          if (gap && firstNew) alone.add(u.seg);
          firstNew = false;
        }
        withdrawn.delete(u.seg);
        post({ type: "text", seg: u.seg, text: u.text, t, upTo });
        // Music makes speech models write stock lines ("Thanks for watching."). One that has silence on both
        // sides was not said by anyone: its sentence is withdrawn. Right after speech the same line is kept.
        const closedLate = u.seg !== nowOpen && u.seg === wasOpen && gap;
        if (closedLate && alone.has(u.seg) && isPhantom(u.text)) withdraw(u.seg, t, upTo);
      }
    }

    function withdraw(seg: number, t: number, upTo: number) {
      withdrawn.add(seg);
      post({ type: "text", seg, text: "", t, upTo });
    }

    /** Settle and end close the sentence that no next word closed. Only the stock-line rule has to act on that. */
    function closeOpenSentence() {
      const last = sentences.open();
      if (!last || withdrawn.has(last.seg) || !alone.has(last.seg) || !isPhantom(last.text)) return;
      withdraw(last.seg, segT.get(last.seg) ?? lastSegT, round1(tAt(sentFrames * FRAME_MS - LAG_MIN_MS)));
    }

    function onCompleted(transcript: unknown) {
      // The deltas are the text. `completed` only says "nothing more comes", and may carry a rest the deltas lack.
      if (typeof transcript === "string" && transcript !== raw) {
        if (transcript.startsWith(raw)) onDelta(transcript.slice(raw.length));
        else console.warn("[fedo:ai] live stt: the completed transcript differs from the deltas → the deltas are kept");
      }
      if (state !== "closed") finish();
    }

    function onSocketMessage(data: unknown) {
      if (state === "closed" || typeof data !== "string") return;
      let event: { type?: unknown; delta?: unknown; transcript?: unknown; error?: { type?: unknown; code?: unknown } };
      try {
        event = JSON.parse(data);
      } catch {
        return;
      }
      if (!event || typeof event !== "object") return;
      switch (event.type) {
        case "session.created":
          if (configured) return;
          configured = true;
          // turn_detection null: no server-side turns, the video is one turn. No delay, noise_reduction or prompt
          // (measured: no gain, or worse).
          send({
            type: "session.update",
            session: {
              type: "transcription",
              audio: {
                input: {
                  format: { type: "audio/pcm", rate: 24000 },
                  transcription: { model: OPENAI_LIVE_STT_MODEL, languages: ["en", "de"] },
                  turn_detection: null,
                },
              },
            },
          });
          return;
        case "session.updated":
          if (ready) return;
          ready = true;
          clearTimeout(openTimer);
          openTimer = undefined;
          if (state === "opening") {
            state = "live";
            post({ type: "ready" });
            if (unflushed && !paused) armGap();
          }
          pump();
          return;
        case DELTA:
          if (typeof event.delta === "string" && event.delta) onDelta(event.delta);
          return;
        case COMPLETED:
          if (state === "ending" && committed) onCompleted(event.transcript);
          return;
        case FAILED:
          return fail(`transcription failed ${token(event.error?.type)}/${token(event.error?.code)}`);
        case "error":
          return fail(`server error ${token(event.error?.type)}/${token(event.error?.code)}`);
      }
    }

    function message(m: StreamUp) {
      if (m.type === "audio") audio(m);
      else if (m.type === "pause") pause(m);
      else if (m.type === "close") retire("closed");
      // "ping": nothing to do. The port message itself keeps the service worker (and with it the socket) alive.
    }

    const self: Session = {
      retire,
      message,
      drop(reason) {
        if (state === "closed") return;
        teardown();
        if (reason) post({ type: "down", reason, spentSec: spentSec() });
      },
    };
    sessions.add(self);
    try {
      socket = connectSocket();
    } catch {
      fail("socket refused");
      return undefined;
    }
    socket.onopen = null; // the server speaks first (`session.created`)
    socket.onmessage = (e) => onSocketMessage(e.data);
    socket.onerror = () => fail("socket error");
    socket.onclose = () => fail("socket closed");
    openTimer = setTimeout(() => fail("open timeout"), OPEN_TIMEOUT_MS);
    return self;
  }

  return {
    get available() {
      return available();
    },
    connect(scope, post) {
      // One port = one listening session of one video: a second `open` on the same port is not a new session.
      let opened = false;
      let session: Session | undefined;
      return {
        message(m) {
          if (!m || typeof m !== "object") return;
          if (m.type !== "open") return session?.message(m);
          if (opened) return;
          opened = true;
          session = open(scope, m, post);
        },
        disconnect() {
          // Tab closed, navigation, or the page dropped the session: no zeros, no commit, nobody left to tell.
          session?.drop();
        },
      };
    },
    closeAll,
  };
}
