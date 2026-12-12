/**
 * The fact-check card: pending (with a visible 15 s countdown) → verdict, confidence, summary, up to three sources.
 * Pure string builders + the call wrapper, so the same card renders in every layout and in the floating card
 * for marked text. Wording rule: the card says what the SOURCES FOUND say about a claim, never that someone lies.
 */
import type { FactCheckRequest, FactCheckResult } from "@contracts";
import { CLOSE, esc } from "./html";
import { pctL, t, type Lang } from "./i18n";
import { safeHttpUrl } from "./log";

/** The backend's hard budget (AGENT_PLAN §2). The countdown runs against it. */
export const FC_BUDGET_MS = 15_000;
/** The UI's own guard: if the backend never answers, the card ends in an honest "timeout" state at the same 15 s cap. */
export const FC_GUARD_MS = FC_BUDGET_MS;

export type FcState =
  | { status: "pending"; startedAt: number }
  | { status: "done"; result: FactCheckResult }
  /** local mode: the check is explained, not failed */
  | { status: "needs-cloud" }
  /** feature switched off (only reachable through the context menu) */
  | { status: "off" };

export interface SafeSource { title: string; url: string; host: string }

/** Only http(s) links, at most `max`, each with a readable publisher or host name. */
export function safeSources(sources: FactCheckResult["sources"] | undefined, max = 3): SafeSource[] {
  const out: SafeSource[] = [];
  for (const s of sources ?? []) {
    if (out.length >= max) break;
    const url = safeHttpUrl(s?.url);
    if (!url) continue;
    const host = s.publisher?.trim() || new URL(url).hostname.replace(/^www\./, "");
    // a provider title cut mid-word ("… in View f") would read as a typo: one dangling lowercase letter becomes "…"
    out.push({ title: s.title?.trim().replace(/\s+\p{Ll}$/u, "…") || host, url, host });
  }
  return out;
}

const VERDICTS: ReadonlySet<string> = new Set<FactCheckResult["verdict"]>(["supported", "unsupported", "disputed", "unverifiable"]);
const STATUSES: ReadonlySet<string> = new Set<FactCheckResult["status"]>(["web", "offline", "timeout", "error"]);

/**
 * The answer crosses a message boundary, so its shape is checked before anything renders it:
 * known verdict and status only, a finite confidence (clamped to 0..1), a string summary, an array of sources.
 * Sources without a string url are dropped (the card links only http(s) anyway). Anything else → undefined.
 */
export function validResult(r: unknown): FactCheckResult | undefined {
  if (!r || typeof r !== "object") return undefined;
  const x = r as Partial<FactCheckResult>;
  if (typeof x.verdict !== "string" || !VERDICTS.has(x.verdict) || typeof x.status !== "string" || !STATUSES.has(x.status)) return undefined;
  if (typeof x.confidence !== "number" || !Number.isFinite(x.confidence) || !Array.isArray(x.sources)) return undefined;
  if (x.summary !== undefined && typeof x.summary !== "string") return undefined;
  const sources = x.sources
    .filter((s): s is FactCheckResult["sources"][number] => !!s && typeof s === "object" && typeof s.url === "string")
    .map((s) => ({ url: s.url, title: typeof s.title === "string" ? s.title : "", ...(typeof s.publisher === "string" ? { publisher: s.publisher } : {}) }));
  return { ...(x as FactCheckResult), confidence: Math.min(1, Math.max(0, x.confidence)), summary: x.summary ?? "", sources };
}

/** Unknown values (never reach here after validResult) fall back to "Not checkable" instead of throwing. */
export const verdictLabel = (v: FactCheckResult["verdict"], lang: Lang) => t(lang, `fc.${VERDICTS.has(v) ? v : "unverifiable"}` as `fc.${FactCheckResult["verdict"]}`);

/** "Confidence 82% (not calibrated yet)": only for a real web check, the other states have no meaningful number. */
export function confidenceLine(r: FactCheckResult, lang: Lang): string | undefined {
  if (r.status !== "web") return undefined;
  return `${t(lang, "fc.confidence", { pct: pctL(r.confidence, lang) })}${r.calibrated === true ? "" : ` ${t(lang, "fc.uncalibrated")}`}`;
}

export function statusLine(r: FactCheckResult, lang: Lang): string | undefined {
  return r.status === "offline" ? t(lang, "fc.offline") : r.status === "timeout" ? t(lang, "fc.timeout") : r.status === "error" ? t(lang, "fc.error") : undefined;
}

export const secondsLeft = (startedAt: number, now: number) => Math.max(0, Math.ceil((startedAt + FC_BUDGET_MS - now) / 1000));

export function fallbackResult(claim: string, status: "timeout" | "error", startedAt: number, now: number): FactCheckResult {
  return { claim, verdict: "unverifiable", confidence: 0, summary: "", sources: [], checkedAt: now, latencyMs: now - startedAt, status };
}

