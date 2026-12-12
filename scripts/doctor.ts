/**
 * Self-test of the cloud features with the keys in .env, against the REAL provider:
 *   npm run doctor            every feature once (costs well under one cent)
 *   npm run doctor -- --json  machine-readable result
 *
 * It uses exactly the config a build would get (scripts/env.mjs) and the same ai/ code the extension runs, so a
 * green doctor means the background worker's requests are accepted. What it checks, one line each:
 *   models      the default models exist for this key (OpenAI: GET /v1/models)
 *   techniques  a persuasive post is scored by the cloud model, not by the local fallback
 *   live        a growing video transcript is re-scored and its sentences land on the timeline
 *   speech      spoken English and German (macOS `say`) come back as the right words
 *   pictures    text written in a picture is read; video frames get a score
 *   fact-check  a claim comes back with a verdict and at least one web source
 * No key value is ever printed.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { createAnalyzer, createFactChecker, createTranscriber } from "../ai/index";
import { providerOf } from "../ai/provider";
import { createVision } from "../ai/vision";
import type { AnalyzerConfig, FeedItem } from "../contracts/index";
// @ts-expect-error plain .mjs without types
import { analyzerConfigFrom, loadEnv } from "./env.mjs";

const asJson = process.argv.includes("--json");
// `--png=<file>`: only write the test picture (to look at what the vision model is shown), then stop.
const pngOut = process.argv.find((a) => a.startsWith("--png="))?.slice(6);
if (pngOut) {
  // `--text="LINE ONE|LINE TWO"` (capital letters and spaces) for other test pictures
  const lines = process.argv.find((a) => a.startsWith("--text="))?.slice(7).split("|");
  writeFileSync(pngOut, textPng(lines?.length ? lines : ["BREAKING NEWS", "SHARE NOW"]));
  process.exit(0);
}
const config = analyzerConfigFrom(loadEnv()) as AnalyzerConfig;

interface Check {
  name: string;
  ok: boolean;
  /** not configured → neither pass nor fail */
  skipped?: boolean;
  detail: string;
  ms?: number;
}
const checks: Check[] = [];
const warnings: string[] = [];
const realWarn = console.warn;
console.warn = (...args: unknown[]) => void warnings.push(args.map(String).join(" "));
const lastWarning = () => warnings.at(-1)?.replace(/^\[fedo:ai\]\s*/, "").slice(0, 260) ?? "no error message";

async function check(name: string, configured: boolean, run: () => Promise<{ ok: boolean; detail: string }>) {
  if (!configured) return void checks.push({ name, ok: false, skipped: true, detail: "not configured in .env" });
  const t0 = Date.now();
  warnings.length = 0;
  try {
    const r = await run();
    checks.push({ name, ...r, ms: Date.now() - t0 });
  } catch (e) {
    checks.push({ name, ok: false, detail: e instanceof Error ? e.message.slice(0, 260) : String(e), ms: Date.now() - t0 });
  }
  if (!asJson) print(checks.at(-1)!);
}

function print(c: Check) {
  const mark = c.skipped ? "–" : c.ok ? "✓" : "✗";
  console.log(`${mark} ${c.name.padEnd(11)} ${c.ms !== undefined ? `${String(c.ms).padStart(5)} ms  ` : ""}${c.detail}`);
}

const where = (url?: string) => (url ? `${providerOf(url)} (${new URL(url).pathname})` : "off");
if (!asJson) {
  console.log(`Fedo doctor · analyzer: ${config.mode}`);
  console.log(`  techniques → ${where(config.jevApiUrl)}\n  speech     → ${where(config.sttApiUrl)}\n  pictures   → ${where(config.visionApiUrl)}\n  fact-check → ${where(config.factCheckApiUrl)}\n`);
}

const levelOf = (overall: unknown) => (overall && typeof overall === "object" ? String((overall as { level?: unknown }).level ?? "none") : String(overall ?? "none"));
const item = (extra: Partial<FeedItem>): FeedItem => ({ id: "doctor:" + Math.random().toString(36).slice(2), platform: "x", author: { handle: "doctor" }, text: "", hashtags: [], media: [], scrapedAt: Date.now(), ...extra });

// ── models ────────────────────────────────────────────────────────────────────────────
const openAiKey = [
  [config.jevApiUrl, config.jevApiKey],
  [config.sttApiUrl, config.sttApiKey],
  [config.visionApiUrl, config.visionApiKey],
  [config.factCheckApiUrl, config.factCheckApiKey],
].find(([url, key]) => url && key && providerOf(url) === "openai")?.[1];

