/**
 * Shared sample data so every path can work without the others:
 * - AI dev runs these items through the analyzer (npm run dev:ai)
 * - UI dev renders these results in the playground (npm run dev:ui)
 * - Scraper dev can compare their output shape against these
 * Feel free to ADD fixtures.
 */
import type { AnalysisResult, FeedItem, PictureAnswer } from "./types";

export const FIXTURE_ITEMS: FeedItem[] = [
  {
    id: "x:1001",
    platform: "x",
    url: "https://x.com/example/status/1001",
    author: { handle: "outrage_daily", displayName: "Outrage Daily" },
    text: "THEY are destroying our country and the media won't tell you. Crime is up 300% since they arrived. Share before this gets deleted!",
    hashtags: ["breaking", "wakeup"],
    media: [],
    scrapedAt: 0,
  },
  {
    id: "x:1002",
    platform: "x",
    url: "https://x.com/example/status/1002",
    author: { handle: "jane_bakes", displayName: "Jane" },
    text: "Finally nailed the sourdough after 3 weeks. The trick was a longer cold proof overnight.",
    hashtags: [],
    media: [{ type: "image", url: "https://picsum.photos/600/400" }],
    scrapedAt: 0,
  },
  {
    id: "x:1003",
    platform: "x",
    author: { handle: "growth_guru_ai", displayName: "Growth Guru" },
    text: "In today's fast-paced world, unlocking your potential is more important than ever. Here are 7 game-changing tips 🧵👇 Like and RT if you agree!",
    hashtags: ["mindset"],
    media: [],
    scrapedAt: 0,
  },
  {
    id: "tiktok:2001",
    platform: "tiktok",
    author: { handle: "truthseeker" },
    text: "Nobody in the media wants you to know this 🤯",
    hashtags: ["government", "fyp"],
    media: [{ type: "video", url: "" }],
    captions: "Nobody wants you to know what the government is hiding. They are lying to you and it's time we fight back.",
    scrapedAt: 0,
  },
];

export const FIXTURE_RESULTS: AnalysisResult[] = [
  {
    itemId: "x:1001",
    overall: { level: "high", score: 0.98 },
    source: "mock",
    latencyMs: 180,
    explanation: "This post uses fear-based language and divides people into opposing groups. It states a statistic without a source.",
    signals: [
      { key: "political_content", score: 0.96 },
      { key: "fear_framing", score: 0.91, evidence: "destroying our country" },
      { key: "us_vs_them", score: 0.87, evidence: "THEY" },
      { key: "factual_claim", score: 0.84, evidence: "Crime is up 300%" },
      { key: "urgency_language", score: 0.78, evidence: "Share before this gets deleted" },
      { key: "conspiracy_framing", score: 0.66, evidence: "the media won't tell you" },
    ],
  },
  { itemId: "x:1002", overall: { level: "none", score: 0 }, source: "mock", latencyMs: 95, signals: [{ key: "political_content", score: 0.02 }] },
  {
    itemId: "x:1003",
    overall: { level: "medium", score: 0.5 },
    source: "mock",
    latencyMs: 120,
    explanation: "This post shows patterns typical for mass-produced content and asks for engagement.",
    signals: [
      { key: "possible_ai_slop", score: 0.89 },
      { key: "engagement_bait", score: 0.82, evidence: "Like and RT if you agree" },
    ],
  },
  {
    itemId: "tiktok:2001",
    overall: { level: "medium", score: 0.79 },
    timeline: [
      { t: 2, key: "conspiracy_framing", score: 0.9, evidence: "what the government is hiding" },
      { t: 5, key: "conspiracy_framing", score: 0.82, evidence: "lying to you" },
      { t: 7, key: "us_vs_them", score: 0.71, evidence: "time we fight back" },
    ],
    source: "mock",
    latencyMs: 240,
    partial: true,
    explanation: "The speaker suggests hidden truths and calls viewers to act against a group.",
    signals: [
      { key: "political_content", score: 0.93 },
      { key: "conspiracy_framing", score: 0.9, evidence: "what the government is hiding" },
      { key: "us_vs_them", score: 0.71 },
      { key: "sensationalism", score: 0.88 },
      { key: "synthetic_media", score: 0.34 },
    ],
  },
];

/**
 * A finished video post (2026-12-10) whose techniques are all in the post's OWN WORDS (`videoPost.relation` "text"): the
 * video itself was heard and said nothing loaded. For the ui's section "Video and text" and the chip's "Learn more".
 * Not in FIXTURE_RESULTS, so nothing that loops over those changes.
 */
