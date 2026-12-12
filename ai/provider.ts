/**
 * One place that knows how each chat-completions provider wants its request.
 *
 * The callers (llm.ts, vision.ts, factcheck.ts) say WHAT they need: messages, an answer budget, "JSON please".
 * This file turns that into the body the provider accepts:
 *
 *   OpenRouter / any other OpenAI-compatible URL   temperature 0, `max_tokens`, plus the OpenRouter extras the
 *                                                  caller passes (`reasoning`, `plugins`) — exactly as before.
 *   OpenAI itself (api.openai.com)                 `max_completion_tokens`, `response_format: json_object`, no
 *                                                  OpenRouter extras (OpenAI answers unknown fields with a 400).
 *                                                  Reasoning models additionally: no `temperature`, the lowest
 *                                                  `reasoning_effort` the model takes (or the caller's `effort`),
 *                                                  and a larger token budget (thinking tokens count against it).
 *
 * Model families change faster than this file. So the shape is not only guessed from the model name: when OpenAI
 * rejects a parameter (HTTP 400 naming it), the request is repaired and sent again, and the working shape is
 * remembered for that model. A new model therefore costs one or two extra round trips ONCE, not a broken feature.
 * Rule of this folder: no `chrome.*`, no `document` → runs in Node too.
 */

export type Provider = "openrouter" | "openai" | "other";

export function providerOf(url: string): Provider {
  try {
    const host = new URL(url).hostname;
    if (host === "openrouter.ai") return "openrouter";
    if (host === "api.openai.com") return "openai";
  } catch {
    // not a URL → treated like any custom endpoint
  }
  return "other";
}

/**
 * What each job runs on when the endpoint is OpenAI itself and .env names no model (state of the OpenAI docs on
 * 2026-12-06; `npm run doctor` checks every one of them against the live API with your key).
 *   decisions  technique scores through OpenAI's Decisions API (`/v1/decisions`): one yes/no question per signal →
 *              a probability each. The direct counterpart of Jev.
 *   text       technique scores through a chat model instead (one JSON answer), when JEV_API_URL is a chat URL
 *   vision     text in pictures + visible signs of AI generation
 *   stt        speech-to-text for 4–8 s pieces of video audio
 *   search     fact-checks: a model that always searches the web and cites its sources
 * Older names stop working soon (gpt-4o-mini / gpt-4.1-mini on 2027-01-14, whisper-1 and gpt-4o-*-transcribe on
 * 2027-02-26), so they are not defaults.
 */
export const OPENAI_MODELS = {
  decisions: "gpt-6-luna",
  text: "gpt-6-luna",
  vision: "gpt-6-luna",
  stt: "gpt-transcribe",
  search: "gpt-5-search-api",
} as const;

/**
 * v0.5: the model of the live transcription socket (stt-live.ts). Deliberately NOT a member of OPENAI_MODELS:
 * `npm run doctor` treats every value in there as required, and a key without access to this model must still pass
 * (the upload path with OPENAI_MODELS.stt keeps working without it).
 */
export const OPENAI_LIVE_STT_MODEL = "gpt-live-transcribe";

/**
 * The model of the confirm look on a picture that the feed look already flagged (vision.ts `lookPicture`, `confirm`): a
 * stronger model of the same provider than OPENAI_MODELS.vision. The name comes from OpenAI's model pages (read
 * 2026-12-09); no request was sent to it from this repository. NOT a member of OPENAI_MODELS for the same reason as
 * the live model: a key without access to it must still pass `npm run doctor` (the confirm look then gives no answer).
 */
export const OPENAI_CONFIRM_MODEL = "gpt-6.1-terra";

/** The model for a job: what .env says, else OpenAI's default on an OpenAI URL, else the caller's usual default. */
export function modelFor(url: string, job: keyof typeof OPENAI_MODELS, configured: string | undefined, otherwise: string): string {
  return configured || (providerOf(url) === "openai" ? OPENAI_MODELS[job] : otherwise);
}

