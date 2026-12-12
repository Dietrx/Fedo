/**
 * The fact check's second way to the web on OpenAI: ONE request to the Responses API with the `web_search` tool.
 *
 * Measured 2026-12-10 with one request on one account (the orchestrator, real provider):
 *   POST https://api.openai.com/v1/responses
 *   { model, tools: [{ type: "web_search" }], tool_choice: "required", max_output_tokens: 1200, instructions, input }
 *   → 200 after 4.7 s, about 8,700 input tokens, on a budget of 2,000,000 tokens per minute (the chat way with the search
 *     model: about 16,500 tokens per check on 45,000 per minute, so only about three checks a minute).
 *   Answer: `output[]` holds a `web_search_call` and a `message` whose `output_text` parts carry the text and
 *   `url_citation` annotations ({ type, url, title, start_index, end_index }); `usage` counts input_tokens / output_tokens.
 *   An error: the usual { error: { message } } body with its HTTP status.
 * NOT verified, so NOT sent: a JSON output format together with the tool, a reasoning effort field.
 *
 * Returns what `chatCompletion` returns to the fact checker: the text, the citations in the chat shape
 * ({ type: "url_citation", url_citation: { url, title } }, the shape `citations()` in factcheck.ts reads) and the token
 * usage. An HTTP error throws a ProviderError with the status and the wait headers, exactly like `chatCompletion`, so the
 * fact check's retry rule works unchanged. Unlike `chatCompletion`, an answer without text is NOT an error here: it comes
 * back as content "" and the fact checker decides (it lets the chat way answer instead).
 * Rule of this folder: no `chrome.*`, no `document` → runs in Node too. Nothing here logs.
 */
import { ProviderError, type ChatAnswer, type TokenUsage } from "./provider";

/** The measured answer budget. The model's thinking counts against it (34 of the 91 output tokens in the measured answer). */
/**
 * 1,200 since 2026-12-10 (was 600). The verdict now stands on the LAST line (factcheck.ts SYSTEM_CITED), so an answer cut
 * off by this limit has no verdict at all. Measured on a claim with mixed sources (honey in Egyptian tombs): 5 answers
 * used 377, 508, 533, 547 and 600 output tokens (the count includes the model's own reasoning); the one that hit 600 was
 * cut before its verdict and the check fell to the search model, which timed out.
 */
export const RESPONSES_MAX_OUTPUT_TOKENS = 1200;

const OPENAI_ORIGIN = "https://api.openai.com";

/**
 * `https://api.openai.com/v1/responses` when the configured endpoint's origin is exactly https://api.openai.com (its path
 * replaced); undefined for every other host, a look-alike, plain http or another port.
 */
export function responsesUrlFor(endpoint: string): string | undefined {
  try {
    return new URL(endpoint).origin === OPENAI_ORIGIN ? `${OPENAI_ORIGIN}/v1/responses` : undefined;
  } catch {
    return undefined;
  }
}

export interface SearchRequest {
  /** from `responsesUrlFor` */
  url: string;
  key: string;
  model: string;
  /** the system text */
  instructions: string;
  /** the user text */
  input: string;
  signal?: AbortSignal;
  /** prefix for error messages, as in chatCompletion: "fact-check" */
  label: string;
}

interface RawResponse {
  output?: unknown;
  error?: { message?: string } | null;
  usage?: { input_tokens?: unknown; output_tokens?: unknown; output_tokens_details?: { reasoning_tokens?: unknown } | null } | null;
}

/** The parts of the provider's answer that are read; everything is unchecked provider output. */
interface OutputItem {
  type?: unknown;
  content?: unknown;
}
interface OutputPart {
  type?: unknown;
  text?: unknown;
  annotations?: unknown;
}
interface Citation {
  type?: unknown;
  url?: unknown;
  title?: unknown;
}

export async function responsesSearch(req: SearchRequest): Promise<ChatAnswer> {
  // tool_choice "required": the model must search before it answers (measured 2026-12-10: 6 of 6 answers cited a source)
  const body = { model: req.model, tools: [{ type: "web_search" }], tool_choice: "required", max_output_tokens: RESPONSES_MAX_OUTPUT_TOKENS, instructions: req.instructions, input: req.input };
  const res = await fetch(req.url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${req.key}` },
    body: JSON.stringify(body),
    signal: req.signal,
  });
  const text = await res.text();
  let json: RawResponse | undefined;
  try {
    json = JSON.parse(text) as RawResponse;
  } catch {
    // not JSON (gateway error page) → reported below with the raw text, or an answer without text
  }
  if (!res.ok) throw new ProviderError(`${req.label} ${res.status}: ${(json?.error?.message ?? text).slice(0, 300)}`, res.status, res.headers);

  const parts: string[] = [];
  const annotations: unknown[] = [];
  for (const item of list<OutputItem>(json?.output)) {
    if (item?.type !== "message") continue;
    for (const part of list<OutputPart>(item.content)) {
      if (part?.type !== "output_text" || typeof part.text !== "string") continue;
      parts.push(part.text);
      for (const a of list<Citation>(part.annotations)) {
        if (a?.type !== "url_citation" || typeof a.url !== "string") continue;
        annotations.push({ type: "url_citation", url_citation: { url: a.url, ...(typeof a.title === "string" ? { title: a.title } : {}) } });
      }
    }
  }
  const usage = usageOf(json);
  return { content: parts.join("\n"), annotations, ...(usage ? { usage } : {}) };
}

const list = <T>(v: unknown): (T | null | undefined)[] => (Array.isArray(v) ? (v as (T | null | undefined)[]) : []);

/** input_tokens → prompt, output_tokens → completion, output_tokens_details.reasoning_tokens → reasoning. Whole numbers from zero up only. */
function usageOf(json: RawResponse | undefined): TokenUsage | undefined {
  const raw = json?.usage;
  if (!raw || typeof raw !== "object") return undefined;
  const usage: TokenUsage = {};
  const take = (name: keyof TokenUsage, n: unknown) => {
    if (typeof n === "number" && Number.isInteger(n) && n >= 0) usage[name] = n;
  };
  take("prompt", raw.input_tokens);
  take("completion", raw.output_tokens);
  take("reasoning", raw.output_tokens_details?.reasoning_tokens);
  return Object.keys(usage).length ? usage : undefined;
}
