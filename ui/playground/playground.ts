/**
 * UI dev playground — fake X feed + fixture results. No extension, no x.com, no AI needed.
 *   npm run dev:ui  → http://localhost:8000  (rebuilds on save, just reload)
 * Theme dropdown = the four design-system themes; the host background flips with it like x.com's light/dark mode.
 *
 * Contra round 2:
 *  - "X mode" builds every post in one of the two shapes a post has on x.com (logged in: a flex-row <article> with one column child
 *    and a clamped text block; logged out: a clickable div[role=link] AROUND the article). The sticky header stands in for X's:
 *    a tab or badge must vanish under it, a cover must be clipped at its edge. "Posts opened" counts the clicks that reach a post.
 *  - "Layout probe" runs ui/dev/layout-probe.ts on this page; "Copy probe" copies it for the console of a real page.
 *  - Marks / slop mode / "AI?" badge are the reader's three new settings, passed as `OverlayOptions.prefs`.
 * The X shapes are written from the round-2 maps, not captured from x.com.
 */
import { DEFAULT_FEATURES, FIXTURE_ITEMS, FIXTURE_RESULTS, SIGNAL_KEYS, type AnalysisResult, type FactCheckRequest, type FactCheckResult, type FeedItem, type ItemMeta, type OverlayRenderer, type SignalKey } from "@contracts";
import { createOverlay } from "../index";
import { contraLayoutProbe, PROBE_PASTE, type ProbeResult } from "../dev/layout-probe";
import { esc } from "../html";
import type { ThemeId } from "../theme";
import type { Layout, UiPrefs } from "../prefs";
import type { Lang } from "../i18n";

const feed = document.getElementById("feed")!;
// extra playground-only case: a mass-produced ad that pushes a link (not in contracts/fixtures.ts, so nothing outside ui/ changes).
// Its slop notice may be covered ("collapse") because the pattern comes with a link push: the cover shows in slop mode "collapse".
const SLOP_ITEM: FeedItem = { id: "x:9001", platform: "x", author: { handle: "promo_bot_9000", displayName: "Promo", verified: true }, text: "🚀 Unlock 10x productivity with our revolutionary AI-powered solution! Limited time offer — transform your workflow today! 👉 example.org/offer #ad", hashtags: ["ad"], media: [], scrapedAt: 0 };
const SLOP_RESULT: AnalysisResult = { itemId: "x:9001", source: "mock", latencyMs: 90, overall: { level: "medium", score: 0.6 }, explanation: "Generic promotional text with typical patterns of mass-produced content, and a push to a link.",
  signals: [{ key: "possible_ai_slop", score: 0.94, evidence: "Unlock 10x productivity" }, { key: "commercial_persuasion", score: 0.9 }, { key: "urgency_language", score: 0.7, evidence: "Limited time offer" }],
  slop: { level: "collapse", ai: false, reasons: ["stock_phrase", "bait_with_link"], quotes: ["Unlock 10x productivity"], provider: "rules" },
  link: { action: "block", kind: "slop", reasons: ["bait_with_link"], domain: "example.org", provider: "rules" } };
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
  // the context row in Details (AnalysisResult.situation, Cloud mode only): an election post and a German call to protest
  { id: "x:3004", platform: "x", author: { handle: "county_votes", displayName: "County Votes" }, text: "Polls open at 7am on Thursday for the county council election. Check where your polling station is before you go.", hashtags: [], media: [], scrapedAt: 0 },
  { id: "x:3005", platform: "x", author: { handle: "bad_hallenbad", displayName: "Hallenbad bleibt" }, text: "Kommt alle am Samstag um 14 Uhr zur Demo vor dem Rathaus gegen die Schließung des Hallenbads!", hashtags: [], media: [], scrapedAt: 0 },
];
const V03_RESULTS: AnalysisResult[] = [
  { itemId: "x:3001", source: "local", latencyMs: 140, overall: { level: "low", score: 0.3 }, signals: [{ key: "sensationalism", score: 0.42, evidence: "bright orange overnight" }],
    topics: [{ key: "climate", score: 0.81 }, { key: "health", score: 0.44 }, { key: "politics", score: 0.2 }],
    claims: [{ id: "x:3001#0", text: "Officials say the water is safe.", score: 0.7 }],
    media: [
      // the two things a reader can be told: what the platform states (fact) and what a model estimates
      { mediaIndex: 0, type: "image", aiScore: 1, label: "likely_ai", reason: "Labelled as AI-generated by the platform", provider: "platform-label" },
      { mediaIndex: 1, type: "image", aiScore: 0.62, label: "possible_ai", reason: "lighting does not match the shadows", provider: "vision" },
    ] },
  { itemId: "x:3002", source: "local", latencyMs: 110, overall: { level: "none", score: 0.05 }, signals: [],
    topics: [{ key: "politics", score: 0.72 }], claims: [{ id: "x:3002#0", text: "The city council voted 31 to 12 to lower the speed limit to 30 km/h on all residential streets.", score: 0.83 }] },
  { itemId: "x:3003", source: "local", latencyMs: 90, overall: { level: "none", score: 0 }, signals: [], topics: [{ key: "sports", score: 0.7 }, { key: "lifestyle", score: 0.6 }] },
  { itemId: "x:3004", source: "jev", latencyMs: 420, overall: { level: "none", score: 0.04 }, signals: [], topics: [{ key: "politics", score: 0.8 }], situation: { key: "election", score: 0.88 } },
  { itemId: "x:3005", source: "jev", latencyMs: 410, overall: { level: "low", score: 0.2 }, signals: [], topics: [{ key: "politics", score: 0.6 }], situation: { key: "civic_action", score: 0.9 } },
];
// the loud fixture post also gets topics and a claim, so the fact-check button shows up in every layout (level high: the veil in calm mode),
// and a content-filter hit (ui/filter-cover.ts): with ?filter=politics it is covered;
// the "growth" fixture post gets its slop notice (a pattern of the post's form, no evidence of AI: the label never says "AI")
const withV03 = (r: AnalysisResult): AnalysisResult => r.itemId === "x:1001"
  ? { ...r, topics: [{ key: "migration", score: 0.74 }, { key: "politics", score: 0.66 }], claims: [{ id: "x:1001#0", text: "Crime is up 300% since they arrived.", score: 0.88 }], filter: [{ key: "politics", provider: "rules" }] }
  : r.itemId === "x:1003"
    ? { ...r, slop: { level: "label", ai: false, reasons: ["stock_phrase", "stock_hook"], quotes: ["In today's fast-paced world", "Here are 7 game-changing tips"], provider: "rules" } }
    : r;

