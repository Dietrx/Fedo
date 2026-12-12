/**
 * Live video support, wrapped around any analyzer (local, Jev, LLM).
 *
 * The glue calls `analyze({ kind: "transcript" })` for EVERY transcript chunk, with the whole
 * transcript so far. Interim STT chunks arrive several times per second, an API call takes ~0.5 s.
 * Without care that means wasted calls and, worse, an old slow answer overwriting a newer one.
 *
 * Per video this wrapper guarantees:
 *   - at most ONE request in flight, and at most one every MIN_INTERVAL_MS
 *   - calls that arrive meanwhile are coalesced: only the LATEST transcript is analyzed,
 *     and everyone who was waiting gets that same, newest result (→ results never go backwards)
 *   - an unchanged transcript is answered from memory
 *   - sentences cut apart by the speech-to-text windows are stitched back together (transcript.ts)
 *   - every result carries the `timeline` (timestamped events, computed locally → free and instant)
 *   - once a sentence of the video is final, every result carries `videoPost` (ai/video-post.ts): the techniques of the
 *     post's own words (the inner analyzer's reading, else the local engine's), the timeline split into said / shown, the
 *     poster frame's words an inner analyzer read (shown), and every displayed technique no sentence showed, by its span
 *   - with a summarizer (ai/video-summary.ts, Cloud on OpenAI only), every such result also carries `videoSummary`: its
 *     "heard" job starts together with the analysis, its "explain" job once the analysis brought the timeline; the result
 *     waits for both at most SUMMARY_WAIT_MS after the analysis, then takes what is known. A request that is not back by
 *     then finishes in the background and shows up in the next result (an unchanged transcript included). The video's
 *     LAST result (`videoDone`: every sentence final, so not partial) may have no next result: the glue does not ask again
 *     after it, so that one tells the summarizer the video is done (`heard(input, { final: true })`) and waits up to
 *     SUMMARY_FINAL_WAIT_MS, longer than one request's deadline.
 */
import type { AnalysisInput, AnalysisResult, Analyzer, FeedItem, VideoPostPart } from "@contracts";
import { scoreSignals } from "./engine";
import { isPartial } from "./mock";
import { buildTimeline, mergeTimelines } from "./timeline";
import { toSentences } from "./transcript";
import { buildVideoPost, placeSignals, splitTimeline } from "./video-post";
import type { VideoSummarizer } from "./video-summary";

type TranscriptInput = Extract<AnalysisInput, { kind: "transcript" }>;

const MIN_INTERVAL_MS = 750;
/** Finished videos are forgotten once this many newer ones were seen (a feed is endless). */
const MAX_TRACKED_VIDEOS = 50;
/** After the analysis answered, a result waits at most this long for the summary's requests. */
export const SUMMARY_WAIT_MS = 2_500;
/** The same for the video's last result (`videoDone`): more than one request's deadline (4 s), nothing may come after it. */
export const SUMMARY_FINAL_WAIT_MS = 4_500;

interface Waiter {
  resolve(result: AnalysisResult): void;
  reject(error: unknown): void;
}

interface VideoState {
  latest?: TranscriptInput;
  waiters: Waiter[];
  running: boolean;
  lastStart: number;
  last?: { text: string; result: AnalysisResult };
}

export function withLiveVideo(inner: Analyzer, summarizer?: VideoSummarizer): Analyzer {
  const videos = new Map<string, VideoState>();

  function stateFor(itemId: string): VideoState {
    let state = videos.get(itemId);
    if (state) videos.delete(itemId); // re-insert → Map order = least recently used first
    else state = { waiters: [], running: false, lastStart: 0 };
    videos.set(itemId, state);
    for (const [key, other] of videos) {
      if (videos.size <= MAX_TRACKED_VIDEOS) break;
      if (!other.running) videos.delete(key);
    }
    return state;
  }

  /** One loop per video: runs strictly one request after the other until no newer transcript is waiting. */
  async function drain(state: VideoState): Promise<void> {
    state.running = true;
    try {
      while (state.latest) {
        const wait = state.lastStart + MIN_INTERVAL_MS - Date.now();
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        // Take the newest transcript only now → everything that arrived while we waited is included.
        const input = state.latest;
        const waiters = state.waiters;
        state.latest = undefined;
        state.waiters = [];
        state.lastStart = Date.now();
        // The summary's "heard" job needs only the transcript: it runs next to the analysis and adds no time. Never rejects.
        const heard = summarizer?.heard(input, { final: videoDone(input) });
        try {
          const decorated = decorate(await inner.analyze(input), input);
          const result = summarizer ? await summarize(summarizer, decorated, input, heard) : decorated;
          state.last = { text: textOf(input), result };
          for (const w of waiters) w.resolve(result);
        } catch (e) {
          for (const w of waiters) w.reject(e);
        }
      }
    } finally {
      state.running = false;
    }
  }

  return {
    async analyze(input) {
      if (input.kind !== "transcript") return inner.analyze(input);
      // Audio windows cut sentences apart → stitch them before anything is scored or quoted.
      input = { ...input, transcript: toSentences(input.transcript) };
      const state = stateFor(input.item.id);
      if (state.last?.text === textOf(input)) return withSummary(decorate(state.last.result, input), input, summarizer);

      state.latest = input;
      const result = new Promise<AnalysisResult>((resolve, reject) => state.waiters.push({ resolve, reject }));
      if (!state.running) void drain(state);
      return result;
    },
  };
}

