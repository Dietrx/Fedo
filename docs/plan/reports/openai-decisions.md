# OpenAI Decisions API as the technique model (measured 2026-12-06)

Fedo can now run on an OpenAI key alone. Technique scores come from OpenAI's Decisions API
(`POST /v1/decisions`, model `gpt-6-luna`), through the same pipeline as Jev (`ai/jev.ts`).
Jev itself was **not** measured: it needs an OpenRouter key, which was not available.

## Numbers on `eval/gold/core.jsonl` (128 synthetic posts, threshold 0.50)

| Analyzer | Macro F1 | Macro Brier | Macro ECE | Overall level | p50 latency | Est. $ / 1,000 posts |
|---|---:|---:|---:|---:|---:|---:|
| OpenAI Decisions, raw probabilities | 0.694 | 0.051 | 0.091 | 70/72 | 0.40 s | 0.42 |
| OpenAI chat (`gpt-6-luna`, one JSON answer) | 0.812 | 0.018 | 0.034 | 65/72 | 1.98 s | 0.19 |
| Local engine | 0.706 | 0.020 | 0.021 | 64/72 | instant | 0 |

Reports: `eval/reports/openai-decisions.json`, `openai-chat.json`, `local-compare.json`.

## The correction (`OPENAI_SHARPEN` in `ai/jev.ts`)

Raw decision probabilities run high: true cases score ≥ 0.92, but so do many posts without the technique
(`anger_framing`: 25 false alarms ≥ 0.5, `sensationalism`: 38). AUC is ≥ 0.99 for 12 of 15 signals, so the order
is right and only the scale is off. Each technique probability is therefore raised to the power k (monotone,
0 and 1 fixed). k was picked on the odd-numbered posts and checked on the even-numbered ones:

| Split | k = 1 (raw) | k = 4 (chosen) | k = 6 |
|---|---:|---:|---:|
| dev (odd ids), macro F1 | 0.752 | **0.831** | 0.803 |
| dev, overall level | 35/36 | 36/36 | 36/36 |
| holdout (even ids), macro F1 | 0.649 | **0.717** | not run |
| holdout, macro Brier | — | 0.026 | — |
| holdout, overall level | — | 36/36 | — |

## Limits

- The gold set is synthetic and small (4–7 positives per signal). The numbers say "better than raw", not "good on
  real feeds".
- `sensationalism` stays the weak signal (many confident false alarms); its question wording needs work.
- One run at concurrency 6 hit rate limits (14 of 64 posts fell back to the local engine). The extension handles
  that silently by design; evals should stay at concurrency 3–4.
- Tone and topic questions are not corrected and not measured on OpenAI.
- Reproduce: `npx tsx eval/run.ts --analyzer=jev --provider=openai [--split=dev|holdout]`.
