/**
 * Video audio and frame capture, shared by the feeds.
 *
 * The page itself listens to the <video> that is playing: `video.captureStream()` gives us its audio
 * without tab capture, without a microphone and without an extra permission. Every CHUNK_MS we hand a
 * finished piece of audio to the sink as 16 kHz mono WAV; the glue sends it to speech-to-text and the
 * text flows into the normal transcript pipeline (timeline, LIVE badge, throttled analysis).
 *
 * Only the video that is playing AND on screen is captured. Silent chunks are dropped locally (nothing is sent).
 * A muted player (or one at volume 0) is NOT silent for the capture: measured in Chromium (2026-12-09), a muted
 * <video> hands `captureStream()` its sound at full level. So this file decides by the player's own state, not by
 * what the browser delivers: a piece is sent only when the player was audible from its first to its last moment, and
 * the live tap and the whole-session recorder run only while it is audible. An autoplaying muted feed costs nothing.
 *
 * Contra: the sink always learns where a video stands. Audible and captured → `onListening`. Muted → an empty piece
 * that is not the end, at once and again for every muted piece; un-muting is announced with `onListening`. Not
 * capturable → `onAudioUnavailable(id, why)`: "browser", "protected", "silent", or "local" (Local mode: nothing is
 * captured at all, and the playing video is looked at again every 500 ms until the mode changes).
 *
 * The final pass: words get lost where a piece is cut by the timer. So a second recorder hears the whole listening
 * session, and when the session is over its audio is handed to the sink once more in one piece (`whole: true`), whose
 * text replaces the text of the pieces. Only for sessions where that can gain something (see sendWhole).
 */
import type { AudioChunk, ScraperSink } from "@contracts";
import { debug } from "./observe";
import { videoAttachmentOf, videoItemIdOf } from "./platforms/media";
import { createMeter, type Meter } from "./audio-level";
import { createPcmTap, type PcmTap } from "./audio-pcm";
import { createFrameSampler } from "./video-frames";
import { createTextFrameSampler } from "./video-text-frames";

/** `captureStream()` is not in TypeScript's DOM lib yet, but shipped in Chrome since 53. */
type CapturableVideo = HTMLVideoElement & { captureStream?: () => MediaStream; mozCaptureStream?: () => MediaStream };

/** Longest piece of audio per request. Usually a piece ends earlier, in a pause (see PAUSE_*). */
const CHUNK_MS = 8_000;
/** The first piece is shorter so the first scores appear after ~5 s instead of ~10 s. */
const FIRST_CHUNK_MS = 4_000;
/**
 * Cutting in pauses (audio-level.ts): once a piece is MIN_CHUNK_MS long, it ends at the first moment the speaker
 * stops (PAUSE_POLLS quiet polls in a row = a pause between sentences), instead of running to a fixed length and
 * cutting a word in two. A piece that holds whole sentences is heard better, and shorter pieces mean the text
 * arrives sooner.
 *
 * Measured in Chromium, same clip, 3 runs each (words right of 50 · longest wait from speaking to text):
 *   fixed lengths   46 46 46   9.0–9.5 s
 *   3 polls         44 48 46   7.6–8.3 s   (misses the short pauses of a fast speaker)
 *   2 polls         48 48 48   5.2–5.4 s   ← chosen: every piece was one whole sentence
 * Only real pauses count. Ending a long piece in the gap between two words instead was tried and dropped: the text
 * came ~2 s sooner but the word after the cut was misheard more often (44 → 42–44 of 50 with music under the voice).
 * Videos with music under the voice have no quiet moment → they keep the fixed lengths, as before.
 * Details: docs/plan/reports/live-speed.md
 */
const MIN_CHUNK_MS = 2_500;
const PAUSE_POLL_MS = 100;
const PAUSE_POLLS = 2;
/** quiet = below this share of the piece's own average loudness (and never above PAUSE_FLOOR_RMS for a loud video) */
const PAUSE_SHARE = 0.25;
const PAUSE_FLOOR_RMS = 0.004;
/**
 * Stop after this much audio per video → a 30-minute stream doesn't turn into 200 API calls. Counted per item across
 * all its captures (see `sentByItem`): scrolling a little, the volume slider or pause/play start a new capture, not a
 * new budget.
 */
const MAX_SEC = 180;
/**
 * The longest listening session (seconds of sound, not of video) that is sent once more in one piece. Its answer has
 * to be back within the 28 s the speech-to-text request may take (ai/stt.ts: a browser limit), upload included:
 * 90 s are 2.9 MB of WAV. Measured so far: 19 s of audio answered in 1.6–3.7 s; nothing longer was measured, so this
 * is a careful guess and not MAX_SEC. A session that runs longer gives its recording up and keeps the text of its
 * pieces, so no more than this much opus is ever held either.
 */
