/**
 * Speech-to-text for video audio. Two kinds of endpoint, picked by the URL:
 *
 *   STT_API_URL=https://api.openai.com/v1/audio/transcriptions      (Whisper-style: multipart, exact timestamps)
 *   STT_API_URL=https://openrouter.ai/api/v1/chat/completions       (any audio-capable chat model via `input_audio`)
 *   STT_MODEL=google/gemini-3.1-flash-lite                           (default for the chat kind; `whisper-1` for the other)
 *
 * Input is always 16 kHz mono WAV (the scraper converts in the page), so every provider accepts it.
 * Output: the text plus sentence segments with a start time — the timeline needs the `t`.
 * Rule of this folder: no `chrome.*`, no `document` → the dev harness runs it in Node.
 */
import type { AnalyzerConfig, AudioChunk, TranscriptionResult, Transcriber } from "@contracts";
import { modelFor } from "./provider";

const TIMEOUT_MS = 20_000;
/**
 * A chunk with `whole: true` is a whole listening session (up to 90 s of audio, see scraper/video.ts) instead of a
 * 4–8 s piece, so its answer takes longer. Kept below 30 s on purpose: Chrome ends an extension service worker whose
 * fetch has had no response for 30 s, and that would take the other requests in flight with it. On a timeout the
 * text of the pieces stays. Not measured for more than 19 s of audio (answer after 1.6–3.7 s).
 */
const WHOLE_TIMEOUT_MS = 28_000;
const timeoutFor = (chunk: AudioChunk) => AbortSignal.timeout(chunk.whole ? WHOLE_TIMEOUT_MS : TIMEOUT_MS);
/** Measured on the same 8 s chunk: gemini-2.5-flash ~2.7 s, gemini-3.1-flash-lite ~1.1 s, identical transcript. */
const DEFAULT_CHAT_MODEL = "google/gemini-3.1-flash-lite";

const NOT_CONFIGURED: TranscriptionResult = { configured: false, text: "", segments: [] };

export function createTranscriber(config: AnalyzerConfig): Transcriber {
  const { sttApiUrl: url, sttApiKey: key } = config;
  if (!url || !key) {
    return { async transcribe() { return NOT_CONFIGURED; } };
  }
  const whisper = /\/audio\/transcriptions\/?$/.test(url);
  const model = whisper ? modelFor(url, "stt", config.sttModel, "whisper-1") : config.sttModel || DEFAULT_CHAT_MODEL;
  return {
    async transcribe(chunk) {
      if (!chunk.audio) return { configured: true, text: "", segments: [] };
      const res = whisper ? await viaWhisper(url, key, model, chunk) : await viaChat(url, key, model, chunk);
      return { configured: true, ...res };
    },
  };
}

// ── Whisper-style endpoint ────────────────────────────────────────────────────────────

/**
 * Only `whisper-1` (and whisper.cpp servers) return `verbose_json` with timestamped segments. The newer OpenAI
 * transcription models (`gpt-4o-transcribe`, `gpt-4o-mini-transcribe`, …) answer with plain `json` and refuse
 * `verbose_json` with a 400. Their text is spread evenly over the chunk instead (chunks are 4–8 s, so a sentence is
 * placed within a few seconds of where it was said). A whole session (`whole`) is spread over its t0..t1 the same
 * way; over minutes that is only rough, so the glue places its sentences by the pieces' times instead.
 */
const wantsVerbose = (model: string) => /whisper/i.test(model);
/** Formats a model refused once are not tried again (one wasted round trip per model, not per chunk). */
const plainOnly = new Set<string>();

/**
 * What was said just before this piece, per video. Every piece is transcribed on its own; without the words
 * before it the model has to guess the language and the topic anew each time (measured: an English video came
 * back with a German word in the middle). The API's `prompt` field is made for exactly this.
 */
const said = new Map<string, string>();
const MAX_TRACKED_VIDEOS = 50;
const CONTEXT_CHARS = 220;
/** Models that refused the `prompt` field once are not sent it again. */
const noPrompt = new Set<string>();

function remember(itemId: string, text: string, ended: boolean) {
  said.delete(itemId);
  if (ended) {
    languages.delete(itemId);
    return; // the video is over → the next thing heard under this id is a new start
  }
  if (text) said.set(itemId, text.slice(-CONTEXT_CHARS));
  if (said.size > MAX_TRACKED_VIDEOS) said.delete(said.keys().next().value!);
}

