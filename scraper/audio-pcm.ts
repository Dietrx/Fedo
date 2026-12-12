/**
 * The playing video's sound as a run of 100 ms frames (24 kHz mono PCM16) for live speech-to-text (v0.5, Chromium).
 *
 * This runs NEXT TO the recorder in video.ts, which keeps cutting its WAV pieces exactly as before: the frames are an
 * extra, the pieces stay the safety net. The tap has its own AudioContext at 24 kHz, so the browser does the
 * resampling (no DSP of our own), and it leaves the level meter (audio-level.ts) and its measured pause cutting alone.
 *
 * Measured in Chromium on a page with a strict CSP (2026-12-06): this exact graph runs, delivers ~24,000 samples per
 * second and the video keeps playing. A ScriptProcessorNode is deprecated but needs no module file, which a page CSP
 * would refuse for an AudioWorklet.
 *
 * The video must never get louder or quieter because of us. A ScriptProcessorNode is only called while it leads to
 * the speakers, so it has to be connected; the one path there goes through a gain of 0.
 *
 * A live transcription that starts in the middle of speech garbles its first seconds, and a hole in the audio cannot
 * be repaired afterwards. So the tap says honestly where it started (`start`) and stops for good as soon as what it
 * hears is no longer one unbroken run of the video (seek, loop, lost buffer). It never guesses and never restarts.
 */
import type { AudioFrame } from "@contracts";

export interface PcmTap {
  /** The frames stop: marks the end (if anything was sent) and takes the audio graph apart. Safe to call twice. */
  close(end: "paused" | "ended" | "failed"): void;
}

/** jump: the video time went back · seek: it went ahead of what was played · drops: a buffer was lost · refused: the sink said no */
export type GiveUp = "jump" | "seek" | "drops" | "refused";

/** What the live model was measured with. */
const PCM_RATE = 24_000;
/** Samples per callback (171 ms): the size the browser probe measured. */
const PROC_SIZE = 4096;
/** 100 ms, the frame length of every measurement against the API. */
const FRAME_SAMPLES = 2400;
/** Silent frames kept back and sent ahead of the first loud one (500 ms), so a word is never cut at its start. */
const PREROLL_FRAMES = 5;
/** This many quiet frames in a row (1 s) and sending stops until it gets loud again. */
const QUIET_FRAMES = 10;
/** RMS below this = silence. Same value as in video.ts; own constant because video.ts imports this file. */
const SILENCE_RMS = 0.004;
/** Heard from within this many seconds of the video's start = "from the start". */
const START_MAX_SEC = 1.0;
const JUMP_BACK_SEC = 1.0;
/** How far the video time may run ahead of the audio that was played before it counts as a seek. */
const SEEK_AHEAD_SEC = 1.5;
/** A callback this many buffer lengths after the one before = at least one buffer never reached us. */
const DROP_FACTOR = 1.5;
/** A last, partly filled frame is only worth sending from 10 ms on. */
const TAIL_MIN_SAMPLES = 240;

const BUFFER_SEC = PROC_SIZE / PCM_RATE;

/**
 * Returns undefined when this browser cannot tap (no AudioContext, no 24 kHz, no ScriptProcessorNode): the capture
 * is then simply not streamed. Nothing is emitted before the first loud frame, so a silent video costs nothing.
 * A MUTED player is not silent here (Chromium hands the capture its sound at full level): video.ts builds no tap
 * while the player is muted and closes this one when it is muted.
 *
 * `emit` returning false = "not streamed": the tap takes itself apart without an end frame and reports "refused".
 * For "jump" / "seek" / "drops" the tap only stops listening; the caller decides how it ends and calls close().
 * `heardTo` is the video time up to which the tap had heard before it gave up: only with it can the caller tell a
 * video that started over (it was at its end) from a viewer who went back (it was anywhere).
 */
export function createPcmTap(
  stream: MediaStream,
  video: HTMLVideoElement,
  itemId: string,
  emit: (frame: AudioFrame) => boolean | void,
  onGiveUp: (why: GiveUp, heardTo: number) => void,
): PcmTap | undefined {
  let ctx: AudioContext | undefined;
  try {
    if (typeof AudioContext !== "function") return undefined;
    ctx = new AudioContext({ sampleRate: PCM_RATE });
    // A browser that ignores the wanted rate would hand us audio the model hears at the wrong speed.
    if (ctx.sampleRate !== PCM_RATE || typeof ctx.createScriptProcessor !== "function") {
      shut(ctx);
      return undefined;
    }
    const source = ctx.createMediaStreamSource(stream);
    const node = ctx.createScriptProcessor(PROC_SIZE, 1, 1);
    const mute = ctx.createGain();
    mute.gain.value = 0; // before anything reaches the speakers
    source.connect(node);
    node.connect(mute);
    mute.connect(ctx.destination);
    void ctx.resume().catch(() => {});
    return listen(ctx, [source, node, mute], node, video, itemId, emit, onGiveUp);
  } catch {
    if (ctx) shut(ctx);
    return undefined;
  }
}