function decorate(result: AnalysisResult, input: TranscriptInput): AnalysisResult {
  const timeline = mergeTimelines(result.timeline, buildTimeline(input.transcript));
  // `videoPost` is decided here, for every analyzer: an inner one only brings the post's own side (ai/jev.ts).
  // `videoSummary` is attached after this step (`withSummary`), so a stored one never outlives its video result.
  const { videoPost: inner, videoSummary: _summary, ...rest } = result;
  const decorated: AnalysisResult = { ...rest, timeline, partial: isPartial(input) };
  if (!input.transcript.some((c) => c.isFinal && hasWords(c.text))) return decorated;
  const video = splitTimeline(timeline, input.transcript);
  // The inner reading of the post's own words (else the local one), the moments of the video, the words an inner analyzer
  // read from the poster frame ("shown", no moment); then every displayed technique no sentence showed gets its place.
  const parts = { text: inner?.text ?? localTextParts(input.item), spoken: video.spoken, shown: [...(inner?.shown ?? []), ...video.shown] };
  return { ...decorated, videoPost: buildVideoPost(placeSignals(parts, rest.signals)) };
}

/**
 * The video is done: every sentence is final (the glue closes them all when the video ends, the day's limit stops it, …), so
 * this result is not partial and nothing more is coming. Stricter than "not partial" alone: a line read from the picture with a
 * later `t` than the open spoken sentence also makes a result not partial while the video plays.
 */
const videoDone = (input: TranscriptInput) => input.transcript.length > 0 && input.transcript.every((c) => c.isFinal);

/**
 * The summary's two jobs for this result: "heard" was started with the analysis, "explain" starts now with the result's
 * timeline. Waits for both, at most SUMMARY_WAIT_MS (SUMMARY_FINAL_WAIT_MS on the video's last result, `videoDone`); what is
 * not back by then lands in the summarizer and in a later result. A fault here never costs the result: it is returned without
 * the summary.
 */
async function summarize(summarizer: VideoSummarizer, result: AnalysisResult, input: TranscriptInput, heard: Promise<void> | undefined): Promise<AnalysisResult> {
  try {
    const explained = summarizer.explain(input, result.timeline ?? []);
    const waitMs = !result.partial && videoDone(input) ? SUMMARY_FINAL_WAIT_MS : SUMMARY_WAIT_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, waitMs);
    });
    await Promise.race([Promise.all([heard, explained]).then(() => {}, () => {}), late]).finally(() => clearTimeout(timer));
    return withSummary(result, input, summarizer);
  } catch {
    return result;
  }
}

/** The summarizer's state as `videoSummary`, on a result that is a video result (a final sentence with real words), else unchanged. */
function withSummary(result: AnalysisResult, input: TranscriptInput, summarizer: VideoSummarizer | undefined): AnalysisResult {
  if (!summarizer || !input.transcript.some((c) => c.isFinal && hasWords(c.text))) return result;
  try {
    const summary = summarizer.current(input, result.timeline);
    return summary ? { ...result, videoSummary: summary } : result;
  } catch {
    return result;
  }
}

/** At least one real word: links, #hashtags and @mentions are not something the video said. */
const hasWords = (text: string) => /\p{L}{2,}/u.test(text.replace(/https?:\/\/\S+|[#@][\p{L}\p{N}_.]+/gu, ""));

/** Display line of a technique: what the local engine shows from here on counts as a part of the post's own words. */
const TEXT_PART_FROM = 0.5;

/**
 * The post's own words, read by the local engine (Local mode, a chat model, and every cloud result without a model
 * reading of them): the post alone, synchronous and cheap. Without `captions`: the caption file is what the VIDEO says.
 */
function localTextParts(item: FeedItem): VideoPostPart[] {
  return scoreSignals({ kind: "post", item: { ...item, captions: undefined } })
    .filter((s) => s.score >= TEXT_PART_FROM)
    .map((s) => ({ key: s.key, score: s.score, ...(s.evidence ? { evidence: s.evidence } : {}) }));
}

/**
 * Identity of a transcript state: the words, whether the last sentence is closed (closing it adds a timeline entry), and
 * the reader's language (a result can hold text a model wrote in that language, so a language change is not answered from memory).
 */
const textOf = (input: TranscriptInput) =>
  input.transcript.map((c) => c.text).join(" ") + (input.transcript.at(-1)?.isFinal ? " ■" : "") + `\u0000${input.lang ?? ""}`;
