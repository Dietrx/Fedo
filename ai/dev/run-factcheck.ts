/**
 * Fact-check one claim end to end (web search via the OpenRouter web plugin):
 *   npx tsx ai/dev/run-factcheck.ts "<claim>" [--lang=de] [--context="surrounding text"]
 *
 * Uses the network and costs money (≈ 0.002–0.008 $ per check) when an endpoint is configured in .env:
 * FACTCHECK_API_URL/KEY, else the VISION_ or STT_ chat endpoint, else OPENROUTER_API_KEY. Like scripts/env.mjs,
 * OPENROUTER_API_KEY is read from the .env FILE only (a key exported in the shell is ignored unless
 * FEDO_ALLOW_SHELL_KEY=1). Without any endpoint it prints the honest offline answer and sends nothing.
 */
import { existsSync, readFileSync } from "node:fs";
import type { AnalyzerConfig } from "@contracts";
import { createFactChecker } from "../factcheck";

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
const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const claim = args.filter((a) => !a.startsWith("--")).join(" ").trim();
if (!claim) {
  console.error('usage: npx tsx ai/dev/run-factcheck.ts "<claim>" [--lang=de] [--context="..."]');
  process.exit(1);
}

const orKey = env("OPENROUTER_API_KEY");
const config: AnalyzerConfig = {
  mode: "jev",
  factCheckApiUrl: env("FACTCHECK_API_URL") ?? (orKey ? OR_CHAT : undefined),
  factCheckApiKey: env("FACTCHECK_API_KEY") ?? orKey,
  factCheckModel: env("FACTCHECK_MODEL"),
  factCheckSearchEngine: env("FACTCHECK_SEARCH_ENGINE"),
  visionApiUrl: env("VISION_API_URL"),
  visionApiKey: env("VISION_API_KEY"),
  sttApiUrl: env("STT_API_URL"),
  sttApiKey: env("STT_API_KEY"),
};

const t0 = Date.now();
const result = await createFactChecker(config).check({ claim, lang: flag("lang") ?? "en", context: flag("context") });
console.log(`${result.status} · ${result.verdict} (${result.confidence}) · ${Date.now() - t0} ms${result.model ? ` · ${result.model}` : ""}`);
console.log(`summary: ${result.summary}`);
for (const s of result.sources) console.log(`  source: ${s.title} <${s.url}>`);
if (result.status === "offline") console.log("(no endpoint configured: set OPENROUTER_API_KEY or FACTCHECK_API_URL/KEY in .env)");