const WHOLE_MAX_SEC = 90;
/**
 * A session that lasted this many times longer than what was sent of it was mostly silent (a muted stretch, music
 * without a voice between two sentences): sent whole, the silence would be uploaded with it.
 */
const WHOLE_MAX_STRETCH = 1.5;
/**
 * A piece that covers this much more video time than its length allows means the viewer jumped ahead. The session's
 * audio then no longer matches its range t0..t1 (the glue replaces the text in that range), so it is not sent whole.
 */
const JUMP_SLACK_SEC = 2;
const SAMPLE_RATE = 16_000;
/** A video that cannot be listened to YET (no post matched, no audio track) is tried again this often… */
const START_RETRIES = 40;
/** …this far apart (40 × 500 ms = the first 20 s of a video). */
const START_RETRY_MS = 500;
/** RMS below this = silence (muted at the source, or no speech) → chunk is not sent. */
const SILENCE_RMS = 0.004;
/**
 * v0.5: a jump back to the start is "the feed started the video over" only when the video had played to within this
 * many seconds of its end. From anywhere else it is the viewer going back, and the video is still to be heard.
 */
const LOOP_FROM_END_SEC = 1;

/** Contra: why a video cannot be heard, as far as this file finds out ("embedded" is said by the page scraper). */
type Unheard = "browser" | "protected" | "silent" | "local";
/** Why a start has to be tried again: no post matched yet, no audio track yet, or the reader is in Local mode. */
type NotYet = "post" | "track" | "local";

/**
 * Contra: can the reader hear this video right now? A muted player (X starts every video muted) or one turned down
 * to zero delivers only silence. Players without these properties (older fakes) count as audible.
 */
const audible = (v: HTMLVideoElement) => !v.muted && (v.volume ?? 1) > 0;

/** The recorder that hears one listening session from its start to its end, next to the recorders of the pieces. */
interface Whole {
  recorder: MediaRecorder;
  /** opus as the recorder hands it over; nothing is decoded before the session is over */
  parts: Blob[];
  /** video time where the session began */
  t0: number;
  /** gives the recording up when the session runs longer than WHOLE_MAX_SEC */
  timer: ReturnType<typeof setTimeout>;
  /** resolves once the stopped recorder has handed over its data */
  stopped: Promise<void>;
}

interface Capture {
  itemId: string;
  video: HTMLVideoElement;
  stream: MediaStream;
  /** Firefox (mozCaptureStream): no level meter and no live tap */
  firefox: boolean;
  recorder?: MediaRecorder;
  chunkTimer?: ReturnType<typeof setTimeout>;
  pauseTimer?: ReturnType<typeof setTimeout>;
  meter?: Meter;
  /** v0.5: the same audio as a run of 100 ms frames for live speech-to-text, next to the recorder (audio-pcm.ts) */
  tap?: PcmTap;
  /** pieces started so far */
  pieces: number;
  closePlayback?: () => void;
  t0: number;
  sentSec: number;
  stopped: boolean;
  /** stopped because the video ended (not just paused / scrolled away) */
  ending: boolean;
  /** v0.5: the live tap saw the video start over. The recorder cannot tell from the times when the running piece began before the point the video jumped to. */
  looped?: boolean;
  /** the whole session, recorded next to the pieces; gone once it was sent or given up */
  whole?: Whole;
  /** pieces that went out with audio in them */
  sent: number;
  /** Contra: some piece was recorded while the reader could hear the video. A pass that was muted all the way is not "heard". */
  heard: boolean;
  /** Contra: what the reader could hear at the last look (capture start or `volumechange`), so each mute and un-mute is told once */
  audible: boolean;
  /** the running piece began audible and no mute came since: only such a piece is decoded and sent */
  pieceHeard: boolean;
  /** counts the un-mutes: `sent`, `sentSec` and `cut` describe the pieces since the last one (what the whole recording holds) */
  session: number;
  /** a piece that was sent was ended by the fixed timer while the capture went on: the cut may have split a word */
  cut: boolean;
  /** the viewer jumped ahead in the video during this session (see JUMP_SLACK_SEC) */
  jumped?: boolean;
  /** settles when every piece handed to emit() so far has reached the sink */
  emitted: Promise<unknown>;
}

