import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { TranscriptChunk } from "@contracts";
import { createTranscriptController } from "../transcript/controller";
import { setTestGlobals } from "./test-globals";

const caption = "https://example.test/clip.vtt";
const media = "https://example.test/clip.mp4";
const vtt = "WEBVTT\n\n00:00.000 --> 00:01.000\nOpening line";
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

function controller(t: TestContext, networkAllowed = () => true, sttEndpoint?: string) {
  const chunks: TranscriptChunk[] = [];
  const transcript = createTranscriptController({
    onItem() {},
    onTranscript: (chunk) => chunks.push(chunk),
    networkAllowed,
  }, { sttEndpoint });
  t.after(() => transcript.stop());
  const video = Object.assign(new EventTarget(), { currentTime: 0 }) as HTMLVideoElement;
  return { transcript, chunks, target: { itemId: "tiktok:clip", video } };
}

test("refused prefetch and active caption load make no requests and the same item can retry", async (t) => {
  let allowed = false;
  const urls: string[] = [];
  setTestGlobals(t, {
    fetch: async (url: string) => {
      urls.push(url);
      return new Response(vtt);
    },
  });
  const { transcript, target } = controller(t, () => allowed);
  const withCaptions = { ...target, captionUrls: [caption], mediaUrl: media };
  transcript.prefetch(target.itemId, [caption]);
  transcript.setActive(withCaptions);
  await settle();
  assert.deepEqual(urls, []);
  assert.equal(transcript.captionsNow(target.itemId), undefined);

  allowed = true;
  transcript.setActive(withCaptions);
  await settle();
  assert.deepEqual(urls, [caption]);
  assert.equal(transcript.captionsNow(target.itemId), "Opening line");
});

test("caption variants recheck consent and an interrupted prefetch can be retried", async (t) => {
  const mirror = "https://mirror.example.test/clip.vtt";
  let allowed = true;
  let first = true;
  const urls: string[] = [];
  setTestGlobals(t, {
    fetch: async (url: string) => {
      urls.push(url);
      if (first) {
        first = false;
        allowed = false;
        return new Response(null, { status: 503 });
      }
      if (url === caption) return new Response(null, { status: 503 });
      return new Response(vtt);
    },
  });
  const { transcript, target } = controller(t, () => allowed);
  transcript.prefetch(target.itemId, [caption, mirror]);
  await settle();
  assert.deepEqual(urls, [caption]);
  assert.equal(transcript.captionsNow(target.itemId), undefined);

  allowed = true;
  transcript.prefetch(target.itemId, [caption, mirror]);
  await settle();
  assert.deepEqual(urls, [caption, caption, mirror]);
  assert.equal(transcript.captionsNow(target.itemId), "Opening line");
});

test("STT blocks the probe while denied and rechecks consent before downloading media", async (t) => {
  const endpoint = "http://127.0.0.1:8181/probe-test";
  let allowed = false;
  let probeSignal: AbortSignal | undefined;
  const urls: string[] = [];
  setTestGlobals(t, {
    fetch: async (url: string, init?: RequestInit) => {
      urls.push(url);
      if (url === endpoint) {
        probeSignal = init?.signal ?? undefined;
        allowed = false;
      }
      return new Response(null, { status: 404 });
    },
  });
  const { transcript, target } = controller(t, () => allowed, endpoint);
  transcript.setActive({ ...target, mediaUrl: media });
  await settle();
  assert.deepEqual(urls, []);

  allowed = true;
  transcript.setActive({ ...target, mediaUrl: media });
  await settle();
  assert.deepEqual(urls, [endpoint]);
  assert.ok(probeSignal);
});

function fakeAudioDecode(t: TestContext) {
  setTestGlobals(t, {
    AudioContext: class {
      async decodeAudioData() { return { duration: 21 }; }
      async close() {}
    },
    OfflineAudioContext: class {
      createBufferSource() { return { connect() {}, start() {} }; }
      async startRendering() { return { getChannelData: () => new Float32Array(21 * 16_000) }; }
    },
  });
}

test("STT aborts its job when the first upload ends after consent is revoked", async (t) => {
  fakeAudioDecode(t);
  const endpoint = "http://127.0.0.1:8181/chunk-test";
  const calls: string[] = [];
  let allowed = true;
  let downloadSignal: AbortSignal | undefined;
  setTestGlobals(t, {
    fetch: async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push(`${method} ${url}`);
      if (url === media) downloadSignal = init?.signal ?? undefined;
      if (method === "POST") {
        allowed = false;
        return Response.json({ text: "First window" });
      }
      return new Response(new ArrayBuffer(1));
    },
  });
  const { transcript, target, chunks } = controller(t, () => allowed, endpoint);
  transcript.setActive({ ...target, mediaUrl: media });
  await settle();
  assert.deepEqual(calls, [`GET ${endpoint}`, `GET ${media}`, `POST ${endpoint}`]);
  assert.equal(downloadSignal?.aborted, true);
  assert.deepEqual(chunks, []);
});