/**
 * v0.5: a live session (stt-live.ts) transcribed this video up to here and then stopped. The first piece that is
 * uploaded afterwards would be the "no words before it" case described above, so the glue hands over the text the
 * stream already delivered and it becomes that piece's `prompt`.
 */
export function seedContext(itemId: string, text: string): void {
  if (text) said.set(itemId, text.slice(-CONTEXT_CHARS));
}

/**
 * The language of a video. The model names the language it heard in every piece, and for a short piece it is
 * sometimes wrong (measured: 4 s of English reported as "de", and in two of six runs written down half in German:
 * "Share this video right now, bevor es zu spät ist."). So: once two pieces of a video were reported in the same
 * language, the following pieces are sent with it. Two, not one, so that a wrong first guess is never locked in.
 */
const languages = new Map<string, string[]>();
const LANGUAGE_VOTES = 2;
/** Models that refused the `language` field once are not sent it again. */
const noLanguage = new Set<string>();

function languageOf(itemId: string): string | undefined {
  const count = new Map<string, number>();
  for (const code of languages.get(itemId) ?? []) {
    count.set(code, (count.get(code) ?? 0) + 1);
    if (count.get(code)! >= LANGUAGE_VOTES) return code;
  }
  return undefined;
}

function noteLanguage(itemId: string, code: string | undefined) {
  if (!code) return;
  const heard = languages.get(itemId) ?? [];
  if (heard.length < 12) heard.push(code);
  languages.delete(itemId);
  languages.set(itemId, heard);
  if (languages.size > MAX_TRACKED_VIDEOS) languages.delete(languages.keys().next().value!);
}

