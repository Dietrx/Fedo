/**
 * "Signs of AI generation" for pictures or video frames, end to end:
 *   npx tsx ai/dev/run-media.ts <image-url|file> [more…]            pictures of one post → checkItem
 *   npx tsx ai/dev/run-media.ts --frames <frame.jpg> [≤ 3 more]     frames of one video  → checkFrames
 *   npx tsx ai/dev/run-media.ts --picture <file> [--local]          ONE picture     → checkPicture
 *       what the file says about its origin (read locally from the original bytes) + the model's estimate.
 *       --local = Local mode: origin only, NO request (free; the way to try the origin reader on a real file)
 *   add --ai-label to simulate the platform's own "AI-generated" label (no network then)
 *   add --lang=de for the model-written reasons in German (default en)
 *
 * Uses the network and costs money when keys are in .env: VISION_* (or STT_* chat endpoint, or OPENROUTER_API_KEY)
 * for the vision model, SIGHTENGINE_API_USER/SECRET for the detector. OPENROUTER_API_KEY is read from the .env FILE
 * only (shell exports are ignored unless FEDO_ALLOW_SHELL_KEY=1). Local files are sent inline as data: URLs.
 */
import { existsSync, readFileSync } from "node:fs";
import type { AnalyzerConfig, FeedItem } from "@contracts";
import { createMediaChecker } from "../media-check";

const OR_CHAT = "https://openrouter.ai/api/v1/chat/completions";

const file: Record<string, string> = {};
if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2]) file[m[1]!] = m[2];
  }
}
const env = (name: string) => file[name] || (name === "OPENROUTER_API_KEY" && process.env.FEDO_ALLOW_SHELL_KEY !== "1" ? undefined : process.env[name]) || undefined;

const args = process.argv.slice(2);
const asFrames = args.includes("--frames");
const asPicture = args.includes("--picture");
const lang = args.find((a) => a.startsWith("--lang="))?.slice(7) || "en";
const aiLabel = args.includes("--ai-label");
const sources = args.filter((a) => !a.startsWith("--"));
if (!sources.length) {
  console.error("usage: npx tsx ai/dev/run-media.ts [--frames | --picture [--local]] [--ai-label] [--lang=de] <image-url|file> [more…]");
  process.exit(1);
}

const orKey = env("OPENROUTER_API_KEY");
const config: AnalyzerConfig = {
  mode: "jev",
  visionApiUrl: env("VISION_API_URL") ?? (orKey ? OR_CHAT : undefined),
  visionApiKey: env("VISION_API_KEY") ?? orKey,
  visionModel: env("VISION_MODEL"),
  sttApiUrl: env("STT_API_URL"),
  sttApiKey: env("STT_API_KEY"),
  detectorApiUser: env("SIGHTENGINE_API_USER"),
  detectorApiSecret: env("SIGHTENGINE_API_SECRET"),
};

const mime = (src: string) => (/\.png$/i.test(src) ? "image/png" : /\.webp$/i.test(src) ? "image/webp" : "image/jpeg");
const toUrl = (src: string) => (/^https?:/.test(src) ? src : `data:${mime(src)};base64,${readFileSync(src).toString("base64")}`);
const checker = createMediaChecker(config);
console.log(`vision: ${config.visionApiUrl || config.sttApiUrl ? "on" : "off"} · detector: ${config.detectorApiUser ? "on" : "off"}`);

const t0 = Date.now();
if (asPicture) {
  // The extension sends a reduced copy as `preview`; this harness sends the file itself (or its https address).
  const src = sources[0]!;
  const remote = /^https?:/.test(src);
  const check = await checker.checkPicture!({ preview: toUrl(src), original: remote ? undefined : readFileSync(src).toString("base64"), lang }, { model: !args.includes("--local") });
  console.log(`${Date.now() - t0} ms`);
  console.log(JSON.stringify(check, null, 2));
} else if (asFrames) {
  const frames = sources.slice(0, 4).map((s) => (/^https?:/.test(s) ? s : toUrl(s)));
  const item: FeedItem = { id: "tiktok:media-test", platform: "tiktok", author: { handle: "test" }, text: "", hashtags: [], media: [{ type: "video", url: "blob:test" }], scrapedAt: 0, labels: aiLabel ? { aiGenerated: true } : undefined };
  const v = await checker.checkFrames({ itemId: item.id, mediaIndex: 0, frames, t: frames.map((_, i) => i) }, item, lang);
  console.log(`${Date.now() - t0} ms`, v);
} else {
  const item: FeedItem = { id: "x:media-test", platform: "x", author: { handle: "test" }, text: "", hashtags: [], media: sources.map((s) => ({ type: "image" as const, url: toUrl(s) })), scrapedAt: 0, labels: aiLabel ? { aiGenerated: true } : undefined };
  const verdicts = await checker.checkItem(item);
  console.log(`${Date.now() - t0} ms`);
  for (const v of verdicts) console.log(`  #${v.mediaIndex} ${v.label.padEnd(11)} ${String(Math.round(v.aiScore * 100)).padStart(3)}%  ${v.provider}${v.reason ? `  ← ${v.reason}` : ""}`);
}
