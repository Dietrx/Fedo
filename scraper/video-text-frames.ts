/**
 * v0.4: single still frames of the playing video, so the text SHOWN in it (hook lines, headlines, burned-in
 * captions) can be read while it plays. Separate from video-frames.ts on purpose: that one collects ONE set per
 * video for the AI-generated check; this one keeps going through the video and hands each frame out at once.
 *
 * Nothing here waits on anything else: a frame is drawn on a timer tick, encoded off the scroll path and passed
 * on. Audio capture and its timing are untouched.
 *
 *   first frame at 1.5 s of video time (the hook is on screen from the start),
 *   then one every 5 s, at most 8 per video (≈ the first 36 s), one pass only (looping players start over).
 */
import type { VideoFrames } from "@contracts";
import { debug } from "./observe";
import { videoItemIdOf } from "./platforms/media";

type Attachment = Pick<VideoFrames, "itemId" | "mediaIndex">;

const FIRST_AT_SEC = 1.5;
const EVERY_SEC = 5;
const MAX_FRAMES = 8;
const TICK_MS = 500;
/** Unmatched videos (ads, previews) are dropped after this many ticks. */
const ITEM_WAIT_TICKS = 12;
/** Larger than the AI-check frames (512): small caption text has to stay readable. */
const MAX_EDGE = 640;

interface Progress {
  count: number;
  nextAt: number;
  lastT: number;
  encoding: boolean;
  done: boolean;
}

export function createTextFrameSampler(onFrames: (frames: VideoFrames) => void, attachmentOf: (video: HTMLVideoElement) => Attachment | undefined) {
  const progress = new Map<string, Progress>();
  const timers = new Map<HTMLVideoElement, ReturnType<typeof setTimeout>>();
  let disposed = false;

  const keyOf = ({ itemId, mediaIndex }: Attachment) => `${itemId}:${mediaIndex}`;

  function capture(video: HTMLVideoElement, attachment: Attachment, state: Progress) {
    const time = video.currentTime;
    const scale = Math.min(1, MAX_EDGE / Math.max(video.videoWidth, video.videoHeight));
    state.encoding = true;
    // A cross-origin video taints the canvas: no frame can be read, now or later → stop for this video. The log line
    // names no page content.
    const fail = () => {
      state.encoding = false;
      state.done = true;
      debug("FRAMES canvas tainted");
    };
    try {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return fail();
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (disposed) return;
        if (!blob) return fail();
        const reader = new FileReader();
        reader.onerror = fail;
        reader.onload = () => {
          state.encoding = false;
          if (disposed || typeof reader.result !== "string") return;
          // The player may have been handed to another post while the frame was encoded (virtual lists recycle).
          const now = attachmentOf(video);
          if (!now || keyOf(now) !== keyOf(attachment)) return;
          state.count++;
          if (state.count >= MAX_FRAMES) state.done = true;
          onFrames({ ...attachment, frames: [reader.result], t: [Math.round(time * 10) / 10] });
        };
        try {
          reader.readAsDataURL(blob);
        } catch {
          fail();
        }
      }, "image/jpeg", 0.8);
    } catch {
      fail();
    }
  }

  function tick(video: HTMLVideoElement, waiting = 0) {
    timers.delete(video);
    if (disposed || video.paused || video.ended || document.hidden) return;
    const attachment = attachmentOf(video);
    let state: Progress | undefined;
    if (attachment) {
      const key = keyOf(attachment);
      state = progress.get(key);
      if (!state) progress.set(key, (state = { count: 0, nextAt: FIRST_AT_SEC, lastT: 0, encoding: false, done: false }));
      const t = video.currentTime;
      // TikTok loops without "ended": the time jumps back. One pass has shown everything there is to read.
      if (t + 1 < state.lastT) state.done = true;
      state.lastT = t;
      if (!state.done && !state.encoding && !video.seeking && video.readyState >= 2 && video.videoWidth && video.videoHeight && t >= state.nextAt) {
        state.nextAt = t + EVERY_SEC;
        capture(video, attachment, state);
      }
    }
    const nextWait = attachment ? 0 : waiting + 1;
    if (nextWait >= ITEM_WAIT_TICKS) debug("FRAMES no media matched", videoItemIdOf(video) ?? "no post");
    if (state?.done || nextWait >= ITEM_WAIT_TICKS) return;
    timers.set(video, setTimeout(() => tick(video, nextWait), TICK_MS));
  }

  function pause(video: HTMLVideoElement) {
    const timer = timers.get(video);
    if (timer !== undefined) clearTimeout(timer);
    timers.delete(video);
  }

  return {
    play(video: HTMLVideoElement) {
      if (disposed || video.paused || video.ended || document.hidden || timers.has(video)) return;
      timers.set(video, setTimeout(() => tick(video), TICK_MS));
    },
    pause,
    resetTime(_video: HTMLVideoElement) {
      // video time is read directly on every tick → a seek needs no bookkeeping
    },
    stop() {
      disposed = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      progress.clear();
    },
  };
}