export const FIXTURE_VIDEO_POST: AnalysisResult = {
  itemId: "tiktok:2002",
  overall: { level: "medium", score: 0.72 },
  source: "mock",
  latencyMs: 260,
  explanation: "The text with the video divides people into groups and pushes to act at once.",
  signals: [
    { key: "political_content", score: 0.88 },
    { key: "us_vs_them", score: 0.81, evidence: "THEY want you scared" },
    { key: "urgency_language", score: 0.74, evidence: "Watch before it's gone" },
  ],
  timeline: [],
  videoPost: {
    text: [
      { key: "us_vs_them", score: 0.81, evidence: "THEY want you scared" },
      { key: "urgency_language", score: 0.74, evidence: "Watch before it's gone" },
    ],
    spoken: [],
    shown: [],
    relation: "text",
  },
};

/**
 * A finished video (2026-12-10) Contra heard in Cloud mode, with the model's short account of what it says (`videoSummary`): one
 * `about` sentence, four lines, and one reason for each of the two timeline moments (same `key` and `t`). For the ui's section
 * "In the video". Not in FIXTURE_RESULTS, so nothing that loops over those changes.
 */
export const FIXTURE_VIDEO_SUMMARY: AnalysisResult = {
  itemId: "tiktok:2003",
  overall: { level: "medium", score: 0.7 },
  source: "combined",
  latencyMs: 1400,
  explanation: "The speaker presents new bank fees as a threat and divides people into groups.",
  signals: [
    { key: "fear_framing", score: 0.78, evidence: "they are coming for your savings" },
    { key: "us_vs_them", score: 0.72, evidence: "people like us against the elites" },
  ],
  timeline: [
    { t: 12, key: "fear_framing", score: 0.78, evidence: "they are coming for your savings" },
    { t: 31, key: "us_vs_them", score: 0.72, evidence: "people like us against the elites" },
  ],
  videoPost: {
    text: [],
    spoken: [
      { key: "fear_framing", score: 0.78, evidence: "they are coming for your savings", t: 12 },
      { key: "us_vs_them", score: 0.72, evidence: "people like us against the elites", t: 31 },
    ],
    shown: [],
    relation: "video",
  },
  videoSummary: {
    about: "A man talks about new bank fees and what savers should do about them.",
    lines: [
      { t: 0, text: "The speaker says he worked at a bank for ten years." },
      { t: 12, text: "He says new fees will take money from ordinary savers." },
      { t: 24, text: "He compares the fees with those in other countries." },
      { t: 31, text: "He tells viewers to move their savings to a smaller bank." },
    ],
    reasons: [
      { key: "fear_framing", t: 12, why: "The words present the fees as a threat to the viewer's own money." },
      { key: "us_vs_them", t: 31, why: "The words split people into ordinary savers and an elite on the other side." },
    ],
    lang: "en",
  },
};

const PICTURE_TEST = { ai: 50, aiCannotTell: 42, real: 50, realProbably: 0, hard: 20, hardProbably: 1 };
/** Canned answers of a reader-started picture check, for ui tests, glue tests and the offline browser harness. */
export const FIXTURE_PICTURE_ANSWERS: Record<"yesMark" | "yesPost" | "probably" | "probablyMark" | "cannotTell" | "timeout" | "needsCloud", PictureAnswer> = {
  yesMark: { outcome: "yes", evidence: [{ by: "visible-mark", quote: "Grok" }], looks: [{ look: "describe", result: "none", mark: "Grok" }, { look: "defects", result: "none", mark: "Grok" }], description: "A man in a blue suit at a lectern.", kind: "photo", test: PICTURE_TEST },
  yesPost: { outcome: "yes", evidence: [{ by: "author", quote: "#aiart" }], looks: [] },
  probably: { outcome: "probably", evidence: [], looks: [{ look: "describe", result: "none" }, { look: "defects", result: "signs", signs: [{ where: "person's right hand", what: "fingers appear fused around the wrist" }] }], description: "Two people at a table with candles.", kind: "photo", text: "HAPPY BIRTHDAY", test: PICTURE_TEST },
  probablyMark: { outcome: "probably", evidence: [], looks: [{ look: "describe", result: "none", mark: "Grok" }, { look: "defects", result: "none" }], description: "A street at night in the rain.", kind: "photo", test: PICTURE_TEST },
  cannotTell: { outcome: "cannot_tell", evidence: [], looks: [{ look: "describe", result: "cannot_tell", noted: "mechanical parts appear fused" }, { look: "defects", result: "cannot_tell" }], description: "A machine with pipes in a workshop.", kind: "render", test: PICTURE_TEST },
  timeout: { outcome: "not_checked", why: "timeout", evidence: [], looks: [{ look: "describe", result: "no_answer" }, { look: "defects", result: "no_answer" }] },
  needsCloud: { outcome: "not_checked", why: "needs-cloud", evidence: [], looks: [] },
};