/** One global watcher per page: media events don't bubble, but they can be caught in the capture phase. */
export function watchVideos(sink: ScraperSink): () => void {
  const wantsAudio = !!(sink.onAudio || sink.onAudioUnavailable);
  if ((!wantsAudio && !sink.onFrames && !sink.onTextFrames) || typeof IntersectionObserver === "undefined") return () => {};
  const captures = new Map<HTMLVideoElement, Capture>();
  /**
   * Videos that were heard to their end (value: the post they showed). A feed plays every video in a loop; the second
   * round says nothing new, and listening again would transcribe, and pay for, the same words for as long as someone
   * keeps watching. A player that is reused for the next post shows another id and is listened to as usual.
   */
  const heardToTheEnd = new WeakMap<HTMLVideoElement, string>();
  /** Seconds of audio sent per item, across all its captures: the MAX_SEC budget. Outlives a capture, unlike `cap.sentSec`. */
  const sentByItem = new Map<string, number>();
  const budgetUsedUp = (itemId: string) => (sentByItem.get(itemId) ?? 0) >= MAX_SEC;
  /** items whose audio can never be captured here ("browser", "protected"): nothing more is said about them */
  const unavailable = new Set<string>();
  /** reasons already told to the sink, as `why|itemId` */
  const told = new Set<string>();
  /** items for which the Local-mode line was already written to the log */
  const localLogged = new Set<string>();
  /** the stop function below was called: a whole session that is still being decoded is not handed out anymore */
  let torndown = false;
  // Up to two samplers behind one handle: the single set for the AI-generated check, and (v0.4) the running single
  // frames for reading text shown in the video. Both only draw the picture; neither touches the audio capture below.
  const samplers = [
    sink.onFrames ? createFrameSampler((result) => sink.onFrames?.(result), videoAttachmentOf) : undefined,
    sink.onTextFrames ? createTextFrameSampler((result) => sink.onTextFrames?.(result), videoAttachmentOf) : undefined,
  ].filter((s): s is Sampler => !!s);
  const frames = samplers.length ? all(samplers) : undefined;
  /** video stills are of use only when something may leave the browser (Cloud mode); an older glue without the question: yes */
  const stillsWanted = () => sink.networkAllowed?.() !== false;
  const onscreen = new Set<HTMLVideoElement>();

  const visible = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const video = e.target as HTMLVideoElement;
        if (e.intersectionRatio >= 0.5) {
          // Stills only when they may leave the browser: in Local mode the glue drops them (no frame is checked or read),
          // so drawing and JPEG-encoding them would be work on the page for nothing.
          if (frames && stillsWanted() && !video.paused && !video.ended) {
            onscreen.add(video);
            frames.play(video);
          }
          if (!video.paused) start(video);
        } else {
          onscreen.delete(video);
          frames?.pause(video);
          stop(video, true);
        }
      }
    },
    { threshold: [0, 0.5, 1] },
  );

  /** The item's anchor or one of its roots; a video in an ad box of a web page belongs to no item (platforms/media.ts). */
  const itemIdOf = videoItemIdOf;

  /**
   * Says once per item and reason why its video is not heard. "browser" and "protected" are final for the item;
   * "local" and "silent" may be followed by a normal capture (the reader switches to Cloud, the player gets a track).
   */
  function reportUnavailable(itemId: string, why: Unheard) {
    if (!sink.onAudioUnavailable || unavailable.has(itemId)) return;
    const key = `${why}|${itemId}`;
    if (told.has(key)) return;
    told.add(key);
    if (why === "browser" || why === "protected") unavailable.add(itemId);
    sink.onAudioUnavailable(itemId, why);
  }

  /** "Muted" is not a reason but a notice: an empty piece that is not the end. The glue shows "muted" for every one of them. */
  function mutedNotice(cap: { itemId: string; video: HTMLVideoElement }, t0: number, t1: number) {
    sink.onAudio?.({ itemId: cap.itemId, audio: "", mime: "audio/wav", t0, t1, durationSec: duration(cap.video), ended: false });
  }

  /**
   * "Not yet" is not "never": a feed starts playing a video before the scraper has matched it to a post (TikTok's
   * first video autoplays while its id is still on the way), and a player that is still loading has no audio track
   * yet. Measured on tiktok.com: without a second look, the video the user is watching was never listened to.
   * So a start that could not happen yet is tried again while the video keeps playing on screen.
   */
  const retries = new Map<HTMLVideoElement, { timer: ReturnType<typeof setTimeout>; left: number }>();
  function forget(video: HTMLVideoElement) {
    const pending = retries.get(video);
    if (pending) clearTimeout(pending.timer);
    retries.delete(video);
  }
  function tryAgain(video: HTMLVideoElement, why: NotYet, itemId?: string) {
    const left = retries.get(video)?.left ?? START_RETRIES;
    forget(video);
    // Local mode is not a failed start: looking again costs none of the tries, so a switch to Cloud takes effect on the
    // video that is playing, however long it has been playing.
    const counts = why !== "local";
    if (counts && left <= 0) {
      if (!itemId) debug("NO POST for a playing video");
      else {
        debug("NO AUDIO TRACK", itemId);
        reportUnavailable(itemId, "silent");
      }
      return;
    }
    const timer = setTimeout(() => {
      retries.set(video, { timer, left: counts ? left - 1 : left });
      if (!captures.has(video) && !video.paused && !video.ended && video.isConnected !== false && isOnScreen(video)) start(video);
      else forget(video);
    }, START_RETRY_MS);
    retries.set(video, { timer, left });
  }

  function start(video: HTMLVideoElement) {
    if (!wantsAudio || captures.has(video)) return;
    const itemId = itemIdOf(video);
    if (!itemId) return tryAgain(video, "post");
    if (heardToTheEnd.get(video) === itemId) return;
    // The budget of this item is used up: no stream, no recorder and no tap are built for it again.
    if (budgetUsedUp(itemId)) return;
    // Local mode first: nothing may leave the browser, so nothing is captured either. Say so, and look again while the
    // video keeps playing on screen.
    if (sink.networkAllowed?.() === false) {
      if (!localLogged.has(itemId)) {
        localLogged.add(itemId);
        debug("LOCAL MODE, not listening", itemId);
      }
      reportUnavailable(itemId, "local");
      return tryAgain(video, "local", itemId);
    }
    told.delete(`local|${itemId}`); // allowed (again): a later switch back to Local is told anew
    const capturable = video as CapturableVideo;
    if (typeof MediaRecorder !== "function") return reportUnavailable(itemId, "browser");
    const firefox = typeof capturable.captureStream !== "function";
    const captureStream = firefox ? capturable.mozCaptureStream : capturable.captureStream;
    if (typeof captureStream !== "function" || (firefox && typeof AudioContext === "undefined")) return reportUnavailable(itemId, "browser");
    if (!sink.onAudio) return;
    let stream: MediaStream;
    let captured: MediaStream | undefined;
    let closePlayback: (() => void) | undefined;
    try {
      captured = captureStream.call(video);
      const tracks = captured.getAudioTracks();
      if (!tracks.length) {
        // A muted or still-loading player may supply tracks on a later attempt.
        if (firefox) captured.getTracks().forEach((track) => track.stop());
        return tryAgain(video, "track", itemId);
      }
      stream = new MediaStream(tracks);
      if (firefox) closePlayback = routeFirefoxAudio(video, stream, captured);
    } catch (e) {
      if (firefox) captured?.getTracks().forEach((track) => track.stop());
      debug("captureStream failed", e);
      reportUnavailable(itemId, "protected");
      return;
    }
    forget(video);
    // Chromium only: Firefox already routes this stream through its own AudioContext (see routeFirefoxAudio).
    const meter = firefox ? undefined : createMeter(stream);
    const hears = audible(video);
    const cap: Capture = { itemId, video, stream, firefox, closePlayback, meter, pieces: 0, t0: video.currentTime, sentSec: 0, stopped: false, ending: false, sent: 0, heard: false, audible: hears, pieceHeard: hears, session: 0, cut: false, emitted: Promise.resolve() };
    captures.set(video, cap);
    if (hears) {
      sink.onListening?.(itemId, duration(video));
      debug("LISTENING", itemId);
    } else {
      // Told at once, not after the first piece: the reader learns in second 0 that turning the sound on is all it takes.
      debug("MUTED", itemId);
      mutedNotice(cap, video.currentTime, video.currentTime);
    }
    // The live frames and the whole-session recorder only while the reader can hear the video (see the header).
    // The tap before record(), which may already stop the capture again.
    if (hears) tap(cap);
    record(cap);
    if (!cap.stopped && hears) recordWhole(cap);
  }

  /**
   * v0.5, Chromium only: the live frames, IN ADDITION to the pieces. Asked per capture and per un-mute, so a switch
   * from Local to Cloud takes effect at the next play. Never built for a muted player: its sound would be streamed.
   */
  function tap(cap: Capture) {
    const { video, itemId } = cap;
    if (cap.firefox || !sink.onAudioFrame || sink.networkAllowed?.() === false) return;
    cap.tap = createPcmTap(
      cap.stream,
      video,
      itemId,
      // The contract promises: never called while networkAllowed() is false. "false" ends the frames of this capture.
      (frame) => (sink.networkAllowed?.() === false ? false : sink.onAudioFrame!(frame)),
      (why, heardTo) => {
        debug("TAP gave up", itemId, why);
        const end = duration(video);
        if (why === "jump" && video.currentTime < 1 && end !== undefined && heardTo >= end - LOOP_FROM_END_SEC) {
          // The feed started the video over. The tap sees that at once, the recorder only when its piece runs out,
          // and not at all while that piece began before the point the video jumped to (see `looped` below): close
          // the video now, and do not listen to the second round.
          cap.looped = true;
          if (cap.heard) heardToTheEnd.set(video, itemId); // a pass that was muted all the way is still to be heard
          stop(video, true, "ended");
        } else if (why !== "refused") cap.tap?.close("failed"); // a seek, a viewer going back, a hole: the frames end, the pieces go on
      },
    );
  }

  /**
   * The second recorder of a capture: it runs from the start of the session to its end, across the cuts between the
   * pieces. It is an extra: when it cannot be built or started, the pieces go on without it.
   */
  function recordWhole(cap: Capture) {
    try {
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(cap.stream, { mimeType: "audio/webm;codecs=opus" });
      } catch {
        recorder = new MediaRecorder(cap.stream);
      }
      const parts: Blob[] = [];
      recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);
      const stopped = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
        recorder.onerror = () => resolve();
      });
      recorder.start();
      const timer = setTimeout(() => dropWhole(cap, `longer than ${WHOLE_MAX_SEC} s`), WHOLE_MAX_SEC * 1000);
      // Where the video stands now: the capture's start, or the un-mute (the piece cut by it may not have stopped yet).
      cap.whole = { recorder, parts, t0: cap.video.currentTime, timer, stopped };
    } catch (e) {
      debug("AUDIO WHOLE not recorded", cap.itemId, e);
    }
  }

  /** Lets go of the session's recording without sending it (a failure, a teardown, a session that got too long). */
  function dropWhole(cap: Capture, why?: string) {
    const whole = cap.whole;
    if (!whole) return;
    cap.whole = undefined;
    clearTimeout(whole.timer);
    whole.recorder.ondataavailable = null;
    try {
      if (whole.recorder.state === "recording") whole.recorder.stop();
    } catch {
      // already stopped by the browser (its tracks ended)
    }
    whole.parts.length = 0;
    if (why) debug("AUDIO WHOLE skipped", cap.itemId, why);
  }

  /**
   * The session is over at video time t1: stop its recorder now, and once the last piece has reached the sink, hand
   * the whole session over once more in one piece. A second upload costs as much as the pieces did, so it only
   * happens when it can gain something: at least two pieces were sent and at least one of them was cut by the timer
   * (pieces that all ended in a pause or with the session lost no word at a cut), the session was not mostly silence
   * (WHOLE_MAX_STRETCH) and not longer than WHOLE_MAX_SEC, and the reader allows the network.
   *
   * A video that starts over: the recorder stops when the capture learns of the loop, like the last piece. With the
   * live tap that is at once; without it, when the running piece runs out, so up to one piece length of the second
   * round is in the recording (and in the last piece, as before).
   */
  async function sendWhole(cap: Capture, t1: number) {
    const whole = cap.whole;
    if (!whole) return;
    cap.whole = undefined;
    clearTimeout(whole.timer);
    try {
      if (whole.recorder.state === "recording") whole.recorder.stop();
      await Promise.all([whole.stopped, cap.emitted]);
      const why = torndown
        ? "scraper stopped"
        : cap.sent < 2
          ? "fewer than two pieces sent"
          : !cap.cut
            ? "no piece was cut by the timer"
            : cap.jumped || t1 <= whole.t0
              ? "the viewer jumped in the video"
              : t1 - whole.t0 > WHOLE_MAX_STRETCH * cap.sentSec
                ? "mostly silent"
                : sink.networkAllowed?.() === false
                  ? "network not allowed"
                  : undefined;
      if (why) return debug("AUDIO WHOLE skipped", cap.itemId, why);
      const wav = await toWav(await new Blob(whole.parts, { type: whole.recorder.mimeType }).arrayBuffer());
      if (!wav || torndown) return debug("AUDIO WHOLE skipped", cap.itemId, wav ? "scraper stopped" : "silent");
      debug("AUDIO WHOLE", cap.itemId, `${whole.t0.toFixed(1)}–${t1.toFixed(1)}s`, `${Math.round(wav.byteLength / 1024)} kB`);
      sink.onAudio?.({ itemId: cap.itemId, audio: base64(wav), mime: "audio/wav", t0: whole.t0, t1, durationSec: duration(cap.video), ended: true, whole: true });
    } catch (e) {
      debug("AUDIO WHOLE failed", cap.itemId, e);
    } finally {
      whole.parts.length = 0;
    }
  }

  /** Each chunk gets its own MediaRecorder: only a stopped recorder yields a complete, decodable file. */
  function record(cap: Capture) {
    if (cap.stopped) return;
    if (budgetUsedUp(cap.itemId)) {
      // Budget used up: tell the glue we are done, otherwise the UI waits for an end that never comes.
      stop(cap.video, true, "ended");
      return;
    }
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(cap.stream, { mimeType: "audio/webm;codecs=opus" });
    } catch {
      try {
        recorder = new MediaRecorder(cap.stream);
      } catch {
        stop(cap.video, false, "failed");
        reportUnavailable(cap.itemId, "protected");
        return;
      }
    }
    cap.recorder = recorder;
    cap.t0 = cap.video.currentTime;
    cap.pieceHeard = audible(cap.video); // a mute during the piece takes it back (onVolume)
    if (cap.pieceHeard) cap.heard = true;
    const parts: Blob[] = [];
    /** this piece was ended by the fixed timer, not by a pause or by the end of the capture */
    let byTimer = false;
    recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);
    recorder.onstop = () => {
      clearTimeout(cap.pauseTimer);
      const t1 = cap.video.currentTime;
      // Looping players (TikTok always, X for short clips) never fire "ended": the time just jumps back.
      // One pass is all there is to hear → treat the jump as the end instead of re-listening for 3 minutes.
      // A piece that began before the point the video jumped to (a clip shorter than its first piece) looks like any
      // other piece by its times; then only the tap's word says that it ran to the video's end.
      const looped = cap.looped || t1 < cap.t0;
      const ended = cap.ending || cap.video.ended || looped;
      // Only a pass the reader could hear counts: a video that autoplayed muted to its end is listened to after un-mute or replay.
      if ((looped || cap.video.ended) && cap.heard) heardToTheEnd.set(cap.video, cap.itemId);
      if (ended && captures.get(cap.video) === cap) {
        cap.stopped = true;
        captures.delete(cap.video);
        cap.closePlayback?.();
        cap.meter?.close();
        cap.tap?.close("ended");
      }
      const end = looped ? (duration(cap.video) ?? cap.t0) : t1;
      // Audible from its first to its last moment. Anything else is not decoded and not sent, and is in no whole recording.
      const heard = cap.pieceHeard && audible(cap.video);
      if (heard && t1 - cap.t0 > (CHUNK_MS / 1000) * Math.max(1, cap.video.playbackRate || 1) + JUMP_SLACK_SEC) cap.jumped = true;
      const cut = byTimer && !cap.stopped && !ended;
      cap.emitted = Promise.all([cap.emitted, emit(cap, new Blob(parts, { type: recorder.mimeType }), cap.t0, end, ended, cut, heard)]);
      if (ended) void sendWhole(cap, end); // after the last piece: it waits for cap.emitted
      if (!cap.stopped && !ended) record(cap);
    };
    try {
      recorder.start();
    } catch {
      stop(cap.video, false, "failed");
      reportUnavailable(cap.itemId, "protected");
      return;
    }
    const first = cap.pieces++ === 0;
    cap.chunkTimer = setTimeout(() => {
      if (recorder.state !== "recording") return;
      byTimer = true;
      recorder.stop();
    }, first ? FIRST_CHUNK_MS : CHUNK_MS);
    if (cap.meter) cutInPause(cap, recorder);
  }

  /** Ends the running piece in a pause (see MIN_CHUNK_MS). Without a usable level the fixed timer above decides. */
  function cutInPause(cap: Capture, recorder: MediaRecorder) {
    let age = 0;
    let sum = 0;
    let polls = 0;
    let quiet = 0;
    const poll = () => {
      if (recorder.state !== "recording" || cap.stopped) return;
      const level = cap.meter?.level();
      if (level === undefined) return; // suspended context → fixed length for this piece
      age += PAUSE_POLL_MS;
      sum += level;
      const average = sum / ++polls;
      quiet = level < Math.min(PAUSE_FLOOR_RMS * 4, Math.max(PAUSE_FLOOR_RMS, PAUSE_SHARE * average)) ? quiet + 1 : 0;
      // A piece that is silent as a whole is not "a pause": let it run, it is dropped as silence anyway.
      if (age >= MIN_CHUNK_MS && quiet >= PAUSE_POLLS && average > SILENCE_RMS) {
        clearTimeout(cap.chunkTimer);
        recorder.stop();
        return;
      }
      cap.pauseTimer = setTimeout(poll, PAUSE_POLL_MS);
    };
    cap.pauseTimer = setTimeout(poll, PAUSE_POLL_MS);
  }

  /**
   * `cut`: the fixed timer ended this piece while the capture went on. Counts only when the piece is sent: silence splits no word.
   * `heard`: the player was audible for the whole piece. A piece that was not is never decoded: Chromium records a
   * muted player at full level, and the reader is told "muted".
   */
  async function emit(cap: Capture, blob: Blob, t0: number, t1: number, ended: boolean, cut: boolean, heard: boolean) {
    const session = cap.session;
    // An empty `audio` with `ended: true` = "nothing more to transcribe, close the video". It must ALWAYS go out:
    // most videos end on a second of silence or right after a window boundary, and without it the UI shows
    // "finishing…" forever and the transcript never becomes final.
    const goodbye = () => ended && sink.onAudio?.({ itemId: cap.itemId, audio: "", mime: "audio/wav", t0: t1, t1, durationSec: duration(cap.video), ended: true });
    // A piece with nothing to send (empty, too short, silent, not decodable) that was recorded while the reader could
    // not hear the video still says "muted", so the UI keeps saying "turn the sound on". A muted player may hand over
    // an empty recording: the notice must not depend on there being something to decode.
    const unheard = () => {
      if (!ended && !audible(cap.video)) mutedNotice(cap, t0, t1);
      goodbye();
    };
    if (!heard || blob.size === 0 || t1 - t0 < 0.5) {
      unheard();
      return;
    }
    try {
      const wav = await toWav(await blob.arrayBuffer());
      if (!wav) {
        debug("silent chunk", cap.itemId, t0.toFixed(1), "muted:", cap.video.muted);
        unheard();
        return;
      }
      sentByItem.set(cap.itemId, (sentByItem.get(cap.itemId) ?? 0) + (t1 - t0));
      // What the whole recording holds: a piece from before the last un-mute is not in it.
      if (session === cap.session) {
        cap.sentSec += t1 - t0;
        cap.sent++;
        if (cut) cap.cut = true;
      }
      const chunk: AudioChunk = { itemId: cap.itemId, audio: base64(wav), mime: "audio/wav", t0, t1, durationSec: duration(cap.video), ended };
      debug("AUDIO", cap.itemId, `${t0.toFixed(1)}–${t1.toFixed(1)}s`, `${Math.round(wav.byteLength / 1024)} kB`);
      sink.onAudio?.(chunk);
    } catch (e) {
      debug("audio chunk failed", cap.itemId, `${t0.toFixed(1)}–${t1.toFixed(1)}s`, `${blob.size} B`, e);
      unheard();
    }
  }

  /** `why` is for the live frames only: may they go on later (paused), is the video over (ended), or did the capture break (failed)? */
  function stop(video: HTMLVideoElement, ended: boolean, why: "paused" | "ended" | "failed" = "paused") {
    forget(video);
    const cap = captures.get(video);
    if (!cap) return;
    cap.stopped = true;
    cap.ending = ended;
    captures.delete(video);
    clearTimeout(cap.chunkTimer);
    clearTimeout(cap.pauseTimer);
    cap.meter?.close();
    cap.tap?.close(why); // before the recorder: the glue must see the end of the frames before the last piece
    // The session's own recorder ends at the same moment as the last piece. A capture that broke or is torn down
    // (ended = false) has no final pass; otherwise the whole session follows its last piece (see sendWhole).
    if (!ended) dropWhole(cap);
    else if (cap.whole?.recorder.state === "recording") cap.whole.recorder.stop();
    if (cap.recorder?.state === "recording") cap.recorder.stop(); // → onstop emits the last piece with ended = true
    else if (ended) {
      // No piece is running (the budget was used up between two pieces), but the one before may still be decoded:
      // the goodbye goes out after it. Before it, the glue would take that piece for a new session and never close it.
      const at = video.currentTime;
      const goodbye: AudioChunk = { itemId: cap.itemId, audio: "", mime: "audio/wav", t0: at, t1: at, durationSec: duration(video), ended: true };
      cap.emitted = cap.emitted.then(() => void sink.onAudio?.(goodbye)); // void: never wait for what the sink does with it
      void sendWhole(cap, at);
    }
    cap.closePlayback?.();
    debug("STOPPED", cap.itemId);
  }

  const onPlay = (e: Event) => {
    const video = e.target as HTMLVideoElement;
    if (!(video instanceof HTMLVideoElement)) return;
    visible.observe(video);
    if (wantsAudio && isOnScreen(video)) start(video);
  };
  // Contract: `ended` = "video ended OR capture stopped". A paused / scrolled-away video gets no more audio, so
  // its last piece closes the session (scores become final). Pressing play again simply starts a new session.
  const onPause = (e: Event) => {
    if (!(e.target instanceof HTMLVideoElement)) return;
    frames?.pause(e.target);
    onscreen.delete(e.target);
    if (frames) visible.unobserve(e.target);
    stop(e.target, true, e.type === "ended" || e.target.ended ? "ended" : "paused");
  };
  /**
   * Contra: the reader turned the sound on or off. X starts every video muted; without this the capture only found
   * out after its first piece, and a video whose muted pass was already over was never listened to.
   */
  const onVolume = (e: Event) => {
    const video = e.target;
    if (!(video instanceof HTMLVideoElement)) return;
    const cap = captures.get(video);
    const hears = audible(video);
    if (!cap) {
      // No capture runs (the muted pass ended or looped, or it never started): un-muting a playing video starts one.
      if (hears && !video.paused && !video.ended && isOnScreen(video)) start(video);
      return;
    }
    if (hears === cap.audible) return; // the volume slider moved, nothing changed for the listener
    cap.audible = hears;
    if (!hears) {
      debug("MUTED", cap.itemId);
      // From here on nothing of this video leaves the page: the running piece is not cut, but it is not sent either,
      // the live frames end, and the session's recording is let go (what was sent so far keeps the text of its pieces).
      cap.pieceHeard = false;
      cap.tap?.close("paused");
      cap.tap = undefined;
      dropWhole(cap);
      mutedNotice(cap, video.currentTime, video.currentTime);
      return;
    }
    cap.heard = true;
    // End the running (muted) piece now and begin with a short one: the first words arrive ~4 s after un-muting.
    clearTimeout(cap.chunkTimer);
    cap.pieces = 0;
    sink.onListening?.(cap.itemId, duration(video));
    debug("LISTENING", cap.itemId);
    if (cap.recorder?.state === "recording") cap.recorder.stop(); // → onstop starts the next piece
    if (cap.stopped) return; // the video had run out, or the next piece could not be recorded
    // The live frames and the session's recording begin at the un-mute, and the session's counts with them.
    tap(cap);
    dropWhole(cap);
    cap.session++;
    cap.sent = 0;
    cap.sentSec = 0;
    cap.cut = false;
    cap.jumped = false;
    recordWhole(cap);
  };
  const onSeek = (e: Event) => {
    if (e.target instanceof HTMLVideoElement) frames?.resetTime(e.target);
  };
  const onVisibilityChange = () => {
    for (const video of onscreen) {
      if (document.hidden) frames?.pause(video);
      else if (stillsWanted()) frames?.play(video);
    }
  };

  document.addEventListener("play", onPlay, true);
  document.addEventListener("pause", onPause, true);
  document.addEventListener("ended", onPause, true);
  if (wantsAudio) document.addEventListener("volumechange", onVolume, true);
  if (frames) {
    document.addEventListener("seeking", onSeek, true);
    document.addEventListener("seeked", onSeek, true);
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  // Videos that are already playing when we start (autoplay).
  document.querySelectorAll("video").forEach((v) => !v.paused && onPlay({ target: v } as unknown as Event));

  return () => {
    torndown = true;
    document.removeEventListener("play", onPlay, true);
    document.removeEventListener("pause", onPause, true);
    document.removeEventListener("ended", onPause, true);
    document.removeEventListener("volumechange", onVolume, true);
    document.removeEventListener("seeking", onSeek, true);
    document.removeEventListener("seeked", onSeek, true);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    frames?.stop();
    onscreen.clear();
    for (const v of Array.from(captures.keys())) stop(v, false);
    for (const v of Array.from(retries.keys())) forget(v);
    visible.disconnect();
  };
}

