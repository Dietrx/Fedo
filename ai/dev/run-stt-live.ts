/**
 * Live speech-to-text end to end in Node, exactly like the service worker does it:
 *   raw PCM file → 100 ms frames in real time (what scraper/audio-pcm.ts sends) → createLiveTranscriber (ai/stt-live.ts)
 *   → every StreamDown printed with its wall time, then the sentences with their video time.
 *
 *   npx tsx ai/dev/run-stt-live.ts <24kHz-mono.s16le> [--pause=6:40] [--kill=10] [--from=0]
 *     --pause=6:40   stop sending at second 6 of the file, wait 40 s, go on in the same turn
 *     --kill=10      close the underlying socket at second 10 (shows `down`, and that nothing comes after it)
 *     --from=0       start that many seconds into the file (a stream that starts in mid-speech garbles 3–4 s)
 *   make a test file:  ffmpeg -i in.wav -f s16le -ac 1 -ar 24000 out.24k.s16le
 *
 * THIS CALLS THE PAID API (about $0.017 per audio minute) and needs Node 22+ for the global WebSocket.
 * Needs STT_API_URL=https://api.openai.com/v1/audio/transcriptions and STT_API_KEY in .env. The key is never printed.
 */
import { existsSync, readFileSync } from "node:fs";
import type { StreamDown } from "@contracts";
import { createLiveTranscriber } from "../index";
import type { SocketLike } from "../stt-live";

if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1]! in process.env)) process.env[m[1]!] = m[2]!;
  }
}

const USAGE = "usage: npx tsx ai/dev/run-stt-live.ts <24kHz-mono.s16le> [--pause=6:40] [--kill=10] [--from=0]";
const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
if (!file) throw new Error(USAGE);
const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const seconds = (text: string | undefined, name: string) => {
  if (text === undefined) return undefined;
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0) throw new Error(`--${name}: not a number of seconds\n${USAGE}`);
  return n;
};
const [pauseAtText, pauseForText] = flag("pause")?.split(":") ?? [];
const pauseAt = seconds(pauseAtText, "pause");
const pauseFor = pauseAt === undefined ? 0 : (seconds(pauseForText, "pause") ?? 40);
const killAt = seconds(flag("kill"), "kill");
const from = seconds(flag("from"), "from") ?? 0;

const RATE = 24_000;
const FRAME_BYTES = (RATE / 10) * 2; // 100 ms of PCM16 mono
const pcm = readFileSync(file);
const totalSec = pcm.length / (RATE * 2);
console.log(`${file}: ${totalSec.toFixed(1)} s at 24 kHz mono (taken as raw PCM16, there is no header to check)`);
if (from >= totalSec) throw new Error(`--from=${from}: the file is only ${totalSec.toFixed(1)} s long`);

const started = Date.now();
const wall = () => `${((Date.now() - started) / 1000).toFixed(2).padStart(7)}s`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

if (typeof globalThis.WebSocket !== "function") throw new Error("this Node has no global WebSocket (needs Node 22+)");

// The socket the transcriber opens, kept so that --kill can cut it from outside (never its protocol list: the key is in there).
const opened: WebSocket[] = [];
const live = createLiveTranscriber(
  { mode: "mock", sttApiUrl: process.env.STT_API_URL, sttApiKey: process.env.STT_API_KEY, sttLive: process.env.STT_LIVE === "off" ? "off" : undefined },
  {
    socket(url, protocols) {
      console.log(`[${wall()}] socket → ${url}`);
      const ws = new WebSocket(url, protocols);
      opened.push(ws);
      return ws as unknown as SocketLike;
    },
  },
);
if (!live.available) throw new Error("live transcription is not available: STT_API_URL must be OpenAI's /audio/transcriptions, STT_API_KEY set, STT_LIVE not off");

const sentences = new Map<number, { text: string; t: number }>();
const count: Record<string, number> = {};
let over: StreamDown | undefined;
let settled: (() => void) | undefined;

const conn = live.connect("node", (m) => {
  count[m.type] = (count[m.type] ?? 0) + 1;
  if (m.type === "text") {
    sentences.set(m.seg, { text: m.text, t: m.t });
    console.log(`[${wall()}] text     #${m.seg} t=${m.t.toFixed(1)} upTo=${m.upTo.toFixed(1)}  "${m.text}"`);
  } else {
    console.log(`[${wall()}] ${m.type.padEnd(8)} ${JSON.stringify(m)}`);
  }
  if (m.type === "settled") settled?.();
  if (m.type === "end" || m.type === "down") over = m;
});

const round1 = (n: number) => Math.round(n * 10) / 10;
conn.message({ type: "open", itemId: "node:stt-live", t: from });

let t = from;
let killed = false;
let pauseDone = pauseAt === undefined;
let pausedMs = 0;
const first = Math.floor(from * 10) * FRAME_BYTES;
const begin = Date.now();
let sent = 0;
for (let at = first; at + FRAME_BYTES <= pcm.length && !over; at += FRAME_BYTES) {
  t = round1(from + (at - first + FRAME_BYTES) / (RATE * 2));
  if (!pauseDone && t > pauseAt!) {
    pauseDone = true;
    console.log(`[${wall()}] ── pause at ${round1(t - 0.1)} s for ${pauseFor} s`);
    const done = new Promise<void>((r) => (settled = r));
    conn.message({ type: "pause", t: round1(t - 0.1) });
    const asked = Date.now();
    await Promise.race([done, sleep(pauseFor * 1000)]);
    if (count.settled) console.log(`[${wall()}] ── settled ${((Date.now() - asked) / 1000).toFixed(2)} s after the pause (the plan expects <= 4.5 s)`);
    // The page pings every 20 s while paused; here nothing needs to be kept awake.
    await sleep(Math.max(0, pauseFor * 1000 - (Date.now() - asked)));
    pausedMs = Date.now() - asked;
    console.log(`[${wall()}] ── resume`);
  }
  if (!killed && killAt !== undefined && t > killAt) {
    killed = true;
    console.log(`[${wall()}] ── closing the socket from outside at ${killAt} s`);
    opened[0]?.close();
  }
  conn.message({ type: "audio", pcm: pcm.subarray(at, at + FRAME_BYTES).toString("base64"), t });
  sent++;
  // Real time: frame n goes out n × 100 ms after the first, the pause not counted.
  const due = begin + sent * 100 + pausedMs;
  await sleep(Math.max(0, due - Date.now()));
}

if (!over) {
  console.log(`[${wall()}] ── close at ${t} s`);
  conn.message({ type: "close", t });
  for (let i = 0; i < 100 && !over; i++) await sleep(100);
}
if (!over) console.log(`[${wall()}] ── no end after 10 s (the transcriber gives up after 5 s on its own: this should not happen)`);
conn.disconnect();

console.log("\nSentences:");
for (const [seg, s] of [...sentences].sort((a, b) => a[0] - b[0])) console.log(`  #${String(seg).padStart(2)}  ${s.t.toFixed(1).padStart(6)} s  ${s.text ? `"${s.text}"` : "(withdrawn)"}`);
console.log(`\nFull text: ${[...sentences.values()].map((s) => s.text).filter(Boolean).join(" ")}`);
console.log(`Messages: ${Object.entries(count).map(([k, n]) => `${k} ${n}`).join(" · ")}`);
// One `end` = one commit was sent (or none, when nothing was appended); `down` = no commit at all.
console.log(`Ended with: ${over ? JSON.stringify(over) : "nothing"}`);
process.exit(0);
