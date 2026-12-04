/**
 * Offline stand-in for `fetch` in ai/ tests. Every test installs its own handler and restores the real fetch
 * afterwards, so no test can ever reach the network (a call without a handler fails loudly).
 */
export interface Call {
  url: string;
  init: RequestInit;
}

export type Handler = (url: string, init: RequestInit) => Promise<Response> | Response;

export function installFetch(handler: Handler): { calls: Call[]; restore: () => void } {
  const original = globalThis.fetch;
  const calls: Call[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  return { calls, restore: () => void (globalThis.fetch = original) };
}

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A chat completion as OpenRouter returns it (content + optional url_citation annotations). */
export function chat(content: string, annotations: unknown[] = []) {
  return json({ choices: [{ message: { role: "assistant", content, annotations } }] });
}

export const cite = (url: string, title = "Source") => ({ type: "url_citation", url_citation: { url, title, content: "…", start_index: 0, end_index: 1 } });

/** Never answers; settles only when the request's signal aborts (like a real fetch on a hung connection). */
export function hang(init: RequestInit): Promise<Response> {
  return new Promise((_, reject) => {
    const signal = init.signal;
    signal?.addEventListener("abort", () => reject(signal.reason ?? new DOMException("aborted", "AbortError")), { once: true });
  });
}

/** Never answers and ignores the abort signal (a misbehaving fetch) → only our own deadline race can end it. */
export const blackHole = (): Promise<Response> => new Promise(() => {});