/** Firefox's prefixed capture can mute the player; mirror its output and volume while capturing. */
function routeFirefoxAudio(video: HTMLVideoElement, audio: MediaStream, captured: MediaStream): () => void {
  const context = new AudioContext();
  try {
    const gain = context.createGain();
    const updateVolume = () => { gain.gain.value = video.muted ? 0 : video.volume; };
    updateVolume();
    context.createMediaStreamSource(audio).connect(gain);
    gain.connect(context.destination);
    void context.resume().catch(() => {});
    video.addEventListener("volumechange", updateVolume);
    return () => {
      video.removeEventListener("volumechange", updateVolume);
      captured.getTracks().forEach((track) => track.stop());
      void context.close().catch(() => {});
    };
  } catch (error) {
    void context.close().catch(() => {});
    throw error;
  }
}

type Sampler = ReturnType<typeof createFrameSampler>;
function all(list: Sampler[]): Sampler {
  return {
    play: (v) => list.forEach((s) => s.play(v)),
    pause: (v) => list.forEach((s) => s.pause(v)),
    resetTime: (v) => list.forEach((s) => s.resetTime(v)),
    stop: () => list.forEach((s) => s.stop()),
  };
}

function isOnScreen(el: Element): boolean {
  const r = el.getBoundingClientRect();
  const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
  return r.height > 0 && h / r.height >= 0.5;
}

