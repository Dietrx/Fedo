import type { VideoFrames } from "@contracts";
import { debug } from "./observe";
import { videoItemIdOf } from "./platforms/media";

type Attachment = Pick<VideoFrames, "itemId" | "mediaIndex">;

const FRAME_TIMES = [1, 3, 5, 8] as const;
const MIN_PLAYBACK_SEC = 2;
const TICK_MS = 250;
const ITEM_WAIT_TICKS = 12;
const MAX_EDGE = 512;

interface Sample {
  result: VideoFrames;
  source: string;
  lastTime?: number;
  elapsed: number;
  nextFrame: number;
  encoding: boolean;
  flush: boolean;
  done: boolean;
}

/** One set per attachment. Encode off the scroll path and retain only the small JPEGs. */
export function createFrameSampler(
  onFrames: (frames: VideoFrames) => void,
  attachmentOf: (video: HTMLVideoElement) => Attachment | undefined,
) {
  const samples = new WeakMap<HTMLVideoElement, Sample>();
  const completed = new Set<string>();
  const timers = new Map<HTMLVideoElement, ReturnType<typeof setTimeout>>();
  let disposed = false;

  const keyOf = ({ itemId, mediaIndex }: Attachment) => `${itemId}:${mediaIndex}`;

  function matches(sample: Sample, attachment: Attachment | undefined, source: string): boolean {
    return attachment?.itemId === sample.result.itemId &&
      attachment.mediaIndex === sample.result.mediaIndex && source === sample.source;
  }

  function sampleOf(video: HTMLVideoElement, attachment: Attachment | undefined): Sample | undefined {
    if (!attachment) {
      samples.delete(video);
      return;
    }
    const previous = samples.get(video);
    const source = video.currentSrc;
    if (previous && matches(previous, attachment, source)) return previous;
    const sample: Sample = {
      result: { ...attachment, frames: [], t: [] },
      source,
      lastTime: video.currentTime,
      elapsed: 0,
      nextFrame: 0,
      encoding: false,
      flush: false,
      done: false,
    };
    samples.set(video, sample);
    return sample;
  }

  function advance(video: HTMLVideoElement, sample: Sample) {
    const now = video.currentTime;
    const delta = now - (sample.lastTime ?? now);
    // A throttled timer or unreported jump must not qualify a video by itself.
    const maxDelta = 2 * TICK_MS / 1_000 * Math.max(1, video.playbackRate);
    if (!video.seeking && delta > 0) sample.elapsed += Math.min(delta, maxDelta);
    sample.lastTime = video.seeking ? undefined : now;
  }

  function finish(sample: Sample) {
    if (disposed || sample.done || sample.encoding || sample.elapsed < MIN_PLAYBACK_SEC || !sample.result.frames.length) return;
    sample.done = true;
    const key = keyOf(sample.result);
    if (completed.has(key)) return;
    completed.add(key);
    onFrames(sample.result);
  }

  function capture(video: HTMLVideoElement, sample: Sample) {
    if (sample.encoding || video.seeking || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
    const time = video.currentTime;
    const scale = Math.min(1, MAX_EDGE / Math.max(video.videoWidth, video.videoHeight));
    sample.nextFrame++;
    sample.encoding = true;
    const fail = () => {
      // A tainted canvas cannot yield frames. Skip the entire set for this video without logging page content.
      sample.encoding = false;
      sample.done = true;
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
        if (disposed || samples.get(video) !== sample) return;
        if (!blob) return fail();
        const reader = new FileReader();
        reader.onerror = fail;
        reader.onload = () => {
          sample.encoding = false;
          if (disposed || samples.get(video) !== sample || !matches(sample, attachmentOf(video), video.currentSrc)) return;
          if (typeof reader.result !== "string") return fail();
          sample.result.frames.push(reader.result);
          sample.result.t.push(time);
          if (sample.flush || sample.nextFrame >= FRAME_TIMES.length) finish(sample);
        };
        try {
          reader.readAsDataURL(blob);
        } catch {
          fail();
        }
      }, "image/jpeg", 0.7);
    } catch {
      fail();
    }
  }

  function tick(video: HTMLVideoElement, waiting = 0) {
    if (disposed || video.paused || video.ended || document.hidden) {
      pause(video);
      return;
    }
    const attachment = attachmentOf(video);
    if (attachment && completed.has(keyOf(attachment))) {
      timers.delete(video);
      return;
    }
    const sample = sampleOf(video, attachment);
    if (sample && !sample.done) {
      advance(video, sample);
      const target = FRAME_TIMES[sample.nextFrame];
      if (target !== undefined && sample.elapsed >= target) capture(video, sample);
    }
    // Give X/TikTok time to match a playing video to a post, then stop polling unrelated players.
    const nextWait = attachment ? 0 : waiting + 1;
    if (nextWait >= ITEM_WAIT_TICKS) debug("FRAMES no media matched", videoItemIdOf(video) ?? "no post");
    if (sample?.done || (sample && sample.nextFrame >= FRAME_TIMES.length) || nextWait >= ITEM_WAIT_TICKS) timers.delete(video);
    else timers.set(video, setTimeout(() => tick(video, nextWait), TICK_MS));
  }

  function pause(video: HTMLVideoElement) {
    const timer = timers.get(video);
    if (timer !== undefined) clearTimeout(timer);
    timers.delete(video);
    const sample = samples.get(video);
    if (!sample || sample.done || !matches(sample, attachmentOf(video), video.currentSrc)) return;
    if (timer !== undefined) advance(video, sample);
    sample.lastTime = undefined;
    sample.flush = sample.elapsed >= MIN_PLAYBACK_SEC;
    if (sample.flush) finish(sample);
  }

  return {
    play(video: HTMLVideoElement) {
      if (disposed || video.paused || video.ended || document.hidden || timers.has(video)) return;
      const attachment = attachmentOf(video);
      if (attachment && completed.has(keyOf(attachment))) return;
      const sample = sampleOf(video, attachment);
      if (sample?.done) return;
      if (sample) {
        sample.lastTime = video.currentTime;
        sample.flush = false;
      }
      timers.set(video, setTimeout(() => tick(video), TICK_MS));
    },
    pause,
    resetTime(video: HTMLVideoElement) {
      const sample = samples.get(video);
      if (sample) sample.lastTime = video.seeking ? undefined : video.currentTime;
    },
    stop() {
      disposed = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      completed.clear();
    },
  };
}
