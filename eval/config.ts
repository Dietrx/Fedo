import { existsSync, readFileSync } from "node:fs";
import type { AnalyzerConfig } from "@contracts";

export const DECISIONS = "https://openrouter.ai/api/alpha/decisions";
export const CHAT = "https://openrouter.ai/api/v1/chat/completions";
export const OPENAI_DECISIONS = "https://api.openai.com/v1/decisions";
export const OPENAI_CHAT = "https://api.openai.com/v1/chat/completions";
/** OpenAI's own names (no vendor prefix): the Decisions API and the chat model both default to this one. */
export const OPENAI_DEFAULT_MODEL = "gpt-6-luna";
export type Mode = "local" | "jev" | "llm";
export type Provider = "openrouter" | "openai";

// Match ai/dev/eval.ts: keys already present in the environment take precedence.
// Exception: OPENROUTER_API_KEY counts only from .env (same rule as scripts/env.mjs), so a key that happens to be
// exported in a terminal never pays for an eval run by accident. FEDO_ALLOW_SHELL_KEY=1 opts in.
export function readEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  if (process.env.FEDO_ALLOW_SHELL_KEY !== "1") {
    delete env.OPENROUTER_API_KEY;
    delete env.OPENAI_API_KEY; // same rule: very often exported in a terminal
  }
  if (existsSync(".env")) for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1]! in env)) env[m[1]!] = m[2]!;
  }
  return env;
}

function routerKey(endpoint: string, env: NodeJS.ProcessEnv) {
  return new URL(endpoint).origin === new URL(CHAT).origin ? env.OPENROUTER_API_KEY : undefined;
}

export function analyzerConfig(mode: string, modelArg?: string, env: NodeJS.ProcessEnv = {}, provider: string = "openrouter") {
  if (mode === "local") {
    if (modelArg) throw new Error("--model applies to jev or llm");
    return { mode, model: "local", endpoint: "", config: { mode: "mock" } } as const;
  }
  if (mode !== "jev" && mode !== "llm") throw new Error("Expected --analyzer=local|jev|llm");
  if (provider !== "openrouter" && provider !== "openai") throw new Error("Expected --provider=openrouter|openai");
  if (provider === "openai") {
    // OpenAI directly: "jev" = its Decisions API (the same pipeline as Jev), "llm" = a chat model. JEV_API_URL is
    // not consulted, so one .env can hold both keys and the two providers are compared with a flag.
    const endpoint = mode === "llm" ? OPENAI_CHAT : OPENAI_DECISIONS;
    const model = modelArg || OPENAI_DEFAULT_MODEL;
    if (!env.OPENAI_API_KEY) throw new Error("--provider=openai requires OPENAI_API_KEY in .env");
    const config: AnalyzerConfig = { mode: "jev", jevApiUrl: endpoint + "#" + model, jevApiKey: env.OPENAI_API_KEY };
    return { mode, model: "openai:" + model, endpoint, config } as const;
  }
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