// ── Contra round 2 posts (playground-only), one per box kind: slop label with evidence of AI, scam cover, the picture tiers, marks ──
const R2_ITEMS: FeedItem[] = [
  { id: "x:4002", platform: "x", author: { handle: "daily_wisdom", displayName: "Daily Wisdom" }, text: "Certainly! Here's a tweet about resilience: Storms don't last forever. As an AI language model, I can't feel rain, but you can dance in it. 🌧️", hashtags: [], media: [], scrapedAt: 0 },
  { id: "x:4004", platform: "x", author: { handle: "airdrop_alerts", displayName: "Airdrop Alerts" }, text: "🎁 Claim your free tokens now: connect your wallet at bit.ly/claim-now. Only the first 500 wallets get the reward!", hashtags: [], media: [], scrapedAt: 0 },
  { id: "x:4005", platform: "x", author: { handle: "pixel_dreams", displayName: "Pixel Dreams" }, text: "Four from last night's session. The first one is my favourite. #aiart", hashtags: ["aiart"],
    media: [{ type: "image", url: pic("#6e56cf", "#231e3d") }, { type: "image", url: pic("#ea5f22", "#3a2114") }, { type: "image", url: pic("#0d9490", "#0f3331") }, { type: "image", url: pic("#bf8700", "#3a2e0e") }], scrapedAt: 0 },
  { id: "x:4006", platform: "x", author: { handle: "plain_talk", displayName: "Plain Talk" }, text: "They will never tell you the truth about this deal. Everyone who disagrees is an enemy of the people. Read the contract yourself, it is public.", hashtags: [], media: [], scrapedAt: 0 },
];
const R2_RESULTS: AnalysisResult[] = [
  // chatbot wording left in the text is separate evidence of AI: only then the label says "Possible AI slop"
  { itemId: "x:4002", source: "local", latencyMs: 80, overall: { level: "low", score: 0.3 }, signals: [{ key: "possible_ai_slop", score: 0.92, evidence: "As an AI language model" }],
    slop: { level: "label", ai: true, reasons: ["chatbot_wording", "cadence"], quotes: ["Certainly! Here's a tweet about", "As an AI language model"], provider: "rules" } },
  // a possible scam link: covered while "hide scam links" is on (the default)
  { itemId: "x:4004", source: "local", latencyMs: 60, overall: { level: "medium", score: 0.55 }, signals: [{ key: "urgency_language", score: 0.74, evidence: "Only the first 500 wallets" }],
    link: { action: "block", kind: "scam", reasons: ["wallet_connect", "reward", "shortened_link"], domain: "bit.ly", provider: "rules" } },
  // the picture tiers next to each other: said by the author · said by a mark a model read · an estimate after two looks (same model / two tools).
  // The last three only get a badge with the "AI?" switch on; x:3001 above carries the platform's label (fact) and a one-look estimate (never a badge).
  { itemId: "x:4005", source: "combined", latencyMs: 900, overall: { level: "none", score: 0.05 }, signals: [],
    media: [
      { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision", said: { by: "author", quote: "#aiart" } },
      { mediaIndex: 1, type: "image", aiScore: 0, label: "unknown", provider: "vision", said: { by: "visible-mark", quote: "Grok" } },
      { mediaIndex: 2, type: "image", aiScore: 0.7, label: "possible_ai", reason: "the fingers of the left hand merge", provider: "vision", looks: 2, second: "vision" },
      { mediaIndex: 3, type: "image", aiScore: 0.8, label: "possible_ai", reason: "the lettering on the sign is garbled", provider: "vision", looks: 2, second: "detector" },
    ] },
  // marks in the post text: exact words (a phrase span, by a rule) and a whole rated sentence (a sentence span, by a model)
  { itemId: "x:4006", source: "combined", latencyMs: 300, overall: { level: "medium", score: 0.62 },
    signals: [
      { key: "us_vs_them", score: 0.84, evidence: "enemy of the people", spans: [{ quote: "enemy of the people", field: "text", precision: "phrase", provider: "rules", before: "is an ", after: ". Read" }] },
      { key: "conspiracy_framing", score: 0.71, evidence: "They will never tell you the truth", spans: [{ quote: "They will never tell you the truth about this deal.", field: "text", precision: "sentence", provider: "model" }] },
    ] },
];
const ITEMS: FeedItem[] = [...FIXTURE_ITEMS, SLOP_ITEM, ...V03_ITEMS, ...R2_ITEMS];
const RESULTS = [...FIXTURE_RESULTS.map(withV03), SLOP_RESULT, ...V03_RESULTS, ...R2_RESULTS].map(full);
const themeSel = document.getElementById("theme") as HTMLSelectElement;
const layoutSel = document.getElementById("layout") as HTMLSelectElement;
const minSel = document.getElementById("min") as HTMLInputElement;
const anchors = new Map<string, HTMLElement>();
const last = new Map<string, AnalysisResult>();
let overlay: OverlayRenderer;

// ── the posts: plain blocks, or one of the two shapes of a post on x.com ──
type XMode = "off" | "x-in" | "x-out";
const xmodeSel = document.getElementById("xmode") as HTMLSelectElement;
/** What the scraper knows about an item and the glue sends with every state (logged-out X has no test ids to read the author from). */
const metaOf = (item: FeedItem): ItemMeta => ({ handle: item.author.handle, displayName: item.author.displayName, url: item.url, text: item.text.replace(/\s+/g, " ").slice(0, 160) });
const metas = new Map<string, ItemMeta>(ITEMS.map((i) => [i.id, metaOf(i)]));

let opened = 0;
const openedEl = document.getElementById("opened")!;
/** On x.com a click that reaches the post (or its wrapper) opens it. Clicks on our tab, badge or cover must never get here. */
const countOpens = (el: HTMLElement) => el.addEventListener("click", () => { openedEl.textContent = `Posts opened: ${++opened}`; });
// the demo links lead nowhere: keep the page, the click still counts as "post opened"
feed.addEventListener("click", (ev) => { if ((ev.target as Element | null)?.closest?.('a[href^="/demo/status/"], a[href="#photo"]')) ev.preventDefault(); });

function mount(mode: XMode) {
  overlay?.clear(); // the boxes of the old elements go with them
  anchors.clear();
  feed.innerHTML = "";
  feed.dataset.xmode = mode;
  const list = mode === "x-out" ? feed.appendChild(document.createElement("ul")) : feed;
  for (const item of ITEMS) {
    const id = esc(item.id), n = esc(item.id.split(":")[1] ?? "0");
    const name = esc(item.author.displayName ?? item.author.handle), handle = esc(item.author.handle);
    const video = item.media.some((m) => m.type === "video") ? " · video" : "";
    const pics = item.media.map((m, i) => ({ m, i })).filter(({ m }) => m.type === "image");
    const text = esc(item.text);
    let post: HTMLElement, clickable: HTMLElement;
    if (mode === "off") {
      post = clickable = document.createElement("article");
      post.innerHTML = `
        <div class="author">${name} <span class="handle">@${handle}${video}</span></div>
        <div class="text">${text}${pics.map(({ m }) => `<div class="media"><img src="${esc(m.url)}" width="568" height="320" alt=""></div>`).join("")}</div>`;
      list.appendChild(post);
    } else if (mode === "x-in") {
      // div.cell > div > div > article[data-testid=tweet] > div.col (ONE child of a flex row)
      const cell = document.createElement("div");
      cell.className = "cell";
      const photos = pics.length ? `<div class="grid${pics.length === 1 ? " one" : ""}">${pics.map(({ m, i }) =>
        `<a href="#photo"><div data-testid="tweetPhoto" style="overflow:hidden;position:relative"><img class="pic" alt="Image" draggable="true" src="${esc(m.url)}" data-fedo-media="${id}#${i}"></div></a>`).join("")}</div>` : "";
      cell.innerHTML = `<div><div><article data-testid="tweet" tabindex="0"><div class="col">
        <div data-testid="User-Name"><div class="author">${name}</div><div class="handle">@${handle}${video}</div></div>
        <div data-testid="tweetText" lang="en" data-fedo-part="${id}">${text}</div>
        ${photos}
        <a class="status" href="/demo/status/${n}">12:00 · 8 Dec</a>
        <div role="group">${["Reply", "Repost", "Like", "Views", "Share"].map((b) => `<button type="button" aria-label="${b}">${b}</button>`).join("")}</div>
      </div></article></div></div>`;
      list.appendChild(cell);
      post = clickable = cell.querySelector("article")!;
    } else {
      // li > div[role=link].outline-focus > article.flex.flex-col.gap-1, no test ids
      const li = document.createElement("li");
      const photos = pics.length ? `<div class="grid${pics.length === 1 ? " one" : ""}">${pics.map(({ m, i }) =>
        `<a href="#photo"><img class="pic" alt="Image" draggable="true" src="${esc(m.url)}" data-fedo-media="${id}#${i}"></a>`).join("")}</div>` : "";
      li.innerHTML = `<div role="link" tabindex="0" class="outline-focus"><article class="flex flex-col gap-1">
        <div><span class="author">${name}</span> <span class="handle">@${handle}${video}</span></div>
        <div lang="en" data-fedo-part="${id}">${text}</div>
        ${photos}
        <a class="status" href="/demo/status/${n}">8 Dec</a>
      </article></div>`;
      list.appendChild(li);
      post = li.querySelector("article")!;
      clickable = li.querySelector<HTMLElement>('[role="link"]')!;
    }
    countOpens(clickable);
    anchors.set(item.id, post);
  }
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
    // the playground forces a theme, so the overlay reads no stored prefs: the reader's three new settings come from the header
    prefs: readerPrefs(),
  });
  for (const [id, anchor] of anchors) {
    const r = last.get(id);
    overlay.render(id, anchor, r ? { status: "done", result: r, meta: metas.get(id) } : { status: "pending", meta: metas.get(id), ...earlyFilter(id) });
  }
}
/** The glue sends a post's word-list filter hits on its pending state, so a match is covered before the analysis is back (a late match for a post on screen is not): the playground does the same. */
const earlyFilter = (id: string) => { const hits = RESULTS.find((r) => r.itemId === id)?.filter?.filter((h) => h.provider === "rules"); return hits?.length ? { filter: hits } : {}; };
function readerPrefs(): Partial<UiPrefs> {
  const slopMode = (document.getElementById("pSlop") as HTMLSelectElement).value as NonNullable<UiPrefs["slopMode"]>;
  return {
    marks: (document.getElementById("pMarks") as HTMLSelectElement).value as UiPrefs["marks"], slopMode, slopCover: slopMode !== "off", aiEstimateBadge: checked("pEstimate"),
    // the reader's content filter: ?filter=politics,conflict switches categories on (nothing else in the header sets them)
    filters: Object.fromEntries((new URLSearchParams(location.search).get("filter") ?? "").split(",").filter(Boolean).map((k) => [k, true])),
    // the panda (ui/panda.ts) sits on the card pinned under the pill: with "Panda" ticked the card starts pinned (a press on the pill still unpins it)
    ...(checked("pPanda") ? { pandaBuddy: true, topPinned: true } : {}),
  };
}