async function viaWhisper(url: string, key: string, model: string, chunk: AudioChunk): Promise<Omit<TranscriptionResult, "configured">> {
  const signal = timeoutFor(chunk);
  // A whole session once more (`whole`): the words before it ARE this audio, as its pieces heard them. Sent along,
  // they would lead the model to repeat their errors, so it goes without, and it neither reads nor writes what is
  // remembered about the video (context, echo guard, language votes). Only the pinned language is used if still known.
  const before = chunk.whole ? undefined : said.get(chunk.itemId);
  const pinned = languageOf(chunk.itemId);
  const post = (format: "verbose_json" | "json", withContext: boolean, withLanguage: boolean) => {
    const form = new FormData();
    form.append("file", new Blob([bytes(chunk.audio)], { type: "audio/wav" }), "chunk.wav");
    form.append("model", model);
    form.append("response_format", format);
    if (withContext && before) form.append("prompt", before);
    if (withLanguage && pinned) form.append("language", pinned);
    return fetch(url, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: form, signal });
  };
  let format: "verbose_json" | "json" = wantsVerbose(model) && !plainOnly.has(model) ? "verbose_json" : "json";
  let context = !noPrompt.has(model);
  let language = !noLanguage.has(model);
  let res = await post(format, context, language);
  // A model that does not take a field says so with a 400 naming it → leave that field out, once, and remember.
  for (let repairs = 0; res.status === 400 && repairs < 3; repairs++) {
    const why = await res.text();
    if (format === "verbose_json" && /response_format|verbose_json/i.test(why)) {
      plainOnly.add(model);
      format = "json";
    } else if (language && pinned && /language/i.test(why)) {
      noLanguage.add(model);
      language = false;
    } else if (context && before && /prompt/i.test(why)) {
      noPrompt.add(model);
      context = false;
    } else throw new Error(`STT 400: ${why.slice(0, 200)}`);
    res = await post(format, context, language);
  }
  if (!res.ok) throw new Error(`STT ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const { language: heardIn, ...result } = await readTranscription(res, chunk);
  if (chunk.whole) return result;
  if (result.text) noteLanguage(chunk.itemId, heardIn);
  // The context is a hint, not audio: a piece that comes back as nothing but the words it was given heard nothing new.
  if (before && result.text && before.toLowerCase().endsWith(result.text.toLowerCase()) && result.text.length > 12) {
    remember(chunk.itemId, before, chunk.ended);
    return { text: "", segments: [] };
  }
  remember(chunk.itemId, result.text || before || "", chunk.ended);
  return result;
}

async function readTranscription(res: Response, chunk: AudioChunk): Promise<Omit<TranscriptionResult, "configured"> & { language?: string }> {
  const json = (await res.json()) as {
    text?: string;
    segments?: { start: number; text: string; no_speech_prob?: number }[];
    language?: unknown;
    languages?: { code?: unknown }[];
  };
  // Only a real language code can be sent back (`whisper-1` answers with a name like "english" → not used).
  const language = [json.languages?.[0]?.code, json.language].find((c): c is string => typeof c === "string" && /^[a-z]{2,3}$/.test(c));
  const segments = (json.segments ?? [])
    // whisper reports how likely a segment is not speech at all → drop those instead of scoring invented words
    .filter((s) => !(typeof s.no_speech_prob === "number" && s.no_speech_prob > NO_SPEECH))
    .map((s) => ({ text: s.text.trim(), t: round(chunk.t0 + s.start) }))
    .filter((s) => s.text && !isPhantom(s.text));
  if (json.segments?.length) return { text: segments.map((s) => s.text).join(" "), segments, language };
  const text = isPhantom(json.text ?? "") ? "" : (json.text ?? "").trim();
  if (!chunk.whole) return { text, segments: spread(text, chunk), language };
  // A whole session: the stock line that was dropped as a piece of its own (the music at the end) is one sentence
  // among the others here. It must not come back through the final pass → judged sentence by sentence.
  const sentences = spread(text, chunk).filter((s) => !isPhantom(s.text));
  return { text: sentences.map((s) => s.text).join(" "), segments: sentences, language };
}

const NO_SPEECH = 0.6;
/**
 * Speech models invent a few stock lines when a chunk holds only music or noise (they were trained on subtitle
 * files). A chunk that consists of nothing but such a line is not something anyone said in the video.
 */
const PHANTOMS = [
  /^(thanks?|thank you)( so much)? for watching[.!]*$/i,
  /^(please )?(like and )?subscribe( to (my|the|our) channel)?[.!]*$/i,
  /^subtitles? (by|made by|provided by) .{0,60}$/i,
  /^(vielen dank|danke) f(ü|ue)rs zuschauen[.!]*$/i,
  /^untertitel(ung)? (der|des|von|im auftrag) .{0,80}$/i,
  /^(bis zum n(ä|ae)chsten mal|tsch(ü|ue)ss)[.!]*$/i,
  /^[.…\s♪]*$/,
];
export const isPhantom = (text: string) => PHANTOMS.some((p) => p.test(text.replace(/\s+/g, " ").trim()));

// ── OpenAI-compatible chat endpoint with audio input ──────────────────────────────────

const PROMPT =
  "Transcribe the speech in this audio verbatim, in its original language. " +
  "Output only the transcript, nothing else. If nobody speaks, output exactly: [no speech]";

async function viaChat(url: string, key: string, model: string, chunk: AudioChunk): Promise<Omit<TranscriptionResult, "configured">> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: PROMPT },
            { type: "input_audio", input_audio: { data: chunk.audio, format: "wav" } },
          ],
        },
      ],
    }),
    signal: timeoutFor(chunk),
  });
  if (!res.ok) throw new Error(`STT ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  let text = (json.choices?.[0]?.message?.content ?? "").trim();
  // "[no speech]" as asked, but models also like "[music]", "(applause)", "♪ … ♪" → none of that is speech.
  text = text.replace(/\[[^\]]{0,40}\]|\([^)]{0,40}\)|♪[^♪]*♪|[♪🎵🎶]/gu, " ").replace(/\s+/g, " ").trim();
  return { text, segments: spread(text, chunk) };
}

// ── helpers ───────────────────────────────────────────────────────────────────────────

/** No timestamps from the model → split into sentences and spread them evenly over the chunk. */
export function spread(text: string, chunk: AudioChunk): { text: string; t: number }[] {
  const sentences = text.split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter(Boolean);
  const span = Math.max(0, chunk.t1 - chunk.t0);
  return sentences.map((s, i) => ({ text: s, t: round(chunk.t0 + (span * i) / sentences.length) }));
}

function bytes(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

const round = (n: number) => Math.round(n * 10) / 10;