await check("models", Boolean(openAiKey), async () => {
  const res = await fetch("https://api.openai.com/v1/models", { headers: { authorization: `Bearer ${openAiKey}` }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return { ok: false, detail: `the key was refused (${res.status}): ${((await res.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message?.slice(0, 160) ?? ""}` };
  const ids = new Set(((await res.json()) as { data?: { id: string }[] }).data?.map((m) => m.id) ?? []);
  const { OPENAI_MODELS } = await import("../ai/provider");
  const wanted = [...new Set([config.jevApiUrl?.split("#")[1], config.sttModel, config.visionModel, config.factCheckModel, ...Object.values(OPENAI_MODELS)].filter((m): m is string => !!m))];
  const missing = wanted.filter((m) => !ids.has(m));
  const cheap = [...ids].filter((id) => /luna|mini|nano|transcribe|search/.test(id) && !/realtime|audio|tts|image/.test(id)).sort();
  return { ok: !missing.length, detail: missing.length ? `not available for this key: ${missing.join(", ")} · available: ${cheap.join(", ")}` : `${ids.size} models visible, all defaults available` };
});

// ── techniques ────────────────────────────────────────────────────────────────────────
const POST = "They are destroying our country and nobody is allowed to say it. Share this before it gets deleted! Wake up, people, it is almost too late.";
const cloudText = config.mode === "jev" && Boolean(config.jevApiUrl && config.jevApiKey);
// no vision here: this check is about text only
const analyzer = createAnalyzer({ ...config, visionApiUrl: undefined, visionApiKey: undefined, sttApiUrl: undefined, sttApiKey: undefined });

await check("techniques", cloudText, async () => {
  const r = await analyzer.analyze({ kind: "post", item: item({ text: POST }) });
  if (r.source === "local" || r.source === "mock") return { ok: false, detail: `the cloud model did not answer, the local engine stepped in: ${lastWarning()}` };
  const top = r.signals.filter((s) => s.score >= 0.5).sort((a, b) => b.score - a.score).slice(0, 4).map((s) => `${s.key} ${Math.round(s.score * 100)}%`);
  return { ok: top.length > 0, detail: top.length ? `level ${levelOf(r.overall)} · ${top.join(", ")}` : "answered, but found no technique in an obviously persuasive post" };
});

await check("neutral", cloudText, async () => {
  const r = await analyzer.analyze({ kind: "post", item: item({ text: "The city library reopens on Monday after the renovation. Opening hours stay the same, the new reading room is on the second floor." }) });
  if (r.source === "local" || r.source === "mock") return { ok: false, detail: `fell back to the local engine: ${lastWarning()}` };
  const hot = r.signals.filter((s) => s.score >= 0.5 && s.key !== "factual_claim").map((s) => `${s.key} ${Math.round(s.score * 100)}%`);
  return { ok: !hot.length, detail: hot.length ? `false alarm on a neutral notice: ${hot.join(", ")}` : `level ${levelOf(r.overall)}, no false alarm` };
});

// ── live transcript ───────────────────────────────────────────────────────────────────
await check("live", cloudText, async () => {
  const video = item({ platform: "tiktok", media: [{ type: "video", url: "blob:doctor" }] });
  const say = (text: string, t: number) => ({ itemId: video.id, text, isFinal: true, t, source: "stt" as const });
  const lines = [say("Hi everyone, today I want to show you my morning routine.", 0), say("But first, you should be really afraid, because they are coming to destroy everything you love.", 5), say("Share this video right now before it gets deleted!", 11)];
  const t0 = Date.now();
  const first = await analyzer.analyze({ kind: "transcript", item: video, transcript: lines.slice(0, 1) });
  const firstMs = Date.now() - t0;
  await analyzer.analyze({ kind: "transcript", item: video, transcript: lines.slice(0, 2) });
  const last = await analyzer.analyze({ kind: "transcript", item: video, transcript: lines });
  if ([first, last].some((r) => r.source === "local" || r.source === "mock")) return { ok: false, detail: `fell back to the local engine: ${lastWarning()}` };
  const marks = (last.timeline ?? []).map((e) => `${e.t}s ${e.key}`);
  return { ok: marks.length > 0 && (first.timeline?.length ?? 0) === 0, detail: `first update ${firstMs} ms · timeline: ${marks.join(", ") || "empty"}` };
});

// ── speech ────────────────────────────────────────────────────────────────────────────
const SPOKEN = [
  { voice: undefined, lang: "en", text: "The government does not want you to know this. Share this video before it gets deleted." },
  { voice: "Anna", lang: "de", text: "Das wollen sie euch verschweigen. Teilt dieses Video, bevor es gelöscht wird." },
];
const words = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\s]/gu, "").split(/\s+/).filter(Boolean);

