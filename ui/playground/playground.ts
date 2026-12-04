/**
 * UI dev playground — fake X feed + fixture results. No extension, no x.com, no AI needed.
 *   npm run dev:ui  → http://localhost:8000  (rebuilds on save, just reload)
 * Theme dropdown = the four design-system themes; the host background flips with it like x.com's light/dark mode.
 */
import { DEFAULT_FEATURES, FIXTURE_ITEMS, FIXTURE_RESULTS, SIGNAL_KEYS, type AnalysisResult, type FactCheckRequest, type FactCheckResult, type FeedItem, type OverlayRenderer, type SignalKey } from "@contracts";
import { createOverlay } from "../index";
import type { ThemeId } from "../theme";
import type { Layout } from "../prefs";
import type { Lang } from "../i18n";

const feed = document.getElementById("feed")!;
// extra playground-only case: a paid AI-slop ad (not in contracts/fixtures.ts, so nothing outside ui/ changes)
const SLOP_ITEM = { id: "x:9001", platform: "x" as const, author: { handle: "promo_bot_9000", displayName: "Promo", verified: true }, text: "🚀 Unlock 10x productivity with our revolutionary AI-powered solution! Limited time offer — transform your workflow today! #ad", hashtags: ["ad"], media: [], scrapedAt: 0 };
const SLOP_RESULT: AnalysisResult = { itemId: "x:9001", source: "mock", latencyMs: 90, overall: { level: "medium", score: 0.6 }, explanation: "Generic promotional text with typical patterns of generated content.",
  signals: [{ key: "possible_ai_slop", score: 0.94, evidence: "Unlock 10x productivity" }, { key: "commercial_persuasion", score: 0.9 }, { key: "urgency_language", score: 0.7, evidence: "Limited time offer" }] };
// The analyzers score EVERY technique (the local engine's floor is 2%); the contract fixtures only list the loud ones.
// Fill the quiet ones in, so the panel's ranking looks like it does on a real feed. Playground-only.
const QUIET: Record<string, Partial<Record<SignalKey, [score: number, evidence?: string]>>> = {
  "x:1003": { sensationalism: [0.35, "game-changing tips"], urgency_language: [0.2], commercial_persuasion: [0.12] },
};
const full = (r: AnalysisResult): AnalysisResult => ({
  ...r,
  signals: [...r.signals, ...SIGNAL_KEYS.filter((k) => k !== "synthetic_media" && !r.signals.some((s) => s.key === k)).map((key) => ({ key, score: QUIET[r.itemId]?.[key]?.[0] ?? 0.02, evidence: QUIET[r.itemId]?.[key]?.[1] }))],
});