const duration = (v: HTMLVideoElement) => (Number.isFinite(v.duration) ? v.duration : undefined);

// ── WebM/Opus → 16 kHz mono WAV ────────────────────────────────────────────────────────

/** Returns null for silence. Decoding through an OfflineAudioContext resamples to 16 kHz for free. */
async function toWav(webm: ArrayBuffer): Promise<ArrayBuffer | null> {
  const ctx = new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE);
  const decoded = await ctx.decodeAudioData(webm);
  const n = decoded.length;
  const mono = new Float32Array(n);
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const data = decoded.getChannelData(c);
    for (let i = 0; i < n; i++) mono[i]! += data[i]! / decoded.numberOfChannels;
  }
  let sum = 0;
  for (let i = 0; i < n; i++) sum += mono[i]! * mono[i]!;
  if (Math.sqrt(sum / n) < SILENCE_RMS) return null;

  const out = new ArrayBuffer(44 + n * 2);
  const view = new DataView(out);
  const str = (o: number, s: string) => [...s].forEach((ch, i) => view.setUint8(o + i, ch.charCodeAt(0)));
  str(0, "RIFF"); view.setUint32(4, 36 + n * 2, true); str(8, "WAVE");
  str(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true); view.setUint32(28, SAMPLE_RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  str(36, "data"); view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, mono[i]!)) * 0x7fff, true);
  return out;
}

function base64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
