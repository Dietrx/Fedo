import { existsSync, readFileSync } from "node:fs";

export function loadEnv(path = ".env") {
  const env = {};
  if (existsSync(path)) {
    for (const line of readFileSync(path, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m) env[m[1]] = m[2];
    }
  }
  // OPENROUTER_API_KEY is only taken from the .env file, never from the shell: a key that happens to be
  // exported in someone's terminal must not end up compiled into a build folder by accident.
  const { OPENROUTER_API_KEY: _ignored, ...shell } = process.env;
  return withOpenRouterDefaults({ ...shell, ...env, ...(process.env.FEDO_ALLOW_SHELL_KEY === "1" ? { OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY } : {}) });
}

const OR_CHAT = "https://openrouter.ai/api/v1/chat/completions";
const OR_DECISIONS = "https://openrouter.ai/api/alpha/decisions";

/**
 * v0.3: ONE key for everything. With only OPENROUTER_API_KEY set, every cloud feature gets a sensible endpoint:
 * Jev for the technique scores, Gemini Flash-Lite for speech, pictures and fact-checks (with web search).
 * Anything set explicitly in .env wins. Empty values count as "not set".
 */
export function withOpenRouterDefaults(env) {
  const key = env.OPENROUTER_API_KEY;
  if (!key) return env;
  const out = { ...env };
  const fill = (name, value) => { if (!out[name]) out[name] = value; };
  fill("FEDO_ANALYZER", "jev");
  fill("JEV_API_URL", OR_DECISIONS);
  fill("JEV_API_KEY", key);
  fill("STT_API_URL", OR_CHAT);
  fill("STT_API_KEY", key);
  fill("VISION_API_URL", OR_CHAT);
  fill("VISION_API_KEY", key);
  fill("FACTCHECK_API_URL", OR_CHAT);
  fill("FACTCHECK_API_KEY", key);
  return out;
}
