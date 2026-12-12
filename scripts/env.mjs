import { existsSync, readFileSync } from "node:fs";

/** Keys that switch on a whole cloud profile. They count only from the .env FILE, see `loadEnv`. */
const PROFILE_KEYS = ["OPENROUTER_API_KEY", "OPENAI_API_KEY"];

export function loadEnv(path = ".env") {
  const env = {};
  if (existsSync(path)) {
    for (const line of readFileSync(path, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m) env[m[1]] = m[2];
    }
  }
  // Profile keys are only taken from the .env file, never from the shell: a key that happens to be exported in
  // someone's terminal (OPENAI_API_KEY very often is) must not end up compiled into a build folder by accident.
  const shell = { ...process.env };
  for (const name of PROFILE_KEYS) delete shell[name];
  const optIn = process.env.FEDO_ALLOW_SHELL_KEY === "1" ? Object.fromEntries(PROFILE_KEYS.filter((k) => process.env[k]).map((k) => [k, process.env[k]])) : {};
  return withCloudDefaults({ ...shell, ...env, ...optIn });
}

const OR_CHAT = "https://openrouter.ai/api/v1/chat/completions";
const OR_DECISIONS = "https://openrouter.ai/api/alpha/decisions";
const OPENAI_CHAT = "https://api.openai.com/v1/chat/completions";
const OPENAI_DECISIONS = "https://api.openai.com/v1/decisions";
const OPENAI_STT = "https://api.openai.com/v1/audio/transcriptions";

const PROFILES = {
  // Jev for the technique scores, Gemini Flash-Lite for speech, pictures and fact-checks (with web search).
  openrouter: { origin: "https://openrouter.ai", key: "OPENROUTER_API_KEY", jev: OR_DECISIONS, stt: OR_CHAT, vision: OR_CHAT, factcheck: OR_CHAT },
  // OpenAI's Decisions API for the technique scores (the counterpart of Jev; set JEV_API_URL to the chat URL to use
  // a chat model instead), its transcription endpoint for speech, a multimodal model for pictures and a search
  // model for fact-checks. The models are chosen in ai/provider.ts (OPENAI_MODELS).
  openai: { origin: "https://api.openai.com", key: "OPENAI_API_KEY", jev: OPENAI_DECISIONS, stt: OPENAI_STT, vision: OPENAI_CHAT, factcheck: OPENAI_CHAT },
};

/**
 * ONE key for everything. With only OPENROUTER_API_KEY or only OPENAI_API_KEY set, every cloud feature gets a
 * sensible endpoint. Anything set explicitly in .env wins. Empty values count as "not set".
 *
 * Both keys set: FEDO_CLOUD=openai|openrouter names the profile that fills the gaps (default: openrouter, as before).
 * Mixing is done per service: set e.g. only STT_API_URL to the OpenAI transcription URL and it gets the OpenAI key.
 * A key only ever goes to its own provider's URLs, never to a custom endpoint.
 */
export function withCloudDefaults(env) {
  const has = (name) => Boolean(env[PROFILES[name].key]);
  const wanted = String(env.FEDO_CLOUD || "").toLowerCase();
  if (wanted && !PROFILES[wanted]) throw new Error(`FEDO_CLOUD must be "openai" or "openrouter", got "${env.FEDO_CLOUD}"`);
  if (wanted && !has(wanted)) throw new Error(`FEDO_CLOUD=${wanted} needs ${PROFILES[wanted].key} in .env`);
  const primary = wanted || (has("openrouter") ? "openrouter" : has("openai") ? "openai" : undefined);
  if (!primary) return env;

  const out = { ...env };
  const fill = (name, value) => { if (!out[name]) out[name] = value; };
  const keyFor = (url) => {
    let origin;
    try { origin = new URL(url).origin; } catch { return undefined; }
    const profile = Object.values(PROFILES).find((p) => p.origin === origin);
    return profile && out[profile.key];
  };
  const service = (urlName, keyName, url) => {
    fill(urlName, url);
    const key = keyFor(out[urlName]);
    if (key) fill(keyName, key);
  };
  const profile = PROFILES[primary];
  fill("FEDO_ANALYZER", "jev");
  service("JEV_API_URL", "JEV_API_KEY", profile.jev);
  service("STT_API_URL", "STT_API_KEY", profile.stt);
  service("VISION_API_URL", "VISION_API_KEY", profile.vision);
  service("FACTCHECK_API_URL", "FACTCHECK_API_KEY", profile.factcheck);
  return out;
}

/** Old name, kept for callers outside this file. */
export const withOpenRouterDefaults = withCloudDefaults;

/** The AnalyzerConfig (contracts/modules.ts) that is compiled into a build, from a loaded env. One place for build.mjs and doctor.ts. */
export function analyzerConfigFrom(env, mode = env.FEDO_ANALYZER || "mock") {
  return {
    mode: mode || "mock",
    jevApiUrl: env.JEV_API_URL || undefined,
    jevApiKey: env.JEV_API_KEY || undefined,
    sttApiUrl: env.STT_API_URL || undefined,
    sttApiKey: env.STT_API_KEY || undefined,
    sttModel: env.STT_MODEL || undefined,
    visionApiUrl: env.VISION_API_URL || undefined,
    visionApiKey: env.VISION_API_KEY || undefined,
    visionModel: env.VISION_MODEL || undefined,
    factCheckApiUrl: env.FACTCHECK_API_URL || undefined,
    factCheckApiKey: env.FACTCHECK_API_KEY || undefined,
    factCheckModel: env.FACTCHECK_MODEL || undefined,
    factCheckSearchEngine: env.FACTCHECK_SEARCH_ENGINE || undefined,
    detectorApiUser: env.SIGHTENGINE_API_USER || undefined,
    detectorApiSecret: env.SIGHTENGINE_API_SECRET || undefined,
  };
}