// ── v0.3 synthetic posts (playground-only): AI-media verdicts on pictures, topics, checkable claims, a quiet post ──
/** A generated picture as an inline SVG, so the playground needs no network. */
const pic = (a: string, b: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="340"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="600" height="340" fill="url(#g)"/><circle cx="430" cy="120" r="60" fill="#fff8"/><path d="M0 260 Q150 200 300 250 T600 240 V340 H0z" fill="#0004"/></svg>`)}`;
const V03_ITEMS: FeedItem[] = [
  { id: "x:3001", platform: "x", author: { handle: "river_watch", displayName: "River Watch" }, text: "The river turned bright orange overnight, right next to the plant. Officials say the water is safe.", hashtags: [], media: [{ type: "image", url: pic("#ff7a18", "#af002d") }, { type: "image", url: pic("#2fd3cc", "#0d4f8c") }], scrapedAt: 0 },
  { id: "x:3002", platform: "x", author: { handle: "city_desk", displayName: "City Desk" }, text: "The city council voted 31 to 12 to lower the speed limit to 30 km/h on all residential streets from March.", hashtags: [], media: [], scrapedAt: 0 },
  { id: "x:3003", platform: "x", author: { handle: "morning_miles", displayName: "Mia" }, text: "Morning run done. 8 km along the canal, legs feel great.", hashtags: [], media: [], scrapedAt: 0 },
];
const V03_RESULTS: AnalysisResult[] = [
  { itemId: "x:3001", source: "local", latencyMs: 140, overall: { level: "low", score: 0.3 }, signals: [{ key: "sensationalism", score: 0.42, evidence: "bright orange overnight" }],
    topics: [{ key: "climate", score: 0.81 }, { key: "health", score: 0.44 }, { key: "politics", score: 0.2 }],
    claims: [{ id: "x:3001#0", text: "Officials say the water is safe.", score: 0.7 }],
    media: [
      { mediaIndex: 0, type: "image", aiScore: 0.91, label: "likely_ai", reason: "smooth, repeating textures", provider: "detector" },
      { mediaIndex: 1, type: "image", aiScore: 0.62, label: "possible_ai", reason: "lighting does not match the shadows", provider: "vision" },
    ] },
  { itemId: "x:3002", source: "local", latencyMs: 110, overall: { level: "none", score: 0.05 }, signals: [],
    topics: [{ key: "politics", score: 0.72 }], claims: [{ id: "x:3002#0", text: "The city council voted 31 to 12 to lower the speed limit to 30 km/h on all residential streets.", score: 0.83 }] },
  { itemId: "x:3003", source: "local", latencyMs: 90, overall: { level: "none", score: 0 }, signals: [], topics: [{ key: "sports", score: 0.7 }, { key: "lifestyle", score: 0.6 }] },
];
// the loud fixture post also gets topics and a claim, so the fact-check button shows up in every layout
const withV03 = (r: AnalysisResult): AnalysisResult => r.itemId === "x:1001"
  ? { ...r, topics: [{ key: "migration", score: 0.74 }, { key: "politics", score: 0.66 }], claims: [{ id: "x:1001#0", text: "Crime is up 300% since they arrived.", score: 0.88 }] }
  : r;
const RESULTS = [...FIXTURE_RESULTS.map(withV03), SLOP_RESULT, ...V03_RESULTS].map(full);
const themeSel = document.getElementById("theme") as HTMLSelectElement;
const layoutSel = document.getElementById("layout") as HTMLSelectElement;
const minSel = document.getElementById("min") as HTMLInputElement;
const anchors = new Map<string, HTMLElement>();
const last = new Map<string, AnalysisResult>();
let overlay: OverlayRenderer;

for (const item of [...FIXTURE_ITEMS, SLOP_ITEM, ...V03_ITEMS]) {
  const el = document.createElement("article");
  const imgs = item.media.filter((m) => m.type === "image");
  el.innerHTML = `
    <div class="author">${item.author.displayName ?? item.author.handle} <span class="handle">@${item.author.handle}${item.media.some((m) => m.type === "video") ? " · video" : ""}</span></div>
    <div class="text">${item.text}${imgs.map((m) => `<div class="media"><img src="${m.url}" width="568" height="320" alt=""></div>`).join("")}</div>`;
  feed.appendChild(el);
  anchors.set(item.id, el);
}

// ── fake fact-checker: answers after ~2 s with the state picked in the header ("cycle" walks through all of them) ──
const CYCLE = ["supported", "unsupported", "disputed", "unverifiable", "offline", "timeout", "error"] as const;
let cycleAt = 0;
const checked = (id: string) => (document.getElementById(id) as HTMLInputElement).checked;
function fakeFactCheck(req: FactCheckRequest): Promise<FactCheckResult> {
  const pick = (document.getElementById("answer") as HTMLSelectElement).value;
  if (pick === "hang") return new Promise(() => {}); // the UI's own guard ends it as "timeout" at the 15 s cap
  const mode = (pick === "cycle" ? CYCLE[cycleAt++ % CYCLE.length]! : pick) as (typeof CYCLE)[number];
  const de = req.lang === "de";
  // clearly synthetic sources (example.org), plus one unsafe link the card must drop
  const sources = [
    { title: de ? "Bericht zur Abstimmung" : "Report on the vote", url: "https://example.org/report", publisher: "Example News" },
    { title: "Unsafe link (must not appear)", url: "javascript:alert(1)" },
    { title: de ? "Protokoll der Sitzung" : "Meeting minutes", url: "https://www.example.com/minutes" },
    { title: "Third source", url: "http://example.net/archive" },
    { title: "Fourth source (only three are shown)", url: "https://example.edu/x" },
  ];
  const base = { claim: req.claim, checkedAt: Date.now(), latencyMs: 2000, model: "playground-fake" };
  const r: FactCheckResult =
    mode === "offline" ? { ...base, verdict: "unverifiable", confidence: 0, summary: "", sources: [], status: "offline" } :
    mode === "timeout" ? { ...base, verdict: "unverifiable", confidence: 0, summary: "", sources: [], status: "timeout", latencyMs: 15000 } :
    mode === "error" ? { ...base, verdict: "unverifiable", confidence: 0, summary: "", sources: [], status: "error" } :
    { ...base, verdict: mode, status: "web", confidence: mode === "unverifiable" ? 0.3 : mode === "disputed" ? 0.55 : 0.82, calibrated: mode === "supported",
      summary: de ? "Synthetisches Beispiel: So sieht die Zusammenfassung der gefundenen Quellen aus." : "Synthetic example: this is where the summary of the sources found goes.",
      sources: mode === "unverifiable" ? [] : sources };
  return new Promise((res) => setTimeout(() => res(r), 2000));
}

function build() {
  overlay?.clear();
  const theme = themeSel.value as ThemeId;
  document.body.classList.toggle("light", theme.startsWith("light"));
  overlay = createOverlay({
    theme, minScore: Number(minSel.value), stats: false, layout: layoutSel.value as Layout, dashboardUrl: "http://localhost:8766/dashboard.html", calmMode: checked("calm"),
    lang: (document.getElementById("lang") as HTMLSelectElement).value as Lang,
    cloud: checked("cloud"),
    features: { ...DEFAULT_FEATURES, factCheck: checked("fFact"), mediaCheck: checked("fMedia") },
    actions: { factCheck: fakeFactCheck },
  });
  for (const [id, anchor] of anchors) {
    const r = last.get(id);
    overlay.render(id, anchor, r ? { status: "done", result: r } : { status: "pending" });
  }
}

function replay() {
  last.clear();
  build();
  for (const [id, anchor] of anchors) {
    const result = RESULTS.find((r) => r.itemId === id);
    setTimeout(() => {
      if (result) last.set(id, result);
      overlay.render(id, anchor, result ? { status: "done", result } : { status: "error", message: "no fixture" });
    }, 400 + Math.random() * 1200);
  }
}

/** Simulates a video whose scores grow as the speaker talks; evidence quotes arrive one by one. */
function simulateLive() {
  const base = RESULTS.find((r) => r.itemId === "tiktok:2001")!;
  const anchor = anchors.get(base.itemId)!;
  overlay.remove(base.itemId); // fresh tracker: clock and log start now
  overlay.render(base.itemId, anchor, { status: "pending" });
  let step = 0;
  const timer = setInterval(() => {
    step++;
    const f = Math.min(1, step / 8);
    const durationSec = 34;
    const progress = { phase: f < 1 ? ("transcribing" as const) : ("done" as const), coveredSec: Math.round(durationSec * f), durationSec, etaAt: f < 1 ? Date.now() + (8 - step) * 900 : undefined };
    const result: AnalysisResult = {
      ...base, partial: f < 1,
      signals: base.signals.map((s, i) => ({ ...s, score: Math.min(s.score, s.score * f * (1 + i * 0.15)), evidence: f * (1 + i * 0.15) > 0.55 ? s.evidence : undefined })),
    };
    last.set(base.itemId, result);
    overlay.render(base.itemId, anchor, { status: "done", result, progress });
    if (f >= 1) clearInterval(timer);
  }, 900);
}

themeSel.addEventListener("change", build);
layoutSel.addEventListener("change", build);
for (const id of ["lang", "cloud", "fFact", "fMedia"]) document.getElementById(id)!.addEventListener("change", build);
// text the user "marked" on a page → the floating card bottom-right (like the context menu "Check with Fedo")
document.getElementById("marked")!.addEventListener("click", () => {
  const sel = window.getSelection()?.toString().trim();
  overlay.showFactCheck?.({ claim: sel || "The city council voted 31 to 12 to lower the speed limit.", url: location.href, lang: (document.getElementById("lang") as HTMLSelectElement).value });
});
document.getElementById("calm")!.addEventListener("change", build);
minSel.addEventListener("input", () => { document.getElementById("minv")!.textContent = `${Math.round(Number(minSel.value) * 100)}%`; build(); });
document.getElementById("replay")!.addEventListener("click", replay);
document.getElementById("live")!.addEventListener("click", simulateLive);
replay();
