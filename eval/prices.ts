import type { Mode } from "./config";

// Rounded USD per 1,000 posts, docs/plan/MODELS.md §1. These are workload assumptions, not invoices.
const perThousand: Record<string, number> = {
  "typesafe/jev-1.13": 0.18, "typesafe/jev-1.14": 0.18, "~typesafe/jev-latest": 0.18,
  "perplexity/pplx-decider-flash-v1.2": 0.04, "openai/gpt-6-luna-decisions": 0.42,
  "google/gemini-decision-1": 0.42, "liquid/d1.2": 0.08, "microsoft/microsoft-decision-1.1": 0.18,
  "parallel/decisions-fast": 1, "openai/gpt-5-nano": 0.13, "openai/gpt-5-mini": 0.63,
  "google/gemini-3.1-flash-lite": 0.53, "mistralai/mistral-small-2603": 0.26,
  // OpenAI directly, list prices of 2026-12-06: Decisions 0.10 $ / 1M input, output free (7 requests x 600 tokens);
  // chat gpt-6-luna 0.10 / 0.50 $ per 1M (one request, 900 in + 200 out).
  "jev:openai:gpt-6-luna": 0.42, "llm:openai:gpt-6-luna": 0.19, "llm:openai:gpt-5.6-luna": 0.42,
};
export function costEstimate(mode: Mode, model: string, attempts: number) {
  const key = Object.hasOwn(perThousand, `${mode}:${model}`) ? `${mode}:${model}` : model;
  const usdPer1000 = mode === "local" ? 0 : Object.hasOwn(perThousand, key) ? perThousand[key]! : null;
  return { usdPer1000, attempts, estimatedUsd: attempts === 0 ? 0 : usdPer1000 === null ? null : attempts * usdPer1000 / 1000 };
}