function replay() {
  last.clear();
  build();
  for (const [id, anchor] of anchors) {
    const result = RESULTS.find((r) => r.itemId === id);
    setTimeout(() => {
      if (anchors.get(id) !== anchor) return; // the X mode changed meanwhile: this element is gone
      if (result) last.set(id, result);
      overlay.render(id, anchor, result ? { status: "done", result, meta: metas.get(id) } : { status: "error", message: "no fixture" });
    }, 400 + Math.random() * 1200);
  }
}

/** Simulates a video whose scores grow as the speaker talks; evidence quotes arrive one by one. */
function simulateLive() {
  const base = RESULTS.find((r) => r.itemId === "tiktok:2001")!;
  const anchor = anchors.get(base.itemId)!;
  overlay.remove(base.itemId); // fresh tracker: clock and log start now
  overlay.render(base.itemId, anchor, { status: "pending", meta: metas.get(base.itemId) });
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
    if (anchors.get(base.itemId) !== anchor) { clearInterval(timer); return; } // the X mode changed meanwhile
    last.set(base.itemId, result);
    overlay.render(base.itemId, anchor, { status: "done", result, progress, meta: metas.get(base.itemId) });
    if (f >= 1) clearInterval(timer);
  }, 900);
}

themeSel.addEventListener("change", build);
layoutSel.addEventListener("change", build);
for (const id of ["lang", "cloud", "fFact", "fMedia", "pMarks", "pSlop", "pEstimate", "pPanda"]) document.getElementById(id)!.addEventListener("change", build);
// another post shape: new elements, the results we already have are shown on them at once
xmodeSel.addEventListener("change", () => { mount(xmodeSel.value as XMode); build(); });