export interface ChatRequest {
  url: string;
  key: string;
  model: string;
  messages: unknown[];
  /** tokens the visible answer may use */
  maxTokens: number;
  /** the answer is one JSON object → switch on the provider's JSON mode where it has one */
  json?: boolean;
  /** body fields only OpenRouter (and OpenRouter-compatible endpoints) understand, e.g. `reasoning`, `plugins` */
  openRouter?: Record<string, unknown>;
  /** body fields only OpenAI understands, e.g. `web_search_options` */
  openAi?: Record<string, unknown>;
  /** deadline for the whole call, repairs included */
  timeoutMs?: number;
  signal?: AbortSignal;
  /** prefix for error messages: "LLM", "vision", "fact-check" */
  label: string;
  /** Contra round 2: the `fetch` to use instead of the global one (the picture measurement runner hands its own in; tests hand in a fake). */
  fetch?: typeof fetch;
  /**
   * OpenAI reasoning models only: ask with this `reasoning_effort` instead of the lowest one the model takes. A model that
   * refuses it is asked with its learned effort. A model without a reasoning shape never gets the field.
   */
  effort?: string;
}

/** Tokens the provider counted for one request, as far as it reported them. For the measurement runner; nothing in the product reads it. */
export interface TokenUsage {
  prompt?: number;
  /** the part of `prompt` that was the picture(s) */
  image?: number;
  completion?: number;
  /** the part of `completion` that was thinking */
  reasoning?: number;
}

export interface ChatAnswer {
  content: string;
  annotations: unknown[];
  /** only when the response carried a `usage` block with at least one count */
  usage?: TokenUsage;
}

/**
 * The provider answered with an HTTP error. The message is exactly the one every caller got before (`label status: text`);
 * the status and the provider's own wait headers travel along for a caller that retries a 429 (factcheck.ts). Nothing
 * else reads the extra fields, so for llm.ts and vision.ts this is the same Error as before.
 */
export class ProviderError extends Error {
  readonly status: number;
  /** the raw `Retry-After` header (seconds), when the provider sent one */
  readonly retryAfter?: string;
  /** the raw `retry-after-ms` header, when the provider sent one */
  readonly retryAfterMs?: string;
  constructor(message: string, status: number, headers?: Headers) {
    super(message);
    this.status = status;
    const get = (name: string) => (typeof headers?.get === "function" ? headers.get(name) ?? undefined : undefined);
    this.retryAfter = get("retry-after");
    this.retryAfterMs = get("retry-after-ms");
  }
}

/** How one OpenAI model wants to be asked. Learned per model, see `repair`. */
interface Shape {
  temperature: boolean;
  tokenParam?: "max_tokens" | "max_completion_tokens";
  tokensTried: string[];
  /** undefined = do not send the field */
  effort?: string;
  /** efforts not tried yet, lowest first */
  effortsLeft: string[];
  json: boolean;
  /** thinking tokens count against the budget → reasoning models get more room */
  budgetFactor: number;
  dropped: string[];
}

/**
 * Reasoning families as far as the name tells: o1/o3/o4…, gpt-5…, gpt-6…. Everything else (gpt-4o, gpt-4.1, …)
 * starts as a classic model. A wrong guess is repaired by the first 400.
 */
const REASONING_MODEL = /^(o\d|gpt-[5-9]|gpt-\d\d)/i;
/** Search models answer from the web; they take neither `temperature` nor JSON mode. */
const SEARCH_MODEL = /search/i;
/** Lowest first. GPT-6 and GPT-5.4+ take "none" (no thinking phase at all), GPT-5 took "minimal", every reasoning model takes "low". */
const EFFORTS = ["none", "minimal", "low"];
const MAX_REPAIRS = 5;
const shapes = new Map<string, Shape>();

function firstShape(model: string, wantsJson: boolean): Shape {
  const search = SEARCH_MODEL.test(model);
  const reasoning = !search && REASONING_MODEL.test(model);
  const [effort, ...effortsLeft] = EFFORTS;
  return {
    temperature: !reasoning && !search,
    tokenParam: "max_completion_tokens",
    tokensTried: [],
    effort: reasoning ? effort : undefined,
    effortsLeft: reasoning ? effortsLeft : [...EFFORTS],
    json: wantsJson && !search,
    budgetFactor: reasoning ? 3 : 1,
    dropped: [],
  };
}