await check("speech", Boolean(config.sttApiUrl && config.sttApiKey), async () => {
  const dir = mkdtempSync(join(tmpdir(), "fedo-doctor-"));
  const transcriber = createTranscriber(config);
  const parts: string[] = [];
  let ok = true;
  try {
    for (const s of SPOKEN) {
      const file = join(dir, `${s.lang}.wav`);
      try {
        execFileSync("say", [...(s.voice ? ["-v", s.voice] : []), "-o", file, "--data-format=LEI16@16000", s.text], { stdio: "ignore" });
      } catch {
        parts.push(`${s.lang}: no voice "${s.voice}" on this Mac, skipped`);
        continue;
      }
      const t0 = Date.now();
      const r = await transcriber.transcribe({ itemId: "doctor", audio: readFileSync(file).toString("base64"), mime: "audio/wav", t0: 0, t1: 6, ended: true });
      const heard = new Set(words(r.text));
      const want = words(s.text);
      const hit = want.filter((w) => heard.has(w)).length / want.length;
      if (hit < 0.8) ok = false;
      parts.push(`${s.lang}: ${Math.round(hit * 100)}% of the words in ${Date.now() - t0} ms, ${r.segments.length} sentence(s)`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return { ok, detail: parts.join(" · ") };
});

// ── pictures ──────────────────────────────────────────────────────────────────────────
await check("pictures", Boolean(createVision(config)), async () => {
  const vision = createVision(config)!;
  const png = "data:image/png;base64," + textPng(["BREAKING NEWS", "SHARE NOW"]).toString("base64");
  const t0 = Date.now();
  const seen = await vision.look(item({ media: [{ type: "image", url: png }] }));
  const lookMs = Date.now() - t0;
  if (!seen) return { ok: false, detail: `no answer for a picture: ${lastWarning()}` };
  const read = /BREAKING\s+NEWS/i.test(seen.text) && /SHARE\s+NOW/i.test(seen.text);
  const t1 = Date.now();
  const frames = await vision.lookFrames?.([png, png]);
  return {
    ok: read && frames !== undefined,
    detail: `read "${seen.text.slice(0, 40)}" in ${lookMs} ms · video frames: ${frames ? `score ${frames.synthetic} in ${Date.now() - t1} ms` : `no answer (${lastWarning()})`}`,
  };
});

// ── fact-check ────────────────────────────────────────────────────────────────────────
const factChecker = createFactChecker(config);
await check("fact-check", Boolean(config.factCheckApiUrl && config.factCheckApiKey), async () => {
  const r = await factChecker.check({ claim: "The Eiffel Tower is located in Berlin.", lang: "en" });
  if (r.status !== "web") return { ok: false, detail: `status ${r.status}: ${lastWarning()}` };
  return { ok: r.sources.length > 0 && r.verdict === "unsupported", detail: `verdict ${r.verdict} (${Math.round(r.confidence * 100)}%), ${r.sources.length} source(s), first: ${r.sources[0]?.publisher ?? "none"}` };
});

console.warn = realWarn;
const failed = checks.filter((c) => !c.ok && !c.skipped);
if (asJson) console.log(JSON.stringify({ ok: !failed.length, checks }, null, 2));
else console.log(failed.length ? `\n${failed.length} check(s) failed.` : checks.every((c) => c.skipped) ? "\nNothing is configured: put a key into .env (bash scripts/save-key.sh)." : "\nAll configured features answered.");
process.exit(failed.length ? 1 : 0);

// ── a picture with text, made here (no image library, no download) ────────────────────
/** White PNG with black block letters, 5×7 dots per letter. */
function textPng(lines: string[]): Buffer {
  const FONT: Record<string, string[]> = {
    A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
    H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
    K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
    C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  };
  const scale = 6;
  const pad = 24;
  const width = pad * 2 + Math.max(...lines.map((l) => l.length)) * 6 * scale;
  const height = pad * 2 + lines.length * 10 * scale;
  const pixels = Buffer.alloc(width * height, 255);
  lines.forEach((line, row) => {
    [...line].forEach((ch, col) => {
      (FONT[ch] ?? FONT[" "]!).forEach((bits, y) => {
        [...bits].forEach((bit, x) => {
          if (bit !== "1") return;
          for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) pixels[(pad + row * 10 * scale + y * scale + dy) * width + pad + col * 6 * scale + x * scale + dx] = 0;
        });
      });
    });
  });
  // 8-bit greyscale PNG: each row is a filter byte (0) plus the pixels
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) pixels.copy(raw, y * (width + 1) + 1, y * width, (y + 1) * width);
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 0, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

function crc32(buf: Buffer): number {
  let crc = ~0;
  for (const byte of buf) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}