// ── the layout probe: the same function the orchestrator pastes into x.com ──
(window as unknown as { contraLayoutProbe: typeof contraLayoutProbe }).contraLayoutProbe = contraLayoutProbe;
const probeOut = document.getElementById("probeOut")!;
function showProbe(r: ProbeResult) {
  const row = (cells: (string | number)[], tag = "td") => `<tr>${cells.map((c) => `<${tag}>${esc(String(c))}</${tag}>`).join("")}</tr>`;
  probeOut.innerHTML = `<div class="${r.pass ? "pass" : "fail"}">${r.pass ? "PASS" : "FAIL"} · ${r.rows.length} posts · page ${r.page.shown.join(" × ")} with the layer shown, ${r.page.hidden.join(" × ")} hidden${r.matched === undefined ? "" : ` · ${r.matched} in the baseline`}</div>
    ${r.failures.length ? `<ul>${r.failures.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}
    <table>${row(["post", "width", "height", "text width", "children", "ours"], "th")}${r.rows.map((x) => row([x.key, x.width, x.height, x.textWidth, x.children, x.ours])).join("")}</table>`;
  probeOut.scrollIntoView({ block: "nearest" });
}
document.getElementById("probe")!.addEventListener("click", async () => {
  probeOut.textContent = "Measuring: now, with the layer hidden, and again after 3 s …";
  try { showProbe(await contraLayoutProbe()); } catch (e) { probeOut.textContent = `The probe failed: ${e instanceof Error ? e.message : String(e)}`; }
});
document.getElementById("probeCopy")!.addEventListener("click", async () => {
  const how = "Paste it into the console of the page as:  await (<the copied text>)()";
  try {
    await navigator.clipboard.writeText(PROBE_PASTE);
    probeOut.textContent = `Probe copied (${PROBE_PASTE.length} characters). ${how}`;
  } catch {
    // no clipboard permission: show the text to copy by hand
    probeOut.innerHTML = `<div>Copy this text. ${esc(how)}</div><textarea readonly></textarea>`;
    probeOut.querySelector("textarea")!.value = PROBE_PASTE;
  }
});
// text the user "marked" on a page → the floating card bottom-right (like the context menu "Check with Fedo")
document.getElementById("marked")!.addEventListener("click", () => {
  const sel = window.getSelection()?.toString().trim();
  overlay.showFactCheck?.({ claim: sel || "The city council voted 31 to 12 to lower the speed limit.", url: location.href, lang: (document.getElementById("lang") as HTMLSelectElement).value });
});
document.getElementById("calm")!.addEventListener("change", build);
minSel.addEventListener("input", () => { document.getElementById("minv")!.textContent = `${Math.round(Number(minSel.value) * 100)}%`; build(); });
document.getElementById("replay")!.addEventListener("click", replay);
document.getElementById("live")!.addEventListener("click", simulateLive);
mount(xmodeSel.value as XMode);
replay();