function openAiBody(req: ChatRequest, shape: Shape, effort?: string): Record<string, unknown> {
  const body: Record<string, unknown> = { model: req.model, messages: req.messages, ...req.openAi };
  if (shape.tokenParam) body[shape.tokenParam] = Math.round(req.maxTokens * shape.budgetFactor);
  if (shape.temperature) body.temperature = 0;
  // A model without a reasoning shape never gets the field, whatever effort the caller asks for.
  if (shape.effort) body.reasoning_effort = effort ?? shape.effort;
  if (shape.json) body.response_format = { type: "json_object" };
  for (const field of shape.dropped) delete body[field];
  return body;
}

function compatibleBody(req: ChatRequest): Record<string, unknown> {
  return { model: req.model, temperature: 0, max_tokens: req.maxTokens, ...req.openRouter, messages: req.messages };
}

interface ApiError {
  message?: string;
  param?: string | null;
  code?: string | null;
}

/**
 * Adjusts the shape after a 400 that names a parameter. Returns false when the error is about something else
 * (bad key, bad image, unknown model) → the caller gives up instead of looping.
 */
function repair(shape: Shape, error: ApiError): boolean {
  const message = error.message ?? "";
  const names = (field: string) => error.param === field || new RegExp(`['"\`]?${field}['"\`]?`).test(message);

  if (names("temperature") && shape.temperature) {
    // only reasoning models refuse a temperature → treat it as one from here on
    shape.temperature = false;
    if (!shape.effort && shape.effortsLeft.length) shape.effort = shape.effortsLeft.shift();
    shape.budgetFactor = Math.max(shape.budgetFactor, 3);
    return true;
  }
  if (names("reasoning_effort") && shape.effort) {
    shape.effort = shape.effortsLeft.shift(); // undefined once every level was refused → field is left out
    return true;
  }
  if (shape.tokenParam && names(shape.tokenParam)) {
    // try the other spelling once; a model that takes neither gets no limit at all
    shape.tokensTried.push(shape.tokenParam);
    const other = shape.tokenParam === "max_tokens" ? "max_completion_tokens" : "max_tokens";
    shape.tokenParam = shape.tokensTried.includes(other) ? undefined : other;
    return true;
  }
  if (names("response_format") && shape.json) {
    shape.json = false;
    return true;
  }
  // "Unrecognized request argument supplied: xyz" and friends → leave that field out
  const unknown = message.match(/(?:Unrecognized request arguments? supplied|Unknown parameter|Unsupported parameter):?\s*['"`]?([a-z_]+)/i)?.[1] ?? (typeof error.param === "string" ? error.param.split(".")[0] : undefined);
  if (unknown && !["model", "messages"].includes(unknown) && !shape.dropped.includes(unknown) && unknown !== shape.tokenParam) {
    shape.dropped.push(unknown);
    return true;
  }
  return false;
}

interface RawResponse {
  choices?: { message?: { content?: string | null; refusal?: string | null; annotations?: unknown[] }; finish_reason?: string }[];
  error?: ApiError;
  usage?: {
    prompt_tokens?: unknown;
    completion_tokens?: unknown;
    prompt_tokens_details?: { image_tokens?: unknown } | null;
    completion_tokens_details?: { reasoning_tokens?: unknown } | null;
  } | null;
}

export async function chatCompletion(req: ChatRequest): Promise<ChatAnswer> {
  const provider = providerOf(req.url);
  const signals = [req.signal, req.timeoutMs ? AbortSignal.timeout(req.timeoutMs) : undefined].filter((s): s is AbortSignal => !!s);
  const signal = signals.length > 1 ? AbortSignal.any(signals) : signals[0];
  const headers: Record<string, string> = { "content-type": "application/json", authorization: `Bearer ${req.key}` };
  if (provider !== "openai") headers["X-Title"] = "Contra";

  const send = async (body: Record<string, unknown>) => {
    const res = await (req.fetch ?? fetch)(req.url, { method: "POST", headers, body: JSON.stringify(body), signal });
    const text = await res.text();
    let json: RawResponse | undefined;
    try {
      json = JSON.parse(text) as RawResponse;
    } catch {
      // not JSON (gateway error page) → reported below with the raw text
    }
    return { res, text, json };
  };

  if (provider !== "openai") {
    const { res, text, json } = await send(compatibleBody(req));
    if (!res.ok) throw new ProviderError(`${req.label} ${res.status}: ${text.slice(0, 300)}`, res.status, res.headers);
    return answerOf(req, json);
  }

  // A request with its own effort learns apart: a larger budget learned with thinking must not change the ordinary requests.
  const shapeKey = `${req.model} ${req.json ? "json" : "text"}${req.effort ? ` effort:${req.effort}` : ""}`;
  // work on a copy: a shape only becomes "known" once a request with it succeeded
  const shape: Shape = structuredClone(shapes.get(shapeKey) ?? firstShape(req.model, !!req.json));
  let effort = req.effort;
  for (let attempt = 0; ; attempt++) {
    const { res, text, json } = await send(openAiBody(req, shape, effort));
    if (res.ok) {
      // The provider took this request shape, so it is remembered whatever the answer holds: `answerOf` throws on an
      // empty answer, and the larger budget it sets after a "length" stop must reach the next call.
      try {
        return answerOf(req, json, shape);
      } finally {
        shapes.set(shapeKey, shape);
      }
    }
    // The model refuses the caller's effort: ask once more with its own learned effort. Not a repair of the shape.
    if (res.status === 400 && effort && json?.error && (json.error.param === "reasoning_effort" || /reasoning_effort/.test(json.error.message ?? ""))) {
      effort = undefined;
      continue;
    }
    const repairable =res.status === 400 && attempt < MAX_REPAIRS && json?.error && repair(shape, json.error);
    if (!repairable) throw new ProviderError(`${req.label} ${res.status}: ${(json?.error?.message ?? text).slice(0, 300)}`, res.status, res.headers);
  }
}

function answerOf(req: ChatRequest, json: RawResponse | undefined, shape?: Shape): ChatAnswer {
  const choice = json?.choices?.[0];
  const content = choice?.message?.content;
  if (!content) {
    // A reasoning model that spent the whole budget on thinking answers with an empty text and finish_reason
    // "length" → more room next time instead of the same failure again.
    if (shape && choice?.finish_reason === "length") shape.budgetFactor = Math.min(shape.budgetFactor * 2, 12);
    const why = choice?.message?.refusal ?? json?.error?.message ?? (choice?.finish_reason === "length" ? "answer budget used up before any text" : "unknown");
    throw new Error(`${req.label} returned no content: ${String(why).slice(0, 200)}`);
  }
  const usage = usageOf(json);
  return { content, annotations: Array.isArray(choice?.message?.annotations) ? choice.message.annotations : [], ...(usage ? { usage } : {}) };
}

/** The counts of a response's `usage` block. Unchecked provider output: only whole numbers from zero up are taken. */
function usageOf(json: RawResponse | undefined): TokenUsage | undefined {
  const raw = json?.usage;
  if (!raw || typeof raw !== "object") return undefined;
  const usage: TokenUsage = {};
  const take = (name: keyof TokenUsage, n: unknown) => {
    if (typeof n === "number" && Number.isInteger(n) && n >= 0) usage[name] = n;
  };
  take("prompt", raw.prompt_tokens);
  take("image", raw.prompt_tokens_details?.image_tokens);
  take("completion", raw.completion_tokens);
  take("reasoning", raw.completion_tokens_details?.reasoning_tokens);
  return Object.keys(usage).length ? usage : undefined;
}

/** The outermost JSON object in a model answer (models add ``` fences or a sentence now and then). */
export function jsonObjectIn<T>(content: string, label: string): T {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error(`${label} answer contains no JSON object`);
  return JSON.parse(content.slice(start, end + 1)) as T;
}

/** Tests only: forget what was learned about models. */
export function resetProviderMemory(): void {
  shapes.clear();
}
