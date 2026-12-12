/**
 * OpenAI directly (api.openai.com) instead of OpenRouter: request shapes, self-repair after a rejected parameter,
 * and the four features end to end against a fake OpenAI. Nothing here reaches the network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisInput, AnalyzerConfig, AudioChunk, FeedItem } from "@contracts";
import { createAnalyzer } from "../index";
import { createFactChecker } from "../factcheck";
import { chatCompletion, OPENAI_CONFIRM_MODEL, OPENAI_MODELS, providerOf, resetProviderMemory } from "../provider";
import { createTranscriber, seedContext } from "../stt";
import { confirmPrompt, createVision, picturePrompt } from "../vision";
import { chat, cite, installFetch, json } from "./fake-fetch";

const OPENAI_CHAT = "https://api.openai.com/v1/chat/completions";
const OPENAI_STT = "https://api.openai.com/v1/audio/transcriptions";
const OR_CHAT = "https://openrouter.ai/api/v1/chat/completions";
const bodyOf = (call: { init: RequestInit }) => JSON.parse(String(call.init.body)) as Record<string, unknown>;
const badParam = (message: string, param: string | null = null) => json({ error: { message, type: "invalid_request_error", param, code: "unsupported_parameter" } }, 400);
const base = { key: "sk-test", messages: [{ role: "user", content: "Answer in JSON." }], maxTokens: 100, label: "test" };
const item = (extra: Partial<FeedItem> = {}): FeedItem => ({ id: "x:1", platform: "x", author: { handle: "a" }, text: "", hashtags: [], media: [], scrapedAt: 0, ...extra });

test("provider is recognised by host, never by a look-alike", () => {
  assert.equal(providerOf(OPENAI_CHAT), "openai");
  assert.equal(providerOf(OR_CHAT), "openrouter");
  assert.equal(providerOf("https://api.openai.com.evil.example/v1/chat/completions"), "other");
  assert.equal(providerOf("not a url"), "other");
});

test("OpenRouter body is unchanged: temperature 0, max_tokens, the OpenRouter extras, X-Title", async () => {
  resetProviderMemory();
  const f = installFetch(() => chat("{}"));
  try {
    await chatCompletion({ ...base, url: OR_CHAT, model: "google/gemini-3.1-flash-lite", json: true, openRouter: { reasoning: { enabled: false } }, openAi: { web_search_options: {} } });
    const body = bodyOf(f.calls[0]!);
    assert.equal(body.temperature, 0);
    assert.equal(body.max_tokens, 100);
    assert.deepEqual(body.reasoning, { enabled: false });
    assert.equal(body.response_format, undefined);
    assert.equal(body.web_search_options, undefined, "OpenAI-only fields never go to OpenRouter");
    assert.equal((f.calls[0]!.init.headers as Record<string, string>)["X-Title"], "Contra");
  } finally {
    f.restore();
  }
});

test("OpenAI classic model: max_completion_tokens, temperature 0, JSON mode, no OpenRouter extras", async () => {
  resetProviderMemory();
  const f = installFetch(() => chat("{}"));
  try {
    await chatCompletion({ ...base, url: OPENAI_CHAT, model: "gpt-4o-mini", json: true, openRouter: { reasoning: { enabled: false }, plugins: [{ id: "web" }] } });
    const body = bodyOf(f.calls[0]!);
    assert.equal(body.max_completion_tokens, 100);
    assert.equal(body.max_tokens, undefined);
    assert.equal(body.temperature, 0);
    assert.deepEqual(body.response_format, { type: "json_object" });
    assert.equal(body.reasoning, undefined);
    assert.equal(body.plugins, undefined);
    assert.equal(body.reasoning_effort, undefined);
    assert.equal((f.calls[0]!.init.headers as Record<string, string>).authorization, "Bearer sk-test");
  } finally {
    f.restore();
  }
});

test("OpenAI reasoning model (by name): no temperature, lowest effort, a larger budget", async () => {
  resetProviderMemory();
  const f = installFetch(() => chat("{}"));
  try {
    await chatCompletion({ ...base, url: OPENAI_CHAT, model: "gpt-5-nano", json: true });
    const body = bodyOf(f.calls[0]!);
    assert.equal(body.temperature, undefined);
    assert.equal(body.reasoning_effort, "none");
    assert.equal(body.max_completion_tokens, 300);
  } finally {
    f.restore();
  }
});

test("self-repair: a rejected parameter is fixed, the request repeated, and the working shape remembered", async () => {
  resetProviderMemory();
  // A model whose name does not give it away: refuses temperature, then refuses the effort "minimal".
  const f = installFetch((_url, init) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    if ("temperature" in body) return badParam("Unsupported value: 'temperature' does not support 0 with this model. Only the default (1) value is supported.", "temperature");
    if (body.reasoning_effort === "none") return badParam("Unsupported value: 'reasoning_effort' does not support 'none' with this model.", "reasoning_effort");
    return chat('{"ok":true}');
  });
  try {
    const first = await chatCompletion({ ...base, url: OPENAI_CHAT, model: "future-model", json: true });
    assert.equal(first.content, '{"ok":true}');
    assert.equal(f.calls.length, 3, "two repairs, then the answer");
    assert.equal(bodyOf(f.calls[2]!).reasoning_effort, "minimal");
    await chatCompletion({ ...base, url: OPENAI_CHAT, model: "future-model", json: true });
    assert.equal(f.calls.length, 4, "second call goes out right the first time");
    assert.equal(bodyOf(f.calls[3]!).temperature, undefined);
  } finally {
    f.restore();
  }
});

test("self-repair: unknown field is dropped; neither token spelling accepted → no limit; never loops", async () => {
  resetProviderMemory();
  const f = installFetch((_url, init) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    if ("web_search_options" in body) return badParam("Unrecognized request argument supplied: web_search_options");
    if ("max_completion_tokens" in body) return badParam("Unsupported parameter: 'max_completion_tokens' is not supported with this model.", "max_completion_tokens");
    if ("max_tokens" in body) return badParam("Unsupported parameter: 'max_tokens' is not supported with this model.", "max_tokens");
    return chat("fine");
  });
  try {
    const r = await chatCompletion({ ...base, url: OPENAI_CHAT, model: "gpt-4.1-mini", openAi: { web_search_options: {} } });
    assert.equal(r.content, "fine");
    assert.equal(f.calls.length, 4);
  } finally {
    f.restore();
  }

  resetProviderMemory();
  const stubborn = installFetch(() => badParam("Unsupported value: 'temperature' does not support 0 with this model.", "temperature"));
  try {
    await assert.rejects(chatCompletion({ ...base, url: OPENAI_CHAT, model: "gpt-4.1-mini" }), /test 400/);
    assert.ok(stubborn.calls.length <= 3, `gave up after ${stubborn.calls.length} tries`);
  } finally {
    stubborn.restore();
  }
});

test("errors that are not about a parameter are not retried (wrong key, unknown model)", async () => {
  resetProviderMemory();
  const f = installFetch(() => json({ error: { message: "Incorrect API key provided.", type: "invalid_request_error", param: null, code: "invalid_api_key" } }, 401));
  try {
    await assert.rejects(chatCompletion({ ...base, url: OPENAI_CHAT, model: "gpt-4.1-mini" }), /test 401: Incorrect API key/);
    assert.equal(f.calls.length, 1);
  } finally {
    f.restore();
  }
});

test("technique scores through OpenAI: default model, scores and a verbatim quote; failure → local engine", async () => {
  resetProviderMemory();
  const config: AnalyzerConfig = { mode: "jev", jevApiUrl: OPENAI_CHAT, jevApiKey: "sk-test" };
  const text = "They don't want you to know this. Share before it gets deleted! Everyone is waking up.";
  const input: AnalysisInput = { kind: "post", item: item({ text }) };
  const answer = JSON.stringify({ signals: { urgency_language: { score: 0.9, evidence: "Share before it gets deleted" }, fear_framing: 0.2 }, explanation: "The post presses for quick sharing." });
  const f = installFetch(() => chat("```json\n" + answer + "\n```"));
  try {
    const r = await createAnalyzer(config).analyze(input);
    assert.equal(bodyOf(f.calls[0]!).model, OPENAI_MODELS.text);
    assert.equal(f.calls[0]!.url, OPENAI_CHAT);
    const urgency = r.signals.find((s) => s.key === "urgency_language")!;
    assert.equal(urgency.score, 0.9);
    assert.equal(urgency.evidence, "Share before it gets deleted");
    assert.equal(r.source, "jev");
  } finally {
    f.restore();
  }

  const down = installFetch(() => json({ error: { message: "The server had an error" } }, 500));
  try {
    const r = await createAnalyzer(config).analyze({ kind: "post", item: item({ id: "x:2", text }) });
    assert.equal(r.source, "local", "the feed never shows an error just because the API is down");
  } finally {
    down.restore();
  }
});

test("model from the URL fragment wins over the OpenAI default", async () => {
  resetProviderMemory();
  const f = installFetch(() => chat('{"signals":{}}'));
  try {
    await createAnalyzer({ mode: "jev", jevApiUrl: OPENAI_CHAT + "#gpt-4.1-nano", jevApiKey: "k" }).analyze({ kind: "post", item: item({ text: "A plain sentence about the weather today." }) });
    assert.equal(bodyOf(f.calls[0]!).model, "gpt-4.1-nano");
    assert.equal(f.calls[0]!.url, OPENAI_CHAT);
  } finally {
    f.restore();
  }
});

const WAV = Buffer.from(new Uint8Array(64)).toString("base64");
const chunk = (extra: Partial<AudioChunk> = {}): AudioChunk => ({ itemId: "t:1", audio: WAV, mime: "audio/wav", t0: 8, t1: 16, ended: false, ...extra });
const formOf = (call: { init: RequestInit }) => call.init.body as FormData;

test("speech-to-text through OpenAI: default model asks for plain json, text is spread over the chunk", async () => {
  const f = installFetch(() => json({ text: "This is the first sentence. And here comes the second one." }));
  try {
    const r = await createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "sk-test" }).transcribe(chunk());
    assert.equal(f.calls[0]!.url, OPENAI_STT);
    assert.equal(formOf(f.calls[0]!).get("model"), OPENAI_MODELS.stt);
    assert.equal(formOf(f.calls[0]!).get("response_format"), "json");
    assert.equal(r.configured, true);
    assert.deepEqual(r.segments, [
      { text: "This is the first sentence.", t: 8 },
      { text: "And here comes the second one.", t: 12 },
    ]);
  } finally {
    f.restore();
  }
});

test("speech-to-text: whisper-1 keeps real timestamps and drops segments that are not speech", async () => {
  const f = installFetch(() =>
    json({
      text: "Real words here. Thanks for watching!",
      segments: [
        { start: 1.5, text: " Real words here.", no_speech_prob: 0.02 },
        { start: 5, text: " Thanks for watching!", no_speech_prob: 0.9 },
      ],
    }),
  );
  try {
    const r = await createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "k", sttModel: "whisper-1" }).transcribe(chunk());
    assert.equal(formOf(f.calls[0]!).get("response_format"), "verbose_json");
    assert.deepEqual(r.segments, [{ text: "Real words here.", t: 9.5 }]);
    assert.equal(r.text, "Real words here.");
  } finally {
    f.restore();
  }
});

test("speech-to-text: a chunk of music that comes back as a stock subtitle line is treated as silence", async () => {
  for (const phantom of ["Thank you for watching.", "Untertitel der Amara.org-Community", "Vielen Dank fürs Zuschauen!"]) {
    const f = installFetch(() => json({ text: phantom }));
    try {
      const r = await createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "k" }).transcribe(chunk());
      assert.deepEqual(r.segments, [], phantom);
      assert.equal(r.text, "");
    } finally {
      f.restore();
    }
  }
  // …but the same words inside real speech stay
  const f = installFetch(() => json({ text: "He said thank you for watching and then walked off the stage." }));
  try {
    const r = await createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "k" }).transcribe(chunk());
    assert.equal(r.segments.length, 1);
  } finally {
    f.restore();
  }
});

test("speech-to-text: a whisper-named model that refuses verbose_json is asked again in plain json, once", async () => {
  const f = installFetch((_url, init) => ((init.body as FormData).get("response_format") === "verbose_json" ? json({ error: { message: "response_format 'verbose_json' is not compatible with model 'whisper-next'." } }, 400) : json({ text: "Hello there." })));
  try {
    const t = createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "k", sttModel: "whisper-next" });
    assert.equal((await t.transcribe(chunk())).text, "Hello there.");
    assert.equal(f.calls.length, 2);
    await t.transcribe(chunk());
    assert.equal(f.calls.length, 3, "remembered: no second refusal");
  } finally {
    f.restore();
  }
});

test("pictures through OpenAI: default model, JSON mode, image by URL; video frames in low detail", async () => {
  resetProviderMemory();
  const vision = createVision({ mode: "jev", visionApiUrl: OPENAI_CHAT, visionApiKey: "sk-test" })!;
  const f = installFetch(() => chat('{"text":"BREAKING NEWS","description":"a headline graphic","synthetic":0.1,"images":[{"synthetic":0.1,"reason":""}]}'));
  try {
    const r = await vision.look(item({ media: [{ type: "image", url: "https://img.example/a.jpg" }] }));
    assert.equal(r?.text, "BREAKING NEWS");
    const body = bodyOf(f.calls[0]!) as { model: string; messages: { content: { type: string; image_url?: { url: string; detail?: string } }[] }[]; reasoning?: unknown };
    assert.equal(body.model, OPENAI_MODELS.vision);
    assert.equal(body.reasoning, undefined);
    assert.deepEqual(body.messages[0]!.content[1]!.image_url, { url: "https://img.example/a.jpg" });

    f.calls.length = 0;
    const frames = await vision.lookFrames!(["data:image/jpeg;base64,/9j/AAAA", "data:image/jpeg;base64,/9j/BBBB"]);
    assert.deepEqual(frames, { synthetic: 0.1, reason: undefined });
    const frameBody = bodyOf(f.calls[0]!) as typeof body;
    assert.equal(frameBody.messages[0]!.content[1]!.image_url!.detail, "low");
  } finally {
    f.restore();
  }
});

test("fact-check through OpenAI, the chat way: search model, web_search_options, no OpenRouter plugin; sources from annotations only", async () => {
  resetProviderMemory();
  const f = installFetch(() => chat('{"verdict":"supported","confidence":0.8,"summary":"Official statistics confirm the figure."}', [cite("https://destatis.de/a")]));
  try {
    // the search model named in config → the chat way only; the default (Responses way first) is in responses-search.test.ts
    const r = await createFactChecker({ mode: "jev", factCheckApiUrl: OPENAI_CHAT, factCheckApiKey: "sk-test", factCheckModel: OPENAI_MODELS.search }).check({ claim: "Germany's unemployment rate was 6.3 percent in 2024.", lang: "en" });
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0]!.url, OPENAI_CHAT);
    const body = bodyOf(f.calls[0]!);
    assert.equal(body.model, OPENAI_MODELS.search);
    assert.deepEqual(body.web_search_options, {});
    assert.equal(body.plugins, undefined);
    assert.equal(body.temperature, undefined, "search models take no temperature");
    assert.equal(body.response_format, undefined);
    assert.equal(r.status, "web");
    assert.equal(r.verdict, "supported");
    assert.equal(r.sources[0]?.url, "https://destatis.de/a");
  } finally {
    f.restore();
  }
});

const OPENAI_DECISIONS = "https://api.openai.com/v1/decisions";

test("OpenAI Decisions API: predicate questions out, probabilities in; the whole Jev pipeline runs on it", async () => {
  const text = "They are destroying our country. Share this before it's too late! Wake up, people.";
  const f = installFetch((_url, init) => {
    const body = JSON.parse(String(init.body)) as { questions: { name: string }[] };
    return json({
      model: "gpt-6-luna",
      answers: body.questions.map((q) => ({ type: "predicate", name: q.name, probability: q.name === "fear_framing" ? 0.93 : q.name === "topic_politics" ? 0.8 : 0.04 })),
    });
  });
  try {
    const r = await createAnalyzer({ mode: "jev", jevApiUrl: OPENAI_DECISIONS, jevApiKey: "sk-test" }).analyze({ kind: "post", item: item({ text }) });
    const whole = f.calls.map(bodyOf).find((b) => (b.questions as unknown[]).length > 20)! as { model: string; input: string; questions: { type: string; name: string; instructions: string }[]; state?: unknown };
    assert.equal(f.calls[0]!.url, OPENAI_DECISIONS);
    assert.equal(whole.model, OPENAI_MODELS.decisions);
    assert.equal(whole.state, undefined, "Jev's field names are not sent to OpenAI");
    assert.match(whole.input, /"post_text":"They are destroying our country/);
    const fear = whole.questions.find((q) => q.name === "fear_framing")!;
    assert.equal(fear.type, "predicate");
    assert.match(fear.instructions, /Yes when: .+\nNo when: /s);
    assert.ok(whole.questions.some((q) => q.name === "humor") && whole.questions.some((q) => q.name === "topic_politics"), "tone and topic questions ride along");
    assert.equal((f.calls[0]!.init.headers as Record<string, string>)["X-Title"], undefined);

    assert.equal(r.source, "jev");
    // OpenAI's probabilities run high → p^4 (see OPENAI_SHARPEN): 0.93 → 0.75, still clearly shown
    assert.equal(r.signals.find((s) => s.key === "fear_framing")!.score, 0.75);
    assert.ok((r.signals.find((s) => s.key === "anger_framing")?.score ?? 0) < 0.3);
    assert.deepEqual(r.topics?.map((t) => t.key), ["politics"]);
  } finally {
    f.restore();
  }
});

test("OpenAI Decisions API: answers as a map are read too; an error or an empty answer → local engine", async () => {
  const text = "They are destroying our country. Share this before it's too late! Wake up, people.";
  const asMap = installFetch((_url, init) => {
    const body = JSON.parse(String(init.body)) as { questions: { name: string }[] };
    return json({ answers: Object.fromEntries(body.questions.map((q) => [q.name, { type: "predicate", probability: q.name === "fear_framing" ? 0.9 : 0.05 }])) });
  });
  try {
    const r = await createAnalyzer({ mode: "jev", jevApiUrl: OPENAI_DECISIONS, jevApiKey: "k" }).analyze({ kind: "post", item: item({ id: "x:map", text }) });
    assert.equal(r.signals.find((s) => s.key === "fear_framing")!.score, 0.66);
  } finally {
    asMap.restore();
  }
  for (const handler of [() => json({ error: { message: "Unknown parameter: 'input'." } }, 400), () => json({ answers: [] })]) {
    const f = installFetch(handler);
    try {
      const r = await createAnalyzer({ mode: "jev", jevApiUrl: OPENAI_DECISIONS, jevApiKey: "k" }).analyze({ kind: "post", item: item({ id: "x:err", text }) });
      assert.equal(r.source, "local");
    } finally {
      f.restore();
    }
  }
});

test("live video on OpenAI decisions: every finished sentence is scored once and lands on the timeline", async () => {
  const f = installFetch((_url, init) => {
    const body = JSON.parse(String(init.body)) as { input: string; questions: { name: string }[] };
    const hot = /afraid|destroy/.test(body.input);
    return json({ answers: body.questions.map((q) => ({ type: "predicate", name: q.name, probability: hot && q.name === "fear_framing" ? 0.97 : 0.03 })) });
  });
  try {
    const analyzer = createAnalyzer({ mode: "jev", jevApiUrl: OPENAI_DECISIONS, jevApiKey: "k" });
    const video = item({ id: "t:live", platform: "tiktok", media: [{ type: "video", url: "blob:x" }] });
    const chunk = (text: string, t: number, isFinal = true) => ({ itemId: video.id, text, isFinal, t, source: "stt" as const });
    // Only the decisions requests: on OpenAI the video summary (ai/video-summary.ts) sends its own chat requests next to them.
    const decisions = () => f.calls.filter((c) => c.url === OPENAI_DECISIONS).length;
    const first = await analyzer.analyze({ kind: "transcript", item: video, transcript: [chunk("Today I want to talk about my garden.", 0)] });
    assert.equal(first.timeline?.length ?? 0, 0);
    const callsAfterFirst = decisions();
    const second = await analyzer.analyze({
      kind: "transcript",
      item: video,
      transcript: [chunk("Today I want to talk about my garden.", 0), chunk("You should be very afraid, they will destroy everything you love.", 6)],
    });
    assert.deepEqual(second.timeline?.map((e) => [e.t, e.key]), [[6, "fear_framing"]]);
    // one whole-transcript request + one for the NEW sentence only (the first sentence is remembered)
    assert.equal(decisions() - callsAfterFirst, 2);
  } finally {
    f.restore();
  }
});

test("speech-to-text: each piece is sent with the words said just before it; a new video starts without", async () => {
  const texts = ["Today I want to", "talk about something important.", "And that is all."];
  let n = 0;
  const f = installFetch(() => json({ text: texts[n++] }));
  try {
    const t = createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "k" });
    await t.transcribe(chunk({ itemId: "ctx:1", t0: 0, t1: 3 }));
    await t.transcribe(chunk({ itemId: "ctx:1", t0: 3, t1: 6, ended: true }));
    await t.transcribe(chunk({ itemId: "ctx:1", t0: 0, t1: 3 }));
    assert.equal(formOf(f.calls[0]!).get("prompt"), null, "nothing was said before the first piece");
    assert.equal(formOf(f.calls[1]!).get("prompt"), "Today I want to");
    assert.equal(formOf(f.calls[2]!).get("prompt"), null, "the video had ended: played again = a fresh start");
  } finally {
    f.restore();
  }
});

test("speech-to-text: text a live session already delivered is the context of the first piece uploaded after it", async () => {
  const live = `${"Words from long before the seam. ".repeat(12)}They are destroying our country.`;
  const f = installFetch(() => json({ text: "Wake up, people." }));
  try {
    const t = createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "k" });
    seedContext("seed:1", live);
    seedContext("seed:2", "");
    await t.transcribe(chunk({ itemId: "seed:1" }));
    await t.transcribe(chunk({ itemId: "seed:2" }));
    assert.equal(formOf(f.calls[0]!).get("prompt"), live.slice(-220), "the last 220 characters, like after an uploaded piece");
    assert.equal(formOf(f.calls[1]!).get("prompt"), null, "no text, no context");
  } finally {
    f.restore();
  }
});

test("speech-to-text: a model without the context field is asked again without it; an echo of the context is not speech", async () => {
  let piece = 0;
  const refuses = installFetch((_url, init) => ((init.body as FormData).get("prompt") ? json({ error: { message: "Unknown parameter: 'prompt'." } }, 400) : json({ text: `Words of piece ${++piece}.` })));
  try {
    const t = createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "k", sttModel: "no-context-model" });
    await t.transcribe(chunk({ itemId: "ctx:2" }));
    assert.equal((await t.transcribe(chunk({ itemId: "ctx:2" }))).text, "Words of piece 2.");
    assert.equal(refuses.calls.length, 3, "one refusal, one repeat");
    await t.transcribe(chunk({ itemId: "ctx:2" }));
    assert.equal(refuses.calls.length, 4, "remembered for this model");
  } finally {
    refuses.restore();
  }

  const answers = ["They are destroying our country.", "They are destroying our country.", "Wake up, people."];
  let n = 0;
  const echo = installFetch(() => json({ text: answers[n++] }));
  try {
    const t = createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "k" });
    assert.equal((await t.transcribe(chunk({ itemId: "ctx:3" }))).segments.length, 1);
    assert.deepEqual((await t.transcribe(chunk({ itemId: "ctx:3" }))).segments, [], "music after the sentence came back as the sentence again");
    assert.equal((await t.transcribe(chunk({ itemId: "ctx:3" }))).text, "Wake up, people.");
    assert.equal(formOf(echo.calls[2]!).get("prompt"), "They are destroying our country.", "the context survives the dropped piece");
  } finally {
    echo.restore();
  }
});

test("speech-to-text: the language of a video is sent along once two pieces agree, and forgotten when the video ends", async () => {
  // what the model reports per piece: en, en, then a wrong "de" for a short English piece
  const reported = ["en", "en", "de", "en", "de"];
  let n = 0;
  const f = installFetch(() => json({ text: `Words of piece number ${n + 1}.`, languages: [{ code: reported[n++] }] }));
  try {
    const t = createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "k" });
    for (let i = 0; i < 3; i++) await t.transcribe(chunk({ itemId: "lang:1" }));
    await t.transcribe(chunk({ itemId: "lang:1", ended: true }));
    await t.transcribe(chunk({ itemId: "lang:1" }));
    const sent = f.calls.map((c) => formOf(c).get("language"));
    assert.deepEqual(sent, [null, null, "en", "en", null], "one piece is a guess, two are the language; a new start asks afresh");
  } finally {
    f.restore();
  }

  // a model that does not take the field: asked again without it, once
  let asked = 0;
  const refuses = installFetch((_url, init) =>
    (init.body as FormData).get("language") ? json({ error: { message: "Unknown parameter: 'language'." } }, 400) : json({ text: `Piece ${++asked} of this one.`, languages: [{ code: "en" }] }),
  );
  try {
    const t = createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "k", sttModel: "no-language-model" });
    for (let i = 0; i < 4; i++) await t.transcribe(chunk({ itemId: "lang:2" }));
    assert.equal(refuses.calls.length, 5, "four pieces, one refusal");
    assert.equal(asked, 4, "no piece is lost to the refusal");
  } finally {
    refuses.restore();
  }

  // whisper-1 names the language ("english"): not a code, so it is never sent back
  const named = installFetch(() => json({ text: "Some words that were said.", language: "english" }));
  try {
    const t = createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "k", sttModel: "gpt-transcribe" });
    for (let i = 0; i < 3; i++) await t.transcribe(chunk({ itemId: "lang:3" }));
    assert.deepEqual(named.calls.map((c) => formOf(c).get("language")), [null, null, null]);
  } finally {
    named.restore();
  }
});

// ── the final pass: the audio of a whole listening session once more, in one piece (AudioChunk.whole) ──────

test("speech-to-text: a whole session is sent without the words of its pieces and leaves the video's memory alone", async () => {
  const texts = ["They are destroying", "our country.", "They are destroying our country.", "Wake up, people."];
  let n = 0;
  const f = installFetch(() => json({ text: texts[n++] }));
  try {
    const t = createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "k" });
    await t.transcribe(chunk({ itemId: "whole:1", t0: 0, t1: 4 }));
    await t.transcribe(chunk({ itemId: "whole:1", t0: 4, t1: 12 }));
    // `ended` as the scraper sends it; here it must not be read as "the video is over, forget what was said"
    const whole = await t.transcribe(chunk({ itemId: "whole:1", t0: 0, t1: 12, ended: true, whole: true }));
    await t.transcribe(chunk({ itemId: "whole:1", t0: 12, t1: 20 }));
    assert.equal(formOf(f.calls[1]!).get("prompt"), "They are destroying");
    assert.equal(formOf(f.calls[2]!).get("prompt"), null, "the earlier words are the same audio: they would only hand their errors on");
    assert.equal(formOf(f.calls[3]!).get("prompt"), "our country.", "the context of the pieces is what it was before the whole session");
    assert.equal(whole.configured, true);
    assert.deepEqual(whole.segments, [{ text: "They are destroying our country.", t: 0 }], "spread over the session, from its start");
  } finally {
    f.restore();
  }
});

test("speech-to-text: a whole session that repeats the words before it is not taken for an echo; a stock line still is", async () => {
  const texts = ["They are destroying our country.", "They are destroying our country.", "Thank you for watching."];
  let n = 0;
  const f = installFetch(() => json({ text: texts[n++] }));
  try {
    const t = createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "k" });
    await t.transcribe(chunk({ itemId: "whole:2", t0: 0, t1: 4 }));
    // a piece that came back as exactly the words before it would be dropped (see the echo test above)
    assert.equal((await t.transcribe(chunk({ itemId: "whole:2", t0: 0, t1: 4, ended: true, whole: true }))).text, "They are destroying our country.");
    assert.deepEqual(await t.transcribe(chunk({ itemId: "whole:2", t0: 0, t1: 4, ended: true, whole: true })), { configured: true, text: "", segments: [] });
  } finally {
    f.restore();
  }
});

test("speech-to-text: a whole session gets the video's language while it is still known and never votes on it", async () => {
  let n = 0;
  const f = installFetch(() => json({ text: `Words of request number ${++n}.`, languages: [{ code: "en" }] }));
  try {
    const t = createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "k" });
    await t.transcribe(chunk({ itemId: "whole:3" })); // one vote for "en"
    await t.transcribe(chunk({ itemId: "whole:3", ended: true, whole: true })); // answered "en" too: not a second vote
    await t.transcribe(chunk({ itemId: "whole:3" })); // the second vote
    await t.transcribe(chunk({ itemId: "whole:3", ended: true, whole: true }));
    await t.transcribe(chunk({ itemId: "whole:3", ended: true })); // the last piece: the video is over, its language forgotten
    await t.transcribe(chunk({ itemId: "whole:3", ended: true, whole: true }));
    const sent = f.calls.map((c) => formOf(c).get("language"));
    assert.deepEqual(sent, [null, null, null, "en", "en", null]);
  } finally {
    f.restore();
  }
});

test("speech-to-text: a stock line the pieces' filter removed does not come back inside the text of the whole session", async () => {
  // two spoken sentences, then outro music: the last piece comes back as nothing but the stock line
  const texts = ["They are destroying our country.", "Wake up, people.", "Thank you for watching.", "They are destroying our country. Wake up, people. Thank you for watching."];
  let n = 0;
  const f = installFetch(() => json({ text: texts[n++] }));
  try {
    const t = createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "k" });
    await t.transcribe(chunk({ itemId: "whole:4", t0: 0, t1: 4 }));
    await t.transcribe(chunk({ itemId: "whole:4", t0: 4, t1: 8 }));
    assert.deepEqual((await t.transcribe(chunk({ itemId: "whole:4", t0: 8, t1: 16, ended: true }))).segments, [], "the piece of music");
    const whole = await t.transcribe(chunk({ itemId: "whole:4", t0: 0, t1: 16, ended: true, whole: true }));
    assert.equal(whole.text, "They are destroying our country. Wake up, people.");
    assert.deepEqual(whole.segments.map((s) => s.text), ["They are destroying our country.", "Wake up, people."]);
  } finally {
    f.restore();
  }
});

test("speech-to-text: a whole session gets a longer deadline than a piece, below the 30 s a service worker's fetch may take", async (t) => {
  const deadlines: number[] = [];
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, "timeout", (ms: number) => (deadlines.push(ms), timeout(ms)));
  const f = installFetch((url) => (url === OPENAI_STT ? json({ text: "Some words that were said." }) : chat("Some words that were said.")));
  try {
    const stt = createTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: "k" });
    await stt.transcribe(chunk({ itemId: "whole:5" }));
    await stt.transcribe(chunk({ itemId: "whole:5", ended: true, whole: true }));
    const viaChat = createTranscriber({ mode: "jev", sttApiUrl: OR_CHAT, sttApiKey: "k" });
    await viaChat.transcribe(chunk({ itemId: "whole:5" }));
    await viaChat.transcribe(chunk({ itemId: "whole:5", ended: true, whole: true }));
    const [piece, whole, chatPiece, chatWhole] = deadlines as [number, number, number, number];
    assert.equal(deadlines.length, 4);
    assert.ok(whole > piece && whole < 30_000, `${piece} ms for a piece, ${whole} ms for a whole session`);
    assert.deepEqual([chatPiece, chatWhole], [piece, whole], "the same on the chat kind of endpoint");
  } finally {
    f.restore();
  }
});

// ── the confirm look, the counted tokens, and the remembered request shape ──────────────────────────────────────

test("confirm look through OpenAI: the confirm model, thinking off, JSON mode, 900 tokens of room, no `detail`, 15 s; a plain look stays on the vision model", async (t) => {
  resetProviderMemory();
  const deadlines: number[] = [];
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, "timeout", (ms: number) => (deadlines.push(ms), timeout(ms)));
  const vision = createVision({ mode: "jev", visionApiUrl: OPENAI_CHAT, visionApiKey: "sk-test" })!;
  const f = installFetch(() => chat('{"kind":"photo","verdict":"signs","signs":[{"where":"left hand","what":"six fingers that merge at the tips"}],"mark":""}'));
  try {
    const picture = "data:image/jpeg;base64,/9j/AAAA";
    const confirmed = await vision.lookPicture!(picture, "en", { confirm: true });
    assert.deepEqual(confirmed, { verdict: "signs", signs: [{ where: "left hand", what: "six fingers that merge at the tips" }], kind: "photo", mark: undefined });
    await vision.lookPicture!(picture, "en");
    assert.equal(f.calls.length, 2);
    type Body = { model: string; reasoning_effort?: string; response_format?: unknown; max_completion_tokens?: number; max_tokens?: number; temperature?: number; reasoning?: unknown; messages: { content: { type: string; text?: string; image_url?: { url: string; detail?: string } }[] }[] };
    const [confirm, plain] = f.calls.map((c) => bodyOf(c) as unknown as Body) as [Body, Body];

    assert.equal(confirm.model, OPENAI_CONFIRM_MODEL);
    assert.equal(confirm.reasoning_effort, "none");
    assert.deepEqual(confirm.response_format, { type: "json_object" });
    assert.equal(confirm.max_completion_tokens, 900);
    assert.deepEqual([confirm.max_tokens, confirm.temperature, confirm.reasoning], [undefined, undefined, undefined]);
    assert.equal(confirm.messages[0]!.content[0]!.text, confirmPrompt("en"));
    assert.deepEqual(confirm.messages[0]!.content[1]!.image_url, { url: picture }, "the picture's bytes, without a `detail` field");
    assert.equal(f.calls[0]!.url, OPENAI_CHAT);

    assert.equal(plain.model, OPENAI_MODELS.vision);
    assert.equal(plain.messages[0]!.content[0]!.text, picturePrompt("en"));
    assert.deepEqual([plain.reasoning_effort, plain.max_completion_tokens], ["none", 900]);
    assert.deepEqual(deadlines, [15_000, 15_000]);
  } finally {
    f.restore();
  }
});

test("the tokens the provider counted are read from the response; a response without them has no `usage`", async () => {
  resetProviderMemory();
  const reply = (usage?: unknown) => json({ choices: [{ message: { role: "assistant", content: "{}" } }], ...(usage === undefined ? {} : { usage }) });
  const replies = [
    reply({ prompt_tokens: 1212, completion_tokens: 84, total_tokens: 1296, prompt_tokens_details: { cached_tokens: 0, image_tokens: 905 }, completion_tokens_details: { reasoning_tokens: 0 } }),
    reply({ prompt_tokens: 40, completion_tokens: 12 }),
    reply(),
    reply({ prompt_tokens: "many", completion_tokens: -1, prompt_tokens_details: null }),
    reply("n/a"),
  ];
  let n = 0;
  const f = installFetch(() => replies[n++]!);
  try {
    const ask = (url: string) => chatCompletion({ ...base, url, model: "gpt-6-luna", json: true });
    assert.deepEqual((await ask(OPENAI_CHAT)).usage, { prompt: 1212, image: 905, completion: 84, reasoning: 0 });
    assert.deepEqual((await ask(OR_CHAT)).usage, { prompt: 40, completion: 12 }, "the same on any chat-completions endpoint");
    for (const what of ["no usage block", "counts that are no counts", "a usage block that is no object"]) {
      const answer = await ask(OPENAI_CHAT);
      assert.equal("usage" in answer, false, what);
      assert.deepEqual(answer, { content: "{}", annotations: [] }, what);
    }
  } finally {
    f.restore();
  }
});

test("an empty answer that stopped at the budget ('length') leaves more room for the next request, because the shape is remembered whenever the response is ok", async () => {
  resetProviderMemory();
  const empty = () => json({ choices: [{ message: { role: "assistant", content: "" }, finish_reason: "length" }] });
  const replies = [empty, empty, () => chat('{"ok":true}'), () => chat('{"ok":true}')];
  let n = 0;
  const f = installFetch(() => replies[n++]!());
  try {
    const ask = () => chatCompletion({ ...base, url: OPENAI_CHAT, model: "gpt-6-luna", json: true });
    await assert.rejects(ask(), /test returned no content: answer budget used up before any text/);
    await assert.rejects(ask(), /answer budget used up/);
    assert.equal((await ask()).content, '{"ok":true}');
    await ask();
    // 100 tokens asked for: × 3 for a reasoning model, doubled after each empty "length" answer, then kept
    assert.deepEqual(f.calls.map((c) => bodyOf(c).max_completion_tokens), [300, 600, 1200, 1200]);
    // the rest of the shape is the one the provider took
    assert.deepEqual(f.calls.map((c) => bodyOf(c).reasoning_effort), ["none", "none", "none", "none"]);
  } finally {
    f.restore();
  }

  // the factor stops at twelve times the asked budget
  resetProviderMemory();
  const always = installFetch(empty);
  try {
    for (let i = 0; i < 5; i++) await assert.rejects(chatCompletion({ ...base, url: OPENAI_CHAT, model: "gpt-6-luna", json: true }), /answer budget used up/);
    assert.deepEqual(always.calls.map((c) => bodyOf(c).max_completion_tokens), [300, 600, 1200, 1200, 1200]);
  } finally {
    always.restore();
  }

  // a response that is NOT ok teaches nothing: a repair that never led to an accepted request is tried again from the start
  resetProviderMemory();
  let m = 0;
  const refused = installFetch(() => (m++ % 2 === 0 ? badParam("Unsupported value: 'reasoning_effort' does not support 'none' with this model.", "reasoning_effort") : json({ error: { message: "The server had an error" } }, 500)));
  try {
    for (let i = 0; i < 2; i++) await assert.rejects(chatCompletion({ ...base, url: OPENAI_CHAT, model: "gpt-6-luna", json: true }), /test 500/);
    assert.deepEqual(refused.calls.map((c) => bodyOf(c).reasoning_effort), ["none", "minimal", "none", "minimal"]);
  } finally {
    refused.restore();
  }
});