function listen(
  ctx: AudioContext,
  graph: AudioNode[],
  node: ScriptProcessorNode,
  video: HTMLVideoElement,
  itemId: string,
  emit: (frame: AudioFrame) => boolean | void,
  onGiveUp: (why: GiveUp, heardTo: number) => void,
): PcmTap {
  const startT = video.currentTime;
  const soundOn = audible(video);
  /** known from the first callback on: a context the browser keeps suspended has heard nothing until then */
  let start: AudioFrame["start"];
  let lastPlayback: number | undefined;
  /** video time at the end of the newest buffer */
  let lastSeen = startT;
  /** t of the newest frame that was sent */
  let lastT = startT;
  let seq = 0;
  /** gave up: no more listening, but close() still marks the end of what was sent */
  let deaf = false;
  let closed = false;

  // The frame that is filling up, already as PCM16 little-endian bytes.
  const acc = new Uint8Array(FRAME_SAMPLES * 2);
  const view = new DataView(acc.buffer);
  let filled = 0;
  let squares = 0;

  let sending = false;
  let quiet = 0;
  let ring: { pcm: Uint8Array; t: number }[] = [];

  function teardown() {
    closed = true;
    node.onaudioprocess = null;
    for (const part of graph) {
      try {
        part.disconnect();
      } catch {
        // already gone
      }
    }
    shut(ctx);
  }

  /** false = the tap is gone (refused, or closed from inside the sink). */
  function send(pcm: Uint8Array, t: number): boolean {
    const frame: AudioFrame = { itemId, seq, pcm: base64(pcm), t };
    if (seq === 0 && start) frame.start = start;
    seq++;
    lastT = t;
    let ok: boolean | void;
    try {
      ok = emit(frame);
    } catch {
      ok = false; // a sink that throws would throw ten times a second: treat it as "no"
    }
    if (closed) return false;
    if (ok === false) {
      teardown();
      onGiveUp("refused", lastSeen);
      return false;
    }
    return true;
  }

  /** Silence is not sent; the half second before the first loud frame is (see PREROLL_FRAMES). */
  function gate(pcm: Uint8Array, loud: boolean, t: number): boolean {
    if (!sending) {
      if (!loud) {
        ring.push({ pcm, t });
        if (ring.length > PREROLL_FRAMES) ring.shift();
        return true;
      }
      const preroll = ring;
      ring = [];
      sending = true;
      quiet = 0;
      for (const frame of preroll) if (!send(frame.pcm, frame.t)) return false;
      return send(pcm, t);
    }
    if (!send(pcm, t)) return false;
    quiet = loud ? 0 : quiet + 1;
    if (quiet >= QUIET_FRAMES) {
      sending = false;
      ring = [];
    }
    return true;
  }

  function giveUp(why: GiveUp) {
    deaf = true;
    onGiveUp(why, lastSeen); // lastSeen is still the time BEFORE the jump: the callback that noticed it returned early
  }

  node.onaudioprocess = (e) => {
    if (deaf || closed) return;
    const now = video.currentTime;
    const rate = video.playbackRate > 0 ? video.playbackRate : 1;
    if (!start) {
      // Sound on at creation AND now: a player that was unmuted in between did not have its start heard.
      const heardFrom = Math.max(startT, now - BUFFER_SEC);
      start = { t: heardFrom, fromStart: soundOn && audible(video) && heardFrom <= START_MAX_SEC };
    } else {
      if (lastPlayback !== undefined && e.playbackTime - lastPlayback > DROP_FACTOR * BUFFER_SEC) return giveUp("drops");
      const moved = now - lastSeen;
      if (moved < -JUMP_BACK_SEC) return giveUp("jump");
      // At double speed one buffer covers twice the video time; that alone is not a seek.
      if (moved > BUFFER_SEC * Math.max(1, rate) + SEEK_AHEAD_SEC) return giveUp("seek");
    }
    lastPlayback = e.playbackTime;
    lastSeen = now;

    const input = e.inputBuffer.getChannelData(0);
    const n = input.length;
    for (let i = 0; i < n; i++) {
      const sample = Math.max(-1, Math.min(1, input[i]!));
      squares += sample * sample;
      view.setInt16(filled * 2, sample * 0x7fff, true);
      if (++filled < FRAME_SAMPLES) continue;
      // `now` is the video time at the end of this buffer; the frame ends that many samples before it.
      const t = now - ((n - 1 - i) / PCM_RATE) * rate;
      const loud = Math.sqrt(squares / FRAME_SAMPLES) >= SILENCE_RMS;
      filled = 0;
      squares = 0;
      if (!gate(acc.slice(), loud, t)) return;
    }
  };

  return {
    close(end) {
      if (closed) return;
      deaf = true;
      // The words right before a pause sit in the frame that was still filling: send it, padded with silence.
      if (seq > 0 && sending && filled >= TAIL_MIN_SAMPLES) {
        acc.fill(0, filled * 2);
        filled = 0;
        if (!send(acc.slice(), lastSeen)) return;
      }
      teardown();
      if (seq === 0) return; // nothing was ever sent → nobody waits for an end
      try {
        emit({ itemId, seq: seq++, pcm: "", t: lastT, end });
      } catch {
        // the frames are over either way
      }
    },
  };
}

const audible = (video: HTMLVideoElement) => !video.muted && video.volume > 0;

function shut(ctx: AudioContext) {
  try {
    void ctx.close().catch(() => {});
  } catch {
    // already closed
  }
}

/** Same chunked btoa as in video.ts (local copy: video.ts imports this file). */
function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
