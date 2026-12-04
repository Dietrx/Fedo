import { existsSync, readFileSync } from "node:fs";
import type { AnalyzerConfig } from "@contracts";

export const DECISIONS = "https://openrouter.ai/api/alpha/decisions";
export const CHAT = "https://openrouter.ai/api/v1/chat/completions";
export type Mode = "local" | "jev" | "llm";

// Match ai/dev/eval.ts: keys already present in the environment take precedence.
// Exception: OPENROUTER_API_KEY counts only from .env (same rule as scripts/env.mjs), so a key that happens to be
// exported in a terminal never pays for an eval run by accident. FEDO_ALLOW_SHELL_KEY=1 opts in.
export function readEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  if (process.env.FEDO_ALLOW_SHELL_KEY !== "1") delete env.OPENROUTER_API_KEY;
  if (existsSync(".env")) for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1]! in env)) env[m[1]!] = m[2]!;
  }
  return env;
}

function routerKey(endpoint: string, env: NodeJS.ProcessEnv) {
  return new URL(endpoint).origin === new URL(CHAT).origin ? env.OPENROUTER_API_KEY : undefined;
}

export function analyzerConfig(mode: string, modelArg?: string, env: NodeJS.ProcessEnv = {}) {
  if (mode === "local") {
    if (modelArg) throw new Error("--model applies to jev or llm");
    return { mode, model: "local", endpoint: "", config: { mode: "mock" } } as const;
  }
  if (mode !== "jev" && mode !== "llm") throw new Error("Expected --analyzer=local|jev|llm");
  const defaultEndpoint = mode === "llm" ? CHAT : DECISIONS;
  const [base, fragment] = (env.JEV_API_URL || defaultEndpoint).split("#");
  let endpoint = base!;
  let model = modelArg || fragment;
  if (endpoint.replace(/\/$/, "") === (mode === "llm" ? DECISIONS : CHAT)) {
    endpoint = defaultEndpoint;
    model = modelArg;
  }
  if (/\/chat\/completions\/?$/.test(endpoint) !== (mode === "llm")) throw new Error("JEV_API_URL incompatible with analyzer mode");
  model ||= mode === "llm" ? "anthropic/claude-haiku-4.5" : "typesafe/jev-1.13";
  const key = env.JEV_API_KEY || routerKey(endpoint, env);
  if (!key) throw new Error("Cloud analyzer requires JEV_API_KEY or an OpenRouter key for its endpoint");
  const config: AnalyzerConfig = { mode: "jev", jevApiUrl: endpoint + "#" + model, jevApiKey: key };
  return { mode, model, endpoint, config } as const;
}

export function factConfig(env: NodeJS.ProcessEnv): AnalyzerConfig {
  const url = env.FACTCHECK_API_URL || env.VISION_API_URL || env.STT_API_URL || CHAT;
  const key = env.FACTCHECK_API_KEY || (url === env.VISION_API_URL && env.VISION_API_KEY)
    || (url === env.STT_API_URL && env.STT_API_KEY) || routerKey(url, env);
  return key ? { mode: "jev", factCheckApiUrl: url, factCheckApiKey: key, factCheckModel: env.FACTCHECK_MODEL,
    factCheckSearchEngine: env.FACTCHECK_SEARCH_ENGINE } : { mode: "mock" };
}