/** Calls the extension's fact-check action. Never rejects: a thrown error or a missing answer becomes an honest state. */
export async function runCheck(fn: ((req: FactCheckRequest) => Promise<FactCheckResult>) | undefined, req: FactCheckRequest, guardMs = FC_GUARD_MS): Promise<FactCheckResult> {
  const startedAt = Date.now();
  if (!fn) return fallbackResult(req.claim, "error", startedAt, startedAt);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const guard = new Promise<FactCheckResult>((res) => { timer = setTimeout(() => res(fallbackResult(req.claim, "timeout", startedAt, Date.now())), guardMs); });
  try {
    const r = await Promise.race([fn(req), guard]);
    return validResult(r) ?? fallbackResult(req.claim, "error", startedAt, Date.now());
  } catch {
    return fallbackResult(req.claim, "error", startedAt, Date.now());
  } finally {
    clearTimeout(timer);
  }
}

const MARK: Record<FactCheckResult["verdict"], string> = { supported: "✓", unsupported: "✕", disputed: "≈", unverifiable: "?" };

/** The text a screen reader hears when a check finishes. */
export function announceText(r: FactCheckResult, lang: Lang): string {
  return [verdictLabel(r.verdict, lang), confidenceLine(r, lang), statusLine(r, lang)].filter(Boolean).join(". ");
}

/**
 * The "Check" button next to a claim ("Fact-check" in a post's tab). In local mode it still shows; clicking explains why Cloud mode is needed.
 * `keep`: in the one-line tab this button never shrinks and is never cut (class "keep").
 */
export const checkButtonHtml = (key: string, lang: Lang, label: "fc.check" | "buddy.checkClaim" | "fc.checkPost" = "fc.check", keep = false) =>
  `<button class="btn small fcbtn${keep ? " keep" : ""}" data-fc-check="${esc(key)}">${esc(t(lang, label))}</button>`;

export function factCheckCardHtml(key: string, claim: string, state: FcState, lang: Lang, o: { showClaim: boolean; now?: number }): string {
  const now = o.now ?? Date.now();
  const head = `<div class="fc-hd"><span class="fc-title">${esc(t(lang, "fc.title"))}</span><button class="fc-x" data-fc-close="${esc(key)}" aria-label="${esc(t(lang, "fc.close"))}">${CLOSE}</button></div>`;
  const quote = o.showClaim ? `<q class="fc-claim">${esc(claim)}</q>` : "";
  let body = "";
  if (state.status === "pending") {
    const elapsed = Math.max(0, now - state.startedAt);
    body = `<div class="fc-pending"><span class="fc-spin" aria-hidden="true"></span><span>${esc(t(lang, "fc.pending"))}</span><span class="t" data-fc-deadline="${state.startedAt + FC_BUDGET_MS}">${esc(t(lang, "fc.left", { s: secondsLeft(state.startedAt, now) }))}</span></div>
      <div class="fc-bar" aria-hidden="true"><i style="animation-delay:-${elapsed}ms"></i></div>`;
  } else if (state.status === "needs-cloud") {
    body = `<p class="fc-status">${esc(t(lang, "fc.needsCloud"))}</p>`;
  } else if (state.status === "off") {
    body = `<p class="fc-status">${esc(t(lang, "fc.off"))}</p>`;
  } else {
    const r = state.result;
    const conf = confidenceLine(r, lang);
    const status = statusLine(r, lang);
    const src = safeSources(r.sources);
    const sources = src.length
      ? `<div class="fc-sec">${esc(t(lang, "fc.sources"))}</div><ul class="fc-src">${src.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a><span class="host">${esc(s.host)}</span></li>`).join("")}</ul>`
      : r.status === "web" ? `<p class="fc-status">${esc(t(lang, "fc.noSources"))}</p>` : "";
    const retry = r.status === "timeout" || r.status === "error" ? `<button class="btn small fcbtn" data-fc-retry="${esc(key)}">${esc(t(lang, "fc.retry"))}</button>` : "";
    body = `<div class="fc-verdict"><span class="fc-mark" aria-hidden="true">${MARK[r.verdict] ?? "?"}</span><b>${esc(verdictLabel(r.verdict, lang))}</b></div>
      ${conf ? `<p class="fc-conf">${esc(conf)}</p>` : ""}${status ? `<p class="fc-status">${esc(status)}</p>` : ""}
      ${r.summary ? `<p class="fc-sum">${esc(r.summary)}</p>` : ""}${sources}${retry}
      <p class="fc-note">${esc(t(lang, "fc.note"))}</p>`;
  }
  const verdict = state.status === "done" ? state.result.verdict : state.status;
  return `<div class="fc" role="group" aria-label="${esc(t(lang, "fc.title"))}" data-verdict="${verdict}">${head}${quote}${body}</div>`;
}
