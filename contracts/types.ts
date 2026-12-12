/**
 * THE shared data model. Every path (scraper / ai / ui) only talks through these types.
 * Changing this file = changing the contract → needs a quick OK from all three devs.
 * Prefer ADDING optional fields over renaming/removing existing ones.
 */

/**
 * Where an item comes from. v0.3 adds reddit / facebook / instagram (feeds) and "web" (any page, analyzed on request).
 * UI code must render unknown platforms neutrally (label = the value itself).
 */
export type Platform = "x" | "tiktok" | "reddit" | "facebook" | "instagram" | "web";

/** Human-readable platform names for UI and dashboard. */
export const PLATFORM_LABELS: Record<Platform, string> = {
  x: "X",
  tiktok: "TikTok",
  reddit: "Reddit",
  facebook: "Facebook",
  instagram: "Instagram",
  web: "Web",
};

export interface MediaRef {
  type: "image" | "video" | "gif";
  url: string;
  posterUrl?: string;
  altText?: string;
}

/** One post/video as extracted by the scraper. Must be JSON-serializable (sent via chrome messaging). */
export interface FeedItem {
  /** Stable, unique id: `${platform}:${postId}` */
  id: string;
  platform: Platform;
  url?: string;
  author: {
    handle: string;
    displayName?: string;
    verified?: boolean;
  };
  /** Main post text / TikTok description */
  text: string;
  hashtags: string[];
  media: MediaRef[];
  /** Text of a quoted/embedded post, if any */
  quotedText?: string;
  /** Platform-provided subtitles (TikTok), if available */
  captions?: string;
  isRepost?: boolean;
  createdAt?: string;
  scrapedAt: number;
  /**
   * "draft" = the user's own text in the compose box (analyzed live while typing).
   * "article" = a news/web page the user asked Fedo to read (platform "web").
   * "selection" = text the user marked and sent to Fedo via the context menu. Default: "post".
   */
  kind?: "post" | "draft" | "article" | "selection";
  /** Headline of an article or a Reddit post title. Analyzed together with `text`. */
  title?: string;
  /** Publisher / site name for articles ("Der Spiegel"), subreddit for Reddit ("r/de"). */
  outlet?: string;
  /** Labels the PLATFORM itself attached. These are facts about the item, not Fedo's judgement. */
  labels?: PlatformLabels;
  /**
   * Contra: links the item carries, as the platform reports them. Never opened or resolved by the extension.
   * Producer: scraper (X: GraphQL `entities.urls`, DOM fallback `a[href]` in the post text). Consumer: ai/links.ts (scam-link rules).
   * Missing = the scraper did not look; the analyzer still finds addresses written in `text`.
   */
  links?: LinkRef[];
  /**
   * Contra: true when `text` holds the WHOLE article (headline, standfirst and every body paragraph fit under the cap).
   * Producer: scraper/platforms/web.ts for `kind: "article"`. Consumer: ai (the `one_sided_framing` question is only asked when this is true:
   * the other side's reply often stands at the end of an article). Missing or false = do not judge one-sidedness.
   */
  textComplete?: boolean;
}

/**
 * Contra: a link a post carries, as the platform reports it. Producer: scraper. Consumer: ai/links.ts.
 */
export interface LinkRef {
  /** where it leads as far as the platform says (X: `entities.urls[].expanded_url`; DOM fallback: the `href`, often a t.co address) */
  url: string;
  /** what the reader sees ("bit.ly/3xYz", "example.org/long-pa…") */
  display?: string;
  /** "text" = in the post text · "card" = link preview card */
  from?: "text" | "card";
}

export interface PlatformLabels {
  /** The platform marks the item as AI-generated / "AI info" / "Made with AI". */
  aiGenerated?: boolean;
  /**
   * Contra round 2: the words of an AI label READ FROM THE PAGE next to the post ("Made with AI"), verbatim, when it is not confirmed
   * that the element is the platform's own label. Not a fact: ai/stated.ts turns it into a "said" verdict (`by: "page-label"`).
   * Producer: scraper/platforms/x.ts (DOM path). Never set together with `aiGenerated` from the same source.
   */
  aiLabelText?: string;
  /** Paid partnership, ad, "Sponsored", "Promoted". */
  sponsored?: boolean;
  /** Text of a Community Note / fact-check label shown by the platform. */
  note?: string;
  /**
   * Contra: the site's own word for the advertising label, verbatim ("Advertorial", "Sponsored", "Anzeige").
   * Producer: scraper (news sites: the label element near the headline; feeds: the badge text). Consumer: ai/ads.ts (evidence of a "labelled" AdNotice).
   * Only set together with `sponsored: true`.
   */
  sponsoredLabel?: string;
  /**
   * Contra: how many paid links (`a[rel~="sponsored"]`) the article body holds. Producer: scraper/platforms/web.ts (articles only, and ONLY on
   * sites whose advertising label the scraper can read too, i.e. hosts with a news-site adapter; on every other site the field is left out,
   * because "no label found" would only mean "no label looked for").
   * Consumer: ai/ads.ts ("paid links and no advertising label" = AdNotice kind "hidden", pattern "paid_links"). Missing = not counted.
   */
  paidLinks?: number;
}

/** A piece of text from a video item: spoken (platform captions or live STT) or, v0.4, shown on screen. */
export interface TranscriptChunk {
  itemId: string;
  text: string;
  /** false while the sentence is still being spoken / may still change */
  isFinal: boolean;
  /** seconds since the video started */
  t: number;
  /** "screen" (v0.4): text written IN the video picture (overlay, headline, burned-in caption), read from a still frame */
  source: "captions" | "stt" | "screen";
}

/**
 * A few seconds of a video's audio, captured in the page (video.captureStream()) and handed to the
 * background for speech-to-text. Always 16 kHz mono WAV, base64 → small and every STT API accepts it.
 */
export interface AudioChunk {
  itemId: string;
  /** base64 of the WAV file */
  audio: string;
  mime: "audio/wav";
  /** video time (seconds) where this chunk starts / ends */
  t0: number;
  t1: number;
  /** total length of the video, if the player knows it */
  durationSec?: number;
  /** true for the last chunk (video ended or capture stopped) */
  ended: boolean;
  /**
   * The audio of the whole listening session t0..t1 again, in one piece. Sent once, after the session's last piece;
   * its text replaces the text of the pieces (words get lost where the pieces were cut).
   */
  whole?: boolean;
}

/** v0.5 live speech-to-text (Chromium only): 100 ms of the playing video's sound, or the mark that the frames stop. */
export interface AudioFrame {
  itemId: string;
  /** counts up from 0 within one capture */
  seq: number;
  /** base64 of 2400 samples PCM16 little-endian, mono, 24 kHz; "" on the frame that only carries `end` */
  pcm: string;
  /** video time (seconds) at the end of this frame */
  t: number;
  /** seq 0 only. t: video time from which this capture really heard audio. fromStart: that was within the first second of the video, with the sound on */
  start?: { t: number; fromStart: boolean };
  /** last frame only. paused: may go on later. ended: the video is over. failed: the frames stop, the pieces of onAudio go on */
  end?: "paused" | "ended" | "failed";
}

/** Speech-to-text result for one AudioChunk. */
export interface TranscriptionResult {
  /** false when no STT endpoint is configured → the glue stops capturing */
  configured: boolean;
  text: string;
  /** sentences with their (approximate) start time in the video */
  segments: { text: string; t: number }[];
  /**
   * Contra: "day" = this piece was NOT sent, because the day's ceiling for speech-to-text is reached (`SpeechBudget`). Then `configured`
   * is true, `text` is "" and `segments` is []: an older page script reads that as a piece without speech.
   * Producer: glue (background, extension/src/speech-budget.ts). Consumer: glue (content.ts: the video note "limit", nothing more is sent that day).
   */
  limit?: "day";
}

/** v0.5: content script → background on the live port. One port = one listening session of one video. Disconnect = close at once, nothing more is sent. */
export type StreamUp =
  | { type: "open"; itemId: string; /** video time of the first audio */ t: number; /** seconds already streamed for this item */ spentSec?: number }
  | { type: "audio"; pcm: string; t: number }
  /** the video stopped but may go on: flush the last words, keep the turn */
  | { type: "pause"; t: number }
  /** over for good: finish the text, then close */
  | { type: "close"; t: number }
  /** keeps the service worker and its socket alive while nothing else is sent */
  | { type: "ping" };

/** v0.5: background → content script. */
export type StreamDown =
  /** the provider accepts audio; everything sent so far was kept */
  | { type: "ready" }
  | { type: "ack"; spentSec: number }
  /** sentence number `seg` as it reads now (the same seg again = more words; a higher seg = the one before is complete; "" = withdrawn). t: where it starts in the video. upTo: the text has come at most this far */
  | { type: "text"; seg: number; text: string; t: number; upTo: number }
  /** after `pause`: every word up to video second t was delivered; the session stays open */
  | { type: "settled"; t: number; spentSec: number }
  /** closed for good, in order. complete = the provider confirmed the whole text */
  | { type: "end"; why: "closed" | "budget" | "replaced" | "idle"; spentSec: number; complete: boolean }
  /** the session is gone without a clean end */
  | { type: "down"; reason: "unconfigured" | "consent" | "budget" | "failed"; spentSec: number };

/** How far the live analysis of a video has come. Shown by the UI as a progress strip + countdown. */
export interface VideoProgress {
  phase: "listening" | "transcribing" | "done" | "muted" | "unavailable";
  /** seconds of the video that have been transcribed so far */
  coveredSec: number;
  durationSec?: number;
  /** ms since epoch when the full analysis is expected (UI shows a countdown) */
  etaAt?: number;
  /**
   * ms since epoch when the next piece of text (and with it the next result) of this video is expected. Only while the phase is
   * "listening" or "transcribing"; missing = not known (older glue), or the video is done, muted or unavailable.
   * Producer: glue (extension/src/content.ts, rules in video-reason.ts `nextResultAt`). Consumer: ui (the countdown next to the ear).
   */
  nextAt?: number;
  /**
   * Why the speech of this video is not (or not yet) analysed. Missing = no reason known (older glue).
   * Producer: glue (extension/src/content.ts), from the scraper's `onAudioUnavailable(itemId, why)` and from the speech-to-text answers.
   * Consumer: ui (one short line in EVERY layout, see `ui` strings `video.<reason>`).
   */
  reason?: VideoUnavailableReason;
}

/**
 * Contra: why a video cannot be heard. All but "silent" come with phase "unavailable".
 *   browser    this browser cannot capture video audio (e.g. Safari 17)
 *   protected  this player does not let the extension hear it (captureStream threw: protected or cross-origin media)
 *   silent     the video has no audio track, or it ended without anything audible (then with phase "done")
 *   local      Local mode: speech is never sent to speech-to-text
 *   setup      this build has no speech-to-text endpoint
 *   failed     speech-to-text did not answer (two failed pieces in a row)
 *   embedded   the player sits in an iframe of another site; the content script cannot reach it
 *   limit      the day's ceiling for speech-to-text is used up (`SpeechBudget`); passes with the next local day.
 *              Producer: glue (content.ts, from a `TranscriptionResult` with `limit: "day"`). Consumer: ui (string `video.limit`).
 * A muted player is not a reason here: it has its own phase "muted" (and can be un-muted by the reader).
 */
export type VideoUnavailableReason = "browser" | "protected" | "silent" | "local" | "setup" | "failed" | "embedded" | "limit";

/** What the AI path gets asked to analyze. */
export type AnalysisInput =
  | { kind: "post"; item: FeedItem; lang?: string }
  | { kind: "transcript"; item: FeedItem; transcript: TranscriptChunk[]; lang?: string };
// Contra: `lang` = the language Contra speaks to this reader ("en", "de"; see contracts/locales.ts). Producer: glue (the background adds it
// to every `fedo/analyze` from the popup's Language choice). Consumer: ai (every text a MODEL writes for the reader is requested in this
// language: picture reasons, the chat analyzer's sentence; fixed sentences are still built for every language). Quotes are never translated.
// Every cache that stores model-written text must carry this value in its key. Missing = English.

export const SIGNAL_KEYS = [
  "political_content",
  "political_persuasion",
  "fear_framing",
  "anger_framing",
  "us_vs_them",
  "scapegoating",
  "urgency_language",
  "sensationalism",
  "conspiracy_framing",
  "factual_claim",
  "personal_attack",
  "dehumanizing_language",
  "engagement_bait",
  "commercial_persuasion",
  "possible_ai_slop",
  "synthetic_media",
] as const;

export type SignalKey = (typeof SIGNAL_KEYS)[number];

/**
 * Contra: signals that exist only for whole news articles (`FeedItem.kind === "article"`). They are NOT part of SIGNAL_KEYS / SignalKey
 * and travel in their own result field (`AnalysisResult.articleSignals`): everything that loops over SIGNAL_KEYS or indexes by SignalKey
 * (local engine, per-sentence questions, severity table, eval gold labels, "n of 14 techniques", dashboards) stays exactly as it is.
 *   one_sided_framing  Producer: ai, Cloud mode only, only when `item.textComplete === true`; an unmeasured model estimate.
 *                      Consumer: ui (ONE line worded as an estimate: no percentage, no bar, not part of the overall level).
 * Names, descriptions and the model question: ARTICLE_SIGNALS in contracts/signals.ts, other languages in contracts/locales.ts.
 */
export const ARTICLE_SIGNAL_KEYS = ["one_sided_framing"] as const;
export type ArticleSignalKey = (typeof ARTICLE_SIGNAL_KEYS)[number];
/** Producer: ai. Consumer: ui. `evidence` is optional and, when set, a verbatim quote from the article. */
export interface ArticleSignal {
  key: ArticleSignalKey;
  /** 0..1; the ui shows the line from 0.5 on and never prints the number */
  score: number;
  evidence?: string;
}

export interface Signal {
  key: SignalKey;
  /** probability / confidence, 0..1 */
  score: number;
  /** short quote or reason that triggered it (optional) */
  evidence?: string;
  /**
   * Contra round 2: WHERE the technique's words are, exactly, for the marks in the post text. Strongest first, at most 3.
   * `evidence` stays the readable quote for the panel (it may carry extra words, be cut, or be joined with "…"); a span never is.
   * Producer: ai (local engine: the matched cue words; cloud: the local spans, else the sentence a model rated; chat model: its
   * verified quote). Consumer: ui/marks (missing = old result: the ui falls back to `evidence` and never draws a filled mark from it).
   */
  spans?: TextSpan[];
}

/**
 * Contra round 2: which part of the item a span was found in. Only "text", "title" and "quoted" can be marked in the page;
 * the others tell the panel WHY nothing is marked ("shown in a picture", "said in the video").
 */
export type SpanField = "text" | "title" | "quoted" | "image" | "captions" | "spoken" | "alt";

/**
 * Contra round 2: an exact place in the item's own words. Producer: ai. Consumer: ui/marks.
 * Rules for producers: `quote` is a verbatim slice of the field as the analyzer got it: never translated, never cut with "…",
 * never re-joined, original letter case. No span for a hit without words (list structure, a context rule) and none from the
 * synthetic hashtag segment. The ui marks a span only when it finds exactly these words in the visible text; else it marks nothing.
 */
export interface TextSpan {
  quote: string;
  field: SpanField;
  /** phrase = exactly the words that carry the technique (a cue match, a model's short quote) · sentence = the technique is somewhere in this sentence */
  precision: "phrase" | "sentence";
  /** rules = a word list matched these words · model = an AI model pointed at them (an estimate) */
  provider: "rules" | "model";
  /** up to 16 characters directly before / after the quote in the field: picks the right place when the words occur twice */
  before?: string;
  after?: string;
  /** UTF-16 offsets in the field. A hint only: the page text can differ (cut post, shortened links) */
  start?: number;
  end?: number;
}

export type IntensityLevel = "none" | "low" | "medium" | "high";

/** All signals folded into one value: how heavily persuasion TECHNIQUES are used (not: how true / how bad). */
export interface OverallIntensity {
  level: IntensityLevel;
  /** 0..1 */
  score: number;
}

/** One moment in a video where a technique was detected in the spoken text ("00:04 Fear framing"). */
export interface TimelineEvent {
  /** seconds since the video started (from TranscriptChunk.t) */
  t: number;
  key: SignalKey;
  score: number;
  /** the spoken words that triggered it */
  evidence?: string;
}

/**
 * Contra (2026-12-10): one technique in ONE part of a post that carries a video. Producer: ai. Consumer: ui.
 * `evidence` is a verbatim quote from that part (never translated); `t` only for the two video parts.
 */
export interface VideoPostPart {
  key: SignalKey;
  /** 0..1, the score of the sentence that shows the technique most clearly in this part */
  score: number;
  evidence?: string;
  /** video parts only: seconds since the video started, of the sentence `evidence` quotes (the strongest one for this technique) */
  t?: number;
}

/**
 * Contra (2026-12-10): a post with a video, taken apart: which technique is in the post's OWN WORDS, which is SAID in the
 * video, which is WRITTEN in the video picture. Most video posts are a short text that comments on the video; the reader
 * wants to know whether the pressure comes from the text, from the video, or from both.
 * Each list: strongest first, at most 5, one entry per technique, never `political_content`, `possible_ai_slop` or
 * `synthetic_media` (a topic, a form signal and a picture estimate are not wording techniques).
 * A displayed technique (score >= 0.5) that no single sentence showed is placed by the `field` of its signal's first span
 * (text / title / quoted / alt → `text`, spoken / captions → `spoken`, image → `shown`; no span = in no list). Words read
 * from the video's poster frame (not the post's text or headline) are `shown`, without `t`.
 * `relation` is computed from the three lists alone (T = keys of `text`, V = keys of `spoken` and `shown`):
 *   none       T and V empty            text       only T has entries           video      only V has entries
 *   shared     T and V share a key      different  both have entries, no key in common
 * It compares WORDING only. It never says whether the text describes the video correctly, and never why someone wrote it.
 * Producer: ai (every analyzer, on `kind: "transcript"` results once at least one sentence of the video is final).
 * Consumer: ui (the section "Video and text" in Details, and the quiet control "Learn more" on a video that was heard).
 * Missing = not a video result, nothing of the video was read yet, or an older result.
 */
export interface VideoPostSummary {
  text: VideoPostPart[];
  spoken: VideoPostPart[];
  shown: VideoPostPart[];
  relation: "none" | "text" | "video" | "shared" | "different";
}

/**
 * Contra (2026-12-10): what a listened video SAYS, in a few short lines a model wrote from the words Contra heard. It grows while
 * the video plays and stays readable afterwards. Producer: ai, Cloud only (a cheap chat model; never the local engine, never the
 * mock). Consumer: ui (the section "In the video" in Details). Missing = Local mode, nothing heard yet, the model gave no usable
 * answer, or an older result. Every text is model-written from the transcript, the post's text and the text read in the picture:
 * it reports what is said ("The speaker says ..."), never whether it is true, never why someone says it, and it can be wrong;
 * the ui always shows it as an AI-written summary of what was heard. Plain text, never HTML; the ui escapes it.
 */
export interface VideoSummaryLine {
  /** seconds since the video started, of the first sentence this line covers */
  t: number;
  /** one short sentence in `VideoSummary.lang`, at most 160 characters */
  text: string;
}

/** Why ONE moment of the timeline was marked: one short model-written sentence about the WORDING of that moment. */
export interface VideoSummaryReason {
  /** the `TimelineEvent` this belongs to: same `key` and same `t` */
  key: SignalKey;
  t: number;
  /** what the quoted words do, at most 160 characters; never an intention, never a verdict on the speaker */
  why: string;
}

export interface VideoSummary {
  /** one sentence: what the video is about, as far as it was heard; at most 160 characters. Missing = not known yet */
  about?: string;
  /** oldest first; each line covers what was heard since the line before it. At most 40 */
  lines: VideoSummaryLine[];
  /** at most 12; a moment without an entry simply has no reason line */
  reasons?: VideoSummaryReason[];
  /** the language the texts were written in ("en", "de"; see contracts/locales.ts) */
  lang: string;
  /**
   * seconds since the video started up to which the lines cover what was heard (the end of the last sentence summarized).
   * Missing = not known (older result). The ui names the smaller of this and the heard time, so a summary that stopped early
   * (request budget, failed requests) never reads as covering the whole video.
   */
  upTo?: number;
}

export interface AnalysisResult {
  itemId: string;
  /** Overall level for a badge per post. Optional: older/partial results may not have it → UI must handle `undefined`. */
  overall?: OverallIntensity;
  /** Only signals that were evaluated. UI decides what to show based on score. */
  signals: Signal[];
  /** 1–2 neutral sentences for "Why am I seeing this?" (English) */
  explanation?: string;
  /** The same sentences per UI language ("en", "de", see contracts/locales.ts). Optional: older results only have `explanation`. */
  explanations?: Partial<Record<string, string>>;
  /** Videos only: detected techniques in chronological order. Grows while the video plays. Optional → UI must handle `undefined`. */
  timeline?: TimelineEvent[];
  /** true while a video is still being analyzed live (more results will follow) */
  partial?: boolean;
  /** Contra: videos only: where each technique is (the post's own words, said in the video, written in the video). See `VideoPostSummary`. Optional → UI must handle `undefined`. */
  videoPost?: VideoPostSummary;
  /** Contra: videos only, Cloud only: a short model-written account of what the video says, growing while it plays. See `VideoSummary`. Optional → UI must handle `undefined`. */
  videoSummary?: VideoSummary;
  /**
   * How much of the item the analysis could actually see. Missing = "full".
   * "text_only": media present but not analyzed · "insufficient": too little text for any verdict.
   * The UI must never show a clean "✓" for "insufficient".
   */
  coverage?: "full" | "text_only" | "insufficient";
  /** "local" = offline engine in ai/ ("mock" kept for older results). */
  source: "mock" | "local" | "jev" | "vision" | "combined";
  latencyMs: number;
  /** v0.3: what the item is ABOUT (not how it is worded). Strongest first, at most 3. Feeds the topic dashboard. */
  topics?: TopicScore[];
  /** v0.3: checkable factual claims found in the item (candidates for a fact-check on request). At most 3. */
  claims?: Claim[];
  /** v0.3: per-media verdict on signs of AI generation (the "AI-generated" banner). */
  media?: MediaVerdict[];
  /**
   * Contra: advertising seen in the item. Missing = none seen. Producer: ai/ads.ts (cue rules in every mode, two extra cloud questions).
   * Consumer: ui (chip on the post and in the panel: "Hidden advertising" clearly coloured, "Labelled advertising" quiet), dashboard count.
   */
  ad?: AdNotice;
  /**
   * Contra: what KIND of post this is (how it is written), never a verdict on it. Missing = no clear kind (shown as nothing).
   * Producer: ai/kind.ts (local rule cascade; cloud questions). Consumer: ui (one small chip in every layout).
   */
  postKind?: PostKindResult;
  /**
   * Contra: a scam-link or slop-link pattern in the item's wording and links. Missing = nothing found.
   * Producer: ai/links.ts (deterministic rules, no lookups); the glue computes the same verdict early for the pending state.
   * Consumer: ui ("block" = collapsed bar with one-click "Show", "hint" = slim hint above the post), dashboard count.
   */
  link?: LinkVerdict;
  /**
   * Contra: short posts only: the strongest technique BELOW the display line, when there is something concrete to show for it.
   * Rule (ai/weak.ts): item kind "post", at most 40 words, no technique at 0.5 or above, this one scored 0.35 to under 0.5 and has an `evidence` quote;
   * never a topic, never `synthetic_media`. Producer: ai. Consumer: ui (a quiet "Weak signal" line instead of only "No strong signals").
   * It never counts: not in `overall`, not in the stats, the buddy stays silent.
   */
  weakSignal?: Signal;
  /**
   * Contra: article-only signals (today: `one_sided_framing`). Only entries that were really asked; missing = not asked
   * (a post, Local mode, an article that was cut at the text cap). Never part of `signals`, never part of `overall`.
   * Producer: ai (one extra cloud question for `kind: "article"` with `textComplete`). Consumer: ui (one line, worded as an estimate).
   */
  articleSignals?: ArticleSignal[];
  /**
   * Contra round 2: the post follows a pattern of low-effort mass content. Missing = nothing found. Describes the FORM of the post,
   * never who wrote it and never the account. Producer: ai/slop.ts (local rules EN + DE in every mode; the cloud answer can add to it;
   * the glue adds the session's repeat count through `applySeen`). Consumer: ui (a label on the post, reasons in words, never a
   * percentage; the reader's setting off / label / collapse decides what happens), dashboard count.
   */
  slop?: SlopNotice;
  /**
   * Contra: the context row: the situation the post refers to or what it asks the reader to do (an election, a call for donations, ...).
   * Missing = no situation clearly leads, Local mode, a fallback, a transcript, a draft or marked text. Never part of `signals` or `overall`.
   * Producer: ai/situation.ts. Consumer: ui (Details only, worded as an estimate), dashboard count.
   */
  situation?: PostSituationResult;
  /**
   * Contra: the categories of the reader's content filter this item matches, whatever the reader has switched on.
   * Missing = none (or a draft, marked text, an older result). Never part of `signals` or `overall`, never shown as a finding.
   * Producer: ai/content-filter.ts through ai/enrich.ts (every analyzer); ai/jev.ts brings the two model-backed categories.
   * The glue computes the rules part early for the pending state. Consumer: ui (the cover, only for switched-on categories), log.
   */
  filter?: FilterHit[];
}

// ── Contra: advertising, kind of post, link patterns ─────────────────────────────────────

/**
 * Advertising seen in an item. Describes the ITEM, never a person's intent. Producer: ai/ads.ts. Consumer: ui.
 *   labelled  the platform/site or the author marks it as advertising (a fact about the item)
 *   hidden    it promotes something AND looks like a personal recommendation or editorial text AND no advertising label was found
 *   open      a plain sales pitch by the seller
 */
export interface AdNotice {
  kind: "labelled" | "hidden" | "open";
  /** kind "labelled" only: who marked it */
  by?: "platform" | "author";
  /** kind "hidden" only: what was found. personal_recommendation = a first-person tip with a personal code / shop link · paid_links = links marked rel="sponsored" in an article */
  pattern?: "personal_recommendation" | "paid_links";
  /** verbatim words from the item: the label ("#ad", "Advertorial") or the commercial tie ("Use my code GLOW20"). Never translated. */
  evidence?: string;
  /**
   * "rules" = cue lists and platform labels · "model" = only the cloud questions found it (unmeasured). For "model" the ui words the
   * finding as an AI model's estimate (strings `ad.hidden.model`, `ad.labelled.model`) and there may be no `evidence`.
   */
  provider?: "rules" | "model";
}

/** Closed set of post kinds. Names per language: `postKindLabel()` in contracts/locales.ts. A personal update gets NO kind. */
export const POST_KINDS = ["opinion", "claim", "news", "advertising", "question", "humour"] as const;
export type PostKind = (typeof POST_KINDS)[number];
/** Producer: ai/kind.ts. Consumer: ui chip. Only set when one kind clearly wins. */
export interface PostKindResult {
  key: PostKind;
  /** 0..1 */
  score: number;
  provider: "rules" | "model";
}

/**
 * Contra: the context row. Closed set of situations a post stands in, or of what it asks the reader to do. A KIND of
 * context only: never a named event, never a side, never an intention. Names per language: `situationLabel()` in contracts/locales.ts.
 */
export const POST_SITUATIONS = ["election", "fundraising", "civic_action", "legal_case"] as const;
export type PostSituation = (typeof POST_SITUATIONS)[number];
/** Producer: ai/situation.ts (Cloud mode only, only when one answer clearly leads). Consumer: ui (one line in Details, worded as an estimate), dashboard count. */
export interface PostSituationResult {
  key: PostSituation;
  /** 0..1, the model's answer after the provider's sharpening. Not calibrated. */
  score: number;
}

/**
 * The patterns a link verdict can name. Closed set, worded by the ui (strings `block.r.<key>`), never shown as a verdict on an account.
 * Scam: wallet_connect … defanged_link. Slop: link_elsewhere, affiliate_link, comment_to_get, bait_with_link
 * (bait_with_link = the post asks for likes, replies or follows AND carries a link; set only for kind "slop").
 */
export type LinkReason =
  | "wallet_connect" | "seed_phrase" | "send_to_receive" | "reward" | "invest_pitch" | "earnings_claim" | "recovery_contact"
  | "dm_ask" | "invite_link" | "off_platform_contact" | "shortened_link" | "lookalike_domain" | "userinfo_trick"
  | "obfuscated_words" | "defanged_link" | "link_elsewhere" | "affiliate_link" | "comment_to_get" | "bait_with_link";

/**
 * A pattern in the post's wording and link. Wording rule: "possible", describe the pattern, never the account; no percentage (unmeasured rule score).
 * Producer: ai/links.ts `linkVerdictOf()`. Consumer: ui.
 */
export interface LinkVerdict {
  /** "block" = collapse the post to one bar (one click shows it) · "hint" = slim hint above the post, nothing hidden */
  action: "block" | "hint";
  /** "scam" = possible scam link · "slop" = AI-slop post that pushes a link */
  kind: "scam" | "slop";
  /** strongest first, at least 1 (the producer returns no verdict without a nameable reason), at most 4 */
  reasons: LinkReason[];
  /** the domain shown to the reader ("bit.ly"), when a link rule fired */
  domain?: string;
  provider: "rules" | "model";
}

// ── Contra round 2: low-effort mass content ("slop") ────────────────────────────────────

/**
 * The patterns a slop notice can name. Closed set, worded by the ui (strings `slop.r.<key>`). Each describes the post's form.
 *   chatbot_wording  words a chatbot says to its user, pasted along ("As an AI language model", "Certainly! Here's a tweet about …")
 *   stock_phrase     filler that fits any topic ("in today's fast-paced world", "auf das nächste Level")
 *   stock_hook       a growth-post opener or closer ("Most people don't know this", "Lass das mal sacken")
 *   list_scaffold    three or more emoji / number bullets, or a run of one-line paragraphs
 *   cadence          "It's not about X. It's about Y." · "No X. No Y. Just Z."
 *   generic_reply    praise that fits under any post, with a generic closing question
 *   repeated_text    almost the same text was seen several times in this browser session (a count, see `repeats`)
 *   picture_filler   a picture with signs of AI generation (an estimate or a label) and a filler caption
 *   bait_with_link   the post asks for likes, replies or follows and carries a link
 */
export type SlopReason =
  | "chatbot_wording" | "stock_phrase" | "stock_hook" | "list_scaffold" | "cadence" | "generic_reply"
  | "repeated_text" | "picture_filler" | "bait_with_link";

/** How often almost the same text was seen in this browser session. Counted in the browser only, never sent anywhere. */
export interface SeenCount {
  /** different posts with this text, this one included */
  texts: number;
  /** different accounts among them */
  accounts: number;
}

/**
 * Producer: ai/slop.ts `slopNoticeOf()`; `applySeen()` rebuilds it when the repeat count is known. Consumer: ui.
 * Wording rule: a pattern match on the form of the post; it can be wrong; nothing about the author; no percentage.
 */
export interface SlopNotice {
  /** the most the rules allow: "label" = a label on the post · "collapse" = may be covered when the reader chose "collapse" (today: only a slop post that pushes a link) */
  level: "label" | "collapse";
  /**
   * true ONLY with separate evidence that AI was involved: chatbot wording in the text, or the platform's own AI label.
   * A model's picture estimate never sets it. The ui says "AI" in the label only when this is true.
   */
  ai: boolean;
  /** strongest first, at least 1, at most 3 */
  reasons: SlopReason[];
  /** verbatim words from the item (cut from the raw text, never from a cleaned copy), at most 3, shown as quotes next to the reasons */
  quotes?: string[];
  /** set together with the reason "repeated_text" */
  repeats?: SeenCount;
  /** "rules" = word and form rules · "model" = only the cloud question found it (worded as an estimate) */
  provider: "rules" | "model";
}

// ── Contra: single-picture check (tools page, pictures fetched as bytes in the page) ────

/** What a file says about its own origin. "the file says", never verified (no signature check). */
export type OriginClaim = "ai_generated" | "ai_edited" | "capture" | "screen_capture" | "present";
export interface OriginFinding {
  /** who says so: content credentials (C2PA block) · IPTC/XMP metadata · settings an AI image tool wrote into the file */
  source: "c2pa" | "iptc" | "generator";
  claim: OriginClaim;
  /** tool named in the file, if any ("Midjourney", "ComfyUI", "Stable Diffusion web UI") */
  tool?: string;
}
/** Producer: ai/provenance.ts `readOrigin(bytes)`. Consumer: ui tools page (origin line). */
export interface OriginReport {
  format: "jpeg" | "png" | "webp" | "other";
  /** any EXIF/XMP/text/C2PA block at all; false = pixels only (typical for screenshots and social-media copies) */
  hasMetadata: boolean;
  findings: OriginFinding[];
}

/** Producer: ui tools page, glue (pictures of the page). Consumer: ai `MediaChecker.checkPicture`. JSON-serializable. */
export interface PictureCheckRequest {
  /**
   * what the model looks at: `data:image/jpeg|png|webp;base64,…`, reduced in the page (longest edge ≤ 1024 px, on the tools page and for
   * pictures of a page; never upscaled). Fallback, pictures of a "web" page only: the picture's own `https://…` address (at most 2,000 characters) when
   * the page script could not read the bytes (the picture host sends no CORS header); the picture model then loads it by address, as before Contra.
   * For a check the reader started (`explain`) the address fallback is allowed for a picture of ANY page, also a feed: the reader asked about this one picture.
   */
  preview?: string;
  /** tools page only: base64 of the ORIGINAL file bytes (no `data:` prefix, file ≤ 10 MB) for the origin reader; a reduced copy carries no origin data */
  original?: string;
  /** the reader's language for `signs` ("en", "de") */
  lang?: string;
  /** pictures of a page: which media entry of which item this is; `mediaIndex` is echoed into `verdict.mediaIndex` */
  itemId?: string;
  mediaIndex?: number;
  /**
   * Feeds only: this picture already has ONE estimate from the look with its post (`MediaVerdict.recheck`); ask the confirm look (a
   * stricter instruction; on an OpenAI endpoint a stronger model of the same provider). Missing = the single strict look, as before.
   * Producer: glue (content.ts, passed on by background.ts only together with `itemId`). Consumer: ai `MediaChecker.checkPicture`.
   */
  confirm?: true;
  /** A check the READER started ("Check for AI" on a picture, the tools page): the answer carries `PictureCheck.answer`. Never set by an automatic path. Producer: glue, ui tools page. Consumer: background, ai. */
  explain?: true;
  /** with `explain`: what the post that owns the picture already says. Unchecked input for ai (`cleanEvidence`). */
  evidence?: PictureEvidence[];
  /** with `explain`: the `Date.now()` value at which the reader's countdown ends; the looks get the time that is left. Missing = 10 s from arrival. */
  deadlineAt?: number;
}

/**
 * Result of a single-picture check. Three honest states, never a percentage:
 *   a stated fact     `origin` (the file says) — or a platform label, which only feed items have
 *   an estimate       `estimate` "signs" / "no_signs" (a model looked; it can be wrong both ways)
 *   not checked       `estimate` "cannot_tell" (the model could not judge this picture) or "not_checked" (+ `why`)
 * Producer: ai (`MediaChecker.checkPicture`), the glue adds `why` "off" / "feature-off". Consumer: ui tools page; the glue merges `verdict` into `AnalysisResult.media`.
 */
export interface PictureCheck {
  estimate: "signs" | "no_signs" | "cannot_tell" | "not_checked";
  /** estimate "not_checked" only. needs-cloud = Local mode · setup = no picture model in this build · bad-file = not a JPEG/PNG/WebP data URL · no-answer = timeout or unusable answer */
  why?: "off" | "feature-off" | "needs-cloud" | "setup" | "bad-file" | "no-answer";
  /** estimate "signs" only: concrete, locatable signs in the reader's language, at most 2 */
  signs?: { where: string; what: string }[];
  /** what the model says the picture is; "screenshot" and "meme" get their own hint */
  kind?: "photo" | "screenshot" | "meme" | "illustration" | "render" | "chart" | "document" | "other";
  /** a visible watermark or label in the picture that names its origin ("Sora", "AI-generated"); read by the model */
  mark?: string;
  /** what the file itself says; only when `original` bytes were sent */
  origin?: OriginReport;
  /** only for a request with `explain`: the three-outcome answer. `estimate`, `why`, `verdict` are still filled for older readers ("limit" and "timeout" arrive there as "no-answer"). */
  answer?: PictureAnswer;
  /** the model's estimate as a MediaVerdict (provider "vision"; label "unknown" when nothing was estimated), ready to merge into `AnalysisResult.media` */
  verdict: MediaVerdict;
}

/** Something someone can point at that says this picture is AI-made. Producer: glue (ai/picture-verdict.ts `postEvidence`, from the post that owns the picture) and ai (a generator's mark that TWO looks read in the picture, the file's own origin data). Consumer: ai `decideOutcome`, ui (Details). */
export interface PictureEvidence {
  /** platform = the platform's own AI label on the post · author | community-note | caption | page-label | visible-mark = as `MediaSaid.by` · file-c2pa | file-iptc | file-tool = the file's own origin data says AI-generated (tools page; read, not verified) */
  by: "platform" | MediaSaid["by"] | "file-c2pa" | "file-iptc" | "file-tool";
  /** the words: the hashtag or sentence, the mark ("Grok"), the tool named in the file. At most 160 characters. Missing for "platform", "file-c2pa", "file-iptc". */
  quote?: string;
}
/** What ONE model look at the picture reported. */
export interface PictureLook {
  /** describe = the look that also reads text and describes (ai/vision.ts `handPrompt`) · defects = `confirmPrompt` on the picture model · inventory = `inventoryPrompt` (only after a measurement) */
  look: "describe" | "defects" | "inventory";
  /** signs = it named at least one concrete flaw that counts · none = it looked and named none · cannot_tell = it does not judge this picture by looks · no_answer = an error, or not in time */
  result: "signs" | "none" | "cannot_tell" | "no_answer";
  /** result "signs" only, at most 2, in the reader's language; `where` is missing when the look names no place (the describing look) */
  signs?: { where?: string; what: string }[];
  /** a flaw this look named on a drawing or 3D graphic: shown, NEVER counted (no human-made drawing or render is in the measured set). At most 90 characters. */
  noted?: string;
  /** a known generator's mark this look read in the picture (ai `readMark`). Evidence only when two looks read the same mark. */
  mark?: string;
}
/**
 * The answer of a check the READER started on one picture. Never "real".
 *   yes          `evidence` holds something someone can point at
 *   probably     no evidence, and a look named a flaw that counts, or exactly one look read a generator's mark (an estimate)
 *   cannot_tell  a model looked and nothing counted: this is NOT "real"
 *   not_checked  nobody looked and there is no evidence (`why`)
 * Producer: ai `createPictureAnswerer`; in Local mode the glue, from evidence alone (`localAnswer`). Consumer: ui (the pill on the picture, its Details card, the tools page).
 */
export interface PictureAnswer {
  outcome: "yes" | "probably" | "cannot_tell" | "not_checked";
  /** outcome "not_checked" only. limit = refused by the per-minute bucket · timeout = no look answered before the deadline · page-limit = the page's own ceiling of reader-started checks (glue only) */
  why?: NonNullable<PictureCheck["why"]> | "limit" | "timeout" | "page-limit";
  evidence: PictureEvidence[];
  looks: PictureLook[];
  /** one neutral sentence by the model; people are described, never named from their looks. At most 160 characters. */
  description?: string;
  kind?: PictureCheck["kind"];
  /** text read in the picture, at most 300 characters */
  text?: string;
  /** what the shipped rule did on the measured set (eval/pictures), for two sentences of the card: of `ai` AI-made pictures `aiCannotTell` got "cannot_tell"; of `real` ordinary and `hard` unusual real photos `realProbably` / `hardProbably` got "probably". Missing = no numbers for this rule. */
  test?: { ai: number; aiCannotTell: number; real: number; realProbably: number; hard: number; hardProbably: number };
}

/**
 * One picture of an item, fetched and reduced in the page so no provider has to download it from the site.
 * Producer: scraper (`sink.onPicture`). Consumer: glue (→ `fedo/checkPicture`).
 */
export interface PictureBytes {
  itemId: string;
  /** index into `FeedItem.media` */
  mediaIndex: number;
  /**
   * `data:image/jpeg;base64,…`, longest edge ≤ 1024 px. Fallback (platform "web" only, never on a host with a news-site adapter): the picture's
   * own `https://…` address when its bytes could not be read in the page. The glue passes either form on as `PictureCheckRequest.preview`.
   */
  image: string;
}

// ── v0.3: topics ─────────────────────────────────────────────────────────────────────

export const TOPIC_KEYS = [
  "politics",
  "migration",
  "climate",
  "economy",
  "health",
  "conflict",
  "tech_ai",
  "crypto_finance",
  "science",
  "society",
  "sports",
  "entertainment",
  "lifestyle",
  "other",
] as const;
export type TopicKey = (typeof TOPIC_KEYS)[number];

export interface TopicScore {
  key: TopicKey;
  /** 0..1 */
  score: number;
}

// ── v0.3: claims and fact-checking ───────────────────────────────────────────────────

/** A checkable statement of fact inside an item. Always a verbatim quote from the item. */
export interface Claim {
  /** stable within the item: `${itemId}#${n}` */
  id: string;
  text: string;
  /** how check-worthy the sentence is, 0..1 */
  score: number;
}

export interface FactCheckRequest {
  /** the claim, verbatim (from `Claim.text` or the user's selection) */
  claim: string;
  /** surrounding text (the post / paragraph), helps disambiguate; never more than ~1,000 chars */
  context?: string;
  /** where the claim was seen (post URL or page URL) */
  url?: string;
  /** language hint ("de", "en"); the answer `summary` is written in this language */
  lang?: string;
}

/**
 * Result of a web-grounded check. Wording rule: this says whether the SOURCES FOUND support the claim,
 * never that a person lies. "unverifiable" is a valid, honest answer (no sources, timeout, offline).
 */
export interface FactCheckResult {
  claim: string;
  verdict: "supported" | "unsupported" | "disputed" | "unverifiable";
  /** confidence in the verdict, 0..1 (uncalibrated until eval/ calibrates it → see `calibrated`) */
  confidence: number;
  calibrated?: boolean;
  /** 1–3 neutral sentences, in the requested language */
  summary: string;
  /** only URLs returned by the search backend, never URLs written by the model */
  sources: { title: string; url: string; publisher?: string }[];
  checkedAt: number;
  latencyMs: number;
  /** "web" = real check · "offline" = local mode / no key · "timeout" = 15 s budget exceeded · "error" */
  status: "web" | "offline" | "timeout" | "error";
  model?: string;
}

// ── v0.3: AI-generated media ─────────────────────────────────────────────────────────

/** Signs of AI generation for ONE picture or video of an item. Wording rule: "signs of", never "fake". */
export interface MediaVerdict {
  /** index into `FeedItem.media` */
  mediaIndex: number;
  type: "image" | "video" | "gif";
  /** 0..1, capped below 1 unless provider is "platform-label" or "c2pa" */
  aiScore: number;
  label: "likely_ai" | "possible_ai" | "no_signs" | "unknown";
  /** one short visible reason ("malformed hands", "platform label: AI info") */
  reason?: string;
  /** who said so, strongest evidence first: the platform itself > content credentials > a detector > a vision model */
  provider: "platform-label" | "c2pa" | "detector" | "vision";
  /**
   * Contra round 2: someone we can name SAYS this media is AI-made: neither a platform fact nor our estimate. When set, the verdict is
   * tier "said" (see `mediaTier`). Such a verdict carries `label: "unknown"`, `aiScore: 0`, `provider: "vision"` on purpose: code that
   * does not know this field shows nothing for it instead of a wrong claim.
   * Producer: ai/stated.ts (the post's own words, hashtags, alt text; a Community Note) and ai/vision.ts (a known generator mark the
   * picture model read in the picture). Consumer: ui (badge "AI · stated", the card names who says it and quotes them).
   */
  said?: MediaSaid;
  /**
   * Contra round 2, estimates only: how many independent checks saw signs (the feed look, the strict single-picture look, the detector).
   * Missing = 1. The ui draws an estimate BADGE on the picture only for 2; one check alone is a quiet line in the panel.
   * Producer: ai/media-check.ts and `mergeVerdicts` (ai/media-rank.ts). Consumer: ui.
   */
  looks?: 1 | 2;
  /**
   * Contra round 2, only with `looks: 2`: who the SECOND check was. `provider` stays the first check. Both "vision" = two looks by AI
   * models of ONE provider: the same model asked twice, or a cheaper and a stronger one (not two independent tools: the ui says so);
   * "detector" beside "vision" = two different tools.
   * Missing = unknown: the ui uses the weaker wording (two looks by models of the same provider). Producer: ai/media-check.ts, `mergeVerdicts`.
   */
  second?: MediaVerdict["provider"];
  /**
   * One-look estimates only (`looks: 1`): a photo-like picture (type "image", the look's kind "photo" or none) that is worth the confirm
   * look (`PictureCheckRequest.confirm`). Missing = not worth it: a screenshot, meme, drawing, render, chart, document or video still.
   * Producer: ai/media-check.ts `buildMediaVerdicts`; `mergeVerdicts` drops it when a second check agreed. Consumer: glue
   * (extension/src/picture-gate.ts through content.ts). The ui ignores it.
   */
  recheck?: true;
}

/** Contra round 2: who says a picture or video is AI-made, with their words. Never translated. */
export interface MediaSaid {
  /**
   * author = the post itself (caption, hashtag, alt text) · community-note = a Community Note shown with the post ·
   * visible-mark = a generator's mark in the picture, read by the picture model (the ui shows a badge for it only behind the reader's
   * experimental switch) · page-label = an AI label read from the page next to the post, not confirmed to be the platform's own
   * (`PlatformLabels.aiLabelText`) · caption = the caption or alt text of THIS picture on a news page
   */
  by: "author" | "community-note" | "visible-mark" | "page-label" | "caption";
  /** the words: the hashtag, the sentence, the note's sentence, the mark ("Grok"). At most 160 characters. */
  quote: string;
}

/**
 * Contra round 2: the five things a media verdict can mean to the reader, in ONE place for ai, glue and ui.
 *   fact       the platform (or signed origin data) labels it        said      someone we can name says so (`said`)
 *   estimate   a model or detector sees signs                        none      a model looked and found no signs
 *   unchecked  nobody looked, or the answer was unusable
 * A higher rank is never replaced by a lower one (a later "no signs" from four small video stills must not erase "the author says: AI").
 */
export type MediaTier = "fact" | "said" | "estimate" | "none" | "unchecked";
export const MEDIA_TIER_RANK: Record<MediaTier, number> = { fact: 4, said: 3, estimate: 2, none: 1, unchecked: 0 };
export function mediaTier(v: Pick<MediaVerdict, "label" | "provider" | "said">): MediaTier {
  if (v.provider === "platform-label" || v.provider === "c2pa") return v.label === "likely_ai" ? "fact" : "unchecked";
  if (v.said && typeof v.said.quote === "string" && v.said.quote.trim()) return "said";
  if (v.provider !== "detector" && v.provider !== "vision") return "unchecked";
  return v.label === "likely_ai" || v.label === "possible_ai" ? "estimate" : v.label === "no_signs" ? "none" : "unchecked";
}

/**
 * Contra round 2: how many paid picture requests this browser made today. Kept by the background in chrome.storage.local under
 * `PICTURE_BUDGET_KEY`; the popup reads the key directly ("Pictures checked today: 37 of 600"). Producer: glue. Consumer: popup.
 */
export const PICTURE_BUDGET_KEY = "fedo.pictures.day";
export interface PictureBudget {
  /** local calendar day, "2026-12-08" */
  day: string;
  /**
   * pictures sent to a picture model or detector on that day by every AUTOMATIC path (with the post, single picture, video stills,
   * detector). A check the reader starts by hand on the tools page is not counted and not refused by the day ceiling.
   */
  used: number;
  /** the ceiling per day; requests beyond it are not sent and the picture stays "not checked" */
  limit: number;
}

/**
 * Contra: how many seconds of video sound this browser sent to paid speech-to-text today. Kept by the background in chrome.storage.local
 * under `SPEECH_BUDGET_KEY`; the popup reads the key directly ("Video speech heard today: 12 of 60 min").
 * Producer: glue (background, extension/src/speech-budget.ts). Consumer: popup.
 */
export const SPEECH_BUDGET_KEY = "fedo.speech.day";
export interface SpeechBudget {
  /** local calendar day, "2026-12-09" */
  day: string;
  /**
   * seconds of audio sent to speech-to-text on that day: the pieces of playing videos and the final pass over a whole listening session.
   * Once a piece no longer fits, the rest of the day (shorter than that piece) is written off, so `usedSec === limitSec` means: nothing
   * more is sent until the next local day.
   */
  usedSec: number;
  /** the ceiling per day in seconds; audio beyond it is not sent and the video note says "limit" */
  limitSec: number;
}

/**
 * Contra round 2: the default of the reader's switch "AI? badge on pictures (experimental)" (`UiPrefs.aiEstimateBadge`, stored under
 * `UI_PREFS_KEY`). ONE constant for both readers of the switch: the ui (draws the badge) and the glue (orders the second look).
 * A stored value that is not a boolean counts as this default. Flipped only by the orchestrator after the picture measurement.
 */
export const ESTIMATE_BADGE_DEFAULT: boolean = false;

/** A few still frames of a playing video (JPEG data URLs), captured in the page. */
export interface VideoFrames {
  itemId: string;
  mediaIndex: number;
  /** data:image/jpeg;base64,… — small (≤ 512 px for the AI-media check, ≤ 640 px for reading text), at most 4 */
  frames: string[];
  /** video time (s) of each frame */
  t: number[];
}

/** v0.4: text that was visible in a video frame, with the video time (s) of that frame. */
export interface ScreenText {
  t: number;
  text: string;
}

/** What the UI renders for one item. `progress` is only set for videos that are being listened to. */
export type OverlayState =
  // Contra: `link` on a pending item = the scam-link verdict the glue computed from the item alone (ai/links.ts is pure and instant),
  // so the ui can collapse a post BEFORE the cloud answer arrives. Producer: glue. Consumer: ui. Once done, `result.link` is used.
  // Contra round 2: `meta` = what the scraper knows about the item (author, link, start of the text), so the ui does not have to guess
  // it from the page's markup (logged-out X has no test ids). Producer: glue, on every state. Consumer: ui (panel header, log entry).
  // Contra: `filter` on a pending item = the content-filter categories the glue found in the item alone (ai/content-filter.ts `localFilterHits`, instant), so the ui can cover a post BEFORE the analysis is back. Once done, `result.filter` is used.
  | { status: "pending"; progress?: VideoProgress; link?: LinkVerdict; filter?: FilterHit[]; meta?: ItemMeta }
  | { status: "done"; result: AnalysisResult; progress?: VideoProgress; meta?: ItemMeta }
  | { status: "error"; message: string };

/** Contra round 2: the few item facts the ui shows. All optional; missing = the ui reads the page as before. */
export interface ItemMeta {
  handle?: string;
  displayName?: string;
  /** the item's own link (https) */
  url?: string;
  /** the first 160 characters of the item's text, whitespace collapsed */
  text?: string;
}

export interface Settings {
  enabled: boolean;
  /** signals below this score are hidden by the UI */
  minScore: number;
  /** "local": nothing leaves the browser. "cloud": Jev (falls back to local if not configured). */
  mode?: "local" | "cloud";
  /** Dim (never hide) posts with overall level "high". */
  calmMode?: boolean;
  /** v0.3 feature switches. Missing keys = DEFAULT_FEATURES. */
  features?: Partial<FeatureFlags>;
}

/** v0.3: everything new is opt-in, so the existing X/TikTok flow never changes unless switched on. */
export interface FeatureFlags {
  /** "Check this claim" button + context menu */
  factCheck: boolean;
  /** AI-generated banner on pictures and videos */
  mediaCheck: boolean;
  reddit: boolean;
  /** experimental: Facebook's DOM is obfuscated */
  facebook: boolean;
  /** experimental: Instagram's DOM is obfuscated */
  instagram: boolean;
  /** "Check this page" for any website (only on click, never automatic) */
  webPages: boolean;
  /**
   * Contra: run by itself on the built-in list of news sites (scraper/platforms/news-hosts.json; today www.thesun.co.uk).
   * Producer: popup settings switch. Consumer: glue (`desired()` in content.ts starts the "web" scraper there without a click).
   * Optional so older code that builds a full FeatureFlags object keeps compiling; DEFAULT_FEATURES sets it, so `featuresOf()` always
   * returns a boolean. Read it as `featuresOf(settings).newsSites !== false`.
   */
  newsSites?: boolean;
  /** apply ai/calibration.json to the displayed percentages */
  calibration: boolean;
}

export const DEFAULT_FEATURES: FeatureFlags = {
  factCheck: true,
  mediaCheck: true,
  reddit: true,
  facebook: false,
  instagram: false,
  webPages: true,
  newsSites: true,
  calibration: false,
};

export function featuresOf(settings: Pick<Settings, "features">): FeatureFlags {
  return { ...DEFAULT_FEATURES, ...settings.features };
}

export const DEFAULT_SETTINGS: Settings = { enabled: true, minScore: 0.5, mode: "local", calmMode: false };

// ── Feed statistics ("Feed Diet") ─────────────────────────────────────────────────────
// The background keeps one compact record per analyzed item (deduplicated by item id) and
// aggregates them on request. Only the popup dashboard reads this. Records never leave the browser.

/** One analyzed item, reduced to what the dashboard needs. Stored in chrome.storage.local. */
export interface ExposureRecord {
  itemId: string;
  platform: Platform;
  /** author handle, used for "top sources" */
  author: string;
  /** ms since epoch, when the item was first analyzed in this browser */
  t: number;
  level: IntensityLevel;
  /** overall score 0..1 */
  score: number;
  /** signal keys with score >= 0.5 */
  signals: SignalKey[];
  source: AnalysisResult["source"];
  /** v0.3: topics with score >= 0.5 */
  topics?: TopicKey[];
}

/**
 * v0.3: one calendar month of feed exposure, aggregated (the raw records are capped and cannot cover months).
 * Kept in chrome.storage.local, one object per month, a few hundred bytes each.
 */
export interface TopicMonth {
  /** "2026-12" */
  month: string;
  /** items analyzed that month (deduplicated by item id within the month, best effort) */
  total: number;
  /** items that were medium or high */
  flagged: number;
  byTopic: Partial<Record<TopicKey, { items: number; flagged: number }>>;
  byPlatform: Partial<Record<Platform, number>>;
  /** items where the signal fired, per signal key */
  bySignal: Partial<Record<SignalKey, number>>;
  /** items with AI-generation signs (label likely_ai / possible_ai) */
  aiMedia: number;
}

export type StatsWindow = "session" | "today" | "7d" | "all";

export interface FeedStats {
  window: StatsWindow;
  /** ms since epoch: start of the window that was actually applied */
  since: number;
  /** items analyzed in the window (deduplicated) */
  total: number;
  byLevel: Record<IntensityLevel, number>;
  /** items where the signal fired (>= 0.5), per signal key */
  bySignal: Partial<Record<SignalKey, number>>;
  /** items where at least one signal of the group fired */
  byGroup: Record<"political" | "rhetoric" | "credibility" | "synthetic", number>;
  byPlatform: Partial<Record<Platform, number>>;
  /** authors ranked by medium+high items, then by total items */
  topSources: { author: string; platform: Platform; items: number; flagged: number; topSignal?: SignalKey }[];
  /** share of items that were medium or high, 0..1 */
  flaggedShare: number;
}

// ── Contra: shared DOM markers, live page status, live overlay options ───────────────────

/**
 * Attributes the content script writes on PAGE elements. Internal names (they keep the old prefix on purpose).
 *   id         on a post's anchor element, value = item id. Producer: scraper (emitPost) and ui (mount). Consumer: scraper/video.ts, ui.
 *   part       on every element whose text belongs to an item (headline, standfirst, body paragraphs, figures of an article), value = item id.
 *              Producer: scraper/platforms/web.ts. Consumer: ui/mark.ts (finds and marks the quoted phrases there instead of only inside the anchor).
 *              Contra round 2: also on an X post's OWN text block (never on the quoted post's), set by scraper/platforms/x.ts on both
 *              data paths. With it the marks search only the post's words, not names, counters or the quoted post. These `data-fedo-*`
 *              attributes are the ONLY thing Contra writes inside a post; no element is ever added to it.
 *              Also on the headline and lead element of a news teaser card (`web:c…`), so cards get marks too.
 *   at         on a text root (an element with `part`) of a web item, value = the UTF-16 offset in `FeedItem.text` at which this
 *              element's words begin. Producer: scraper/platforms/web.ts (headline, kicker of an article, standfirst / lead, body
 *              paragraphs that are in the text). Consumer: ui/marks.ts: a span of field "text" that carries `start` is only looked
 *              for in the root its offset lies in, so a rated word of the kicker is never marked on the same word in the headline.
 *              No root of an item carries it (an X post: one text block) = no narrowing.
 *   media      on the `<img>`/`<video>` element of media entry i, value = `${itemId}#${i}`. Producer: scraper. Consumer: ui/media-banner.ts (pill position).
 *   root       on an element whose videos belong to an item although they are outside its anchor (article body), value = item id.
 *              Producer: scraper (adoptVideoRoot). Consumer: scraper/video.ts, scraper/platforms/media.ts.
 *   collapsed  on a post's anchor while it is covered (possible scam link; slop with a link push when the reader chose "cover"; the reader's content filter).
 *              Producer and consumer: ui. Contra round 2: a marker only; NO page-level CSS rule hangs on it any more (the post is
 *              covered by a box in the page layer and keeps its size).
 */
export const DOM_MARKS = {
  id: "data-fedo-id",
  part: "data-fedo-part",
  at: "data-fedo-at",
  media: "data-fedo-media",
  root: "data-fedo-root",
  collapsed: "data-fedo-collapsed",
} as const;

/** What the overlay knows about THIS page. Producer: ui (`OverlayRenderer.counts`). Consumer: glue (→ `fedo/pageStatus`) → popup live line. */
export interface PageCounts {
  /** items with a finished result */
  analysed: number;
  /** of those: at least one technique at or above the reader's threshold (the same rule as the popup totals) */
  withSignals: number;
  /** items still being analysed */
  pending: number;
  /** posts covered right now: a possible scam link, a slop link push, or the reader's content filter */
  hidden?: number;
  /** of `hidden`: posts covered by the reader's own content filter right now. Producer: ui. Consumer: popup (one quiet line). */
  filtered?: number;
}

/** Answer to the tab message `fedo/pageStatus`. Producer: glue (content script). Consumer: popup. */
export interface PageStatus extends PageCounts {
  /** which scraper runs on this page; null = Contra is not active here */
  platform: Platform | null;
  /** true on a built-in news site where Contra runs without a click (feature `newsSites`) */
  auto?: boolean;
  /**
   * Contra: the last run of "Check this page" on this page. Missing = no run on this page (another page of the same site, a run
   * that was dropped with the page's posts, or an older content script).
   * Producer: glue (extension/src/page-check.ts, wired in content.ts). Consumer: popup (countdown while running, then the result).
   */
  check?: PageCheck;
}

/**
 * Contra: one run of "Check this page". It covers a set of posts / cards fixed at the click (on and near the screen, capped), has a hard
 * deadline and never extends itself. Times are ms since epoch of the page's clock (the popup runs on the same machine).
 * Producer: glue. Consumer: popup.
 */
export interface PageCheck {
  /** the click */
  startedAt: number;
  /** the hard end; the popup's countdown is `deadlineAt - now`, never an estimate */
  deadlineAt: number;
  /** posts / cards in the run */
  total: number;
  /** of those: final (a result, a failed analysis, or the post is gone) */
  done: number;
  /** the run is over: every member was final, or the deadline came */
  finished: boolean;
  /** true while a page whose reading the click itself started still reports its first items: `total` can still grow */
  collecting?: boolean;
  /** only when `finished` */
  summary?: PageCheckSummary;
}

/** Contra: what one finished run of "Check this page" found. Keys and counts only; the popup words them. Producer: glue. Consumer: popup. */
export interface PageCheckSummary {
  /** members with a finished result */
  checked: number;
  /** of those: at least one technique at or above the reader's threshold (the same rule as `PageCounts.withSignals`) */
  withSignals: number;
  /** members still being analysed when the run ended (the deadline came first); a result that still arrives appears on the page */
  unfinished: number;
  /** members that get no result from this run: the analysis failed, or the post left the page. Missing = none */
  failed?: number;
  /** the up to three techniques found in the most members; `n` = in how many members */
  top: { key: SignalKey; n: number }[];
  /** the page's own item (single post page, article) when it is in the run */
  main?: {
    kind: "post" | "article";
    /** false = no result for it when the run ended; the fields below (except `failed`) are missing then */
    finished: boolean;
    /** only with `finished: false`: no result will come (the analysis failed, or the post left the page) */
    failed?: boolean;
    level?: IntensityLevel;
    /** its up to three strongest techniques at or above the reader's threshold */
    techniques?: SignalKey[];
    /** checkable claims found in it (`AnalysisResult.claims`); the fact-check itself is never started by the run */
    claims?: number;
    /** `AnalysisResult.coverage === "insufficient"` */
    insufficient?: boolean;
  };
  /** members whose video is being listened to right now (read at every answer, not part of the deadline); missing = none */
  listening?: number;
}

/**
 * What can change while an overlay lives. Producer: glue, on every settings change, through `OverlayRenderer.configure`.
 * Consumer: ui (applies it in place and re-renders: open panels, running fact-checks and the "already counted" marks survive).
 */
export interface OverlayLiveOptions {
  minScore?: number;
  calmMode?: boolean;
  features?: FeatureFlags;
  cloud?: boolean;
}

// ── Contra: the reader's own content filter ─────────────────────────────────────────────
/**
 * The reader's own filter for their own screen. The reader switches categories on (dashboard card); a post that matches
 * one is COVERED by a box in Contra's page layer that names the category; one click shows it. Nothing is deleted or
 * reported and the post is not changed. Off by default, every category separate.
 * Kill switch for the whole function: false = no switch counts (`filtersOf` returns {}), so nothing is covered, the
 * dashboard card and the popup line are hidden and the glue never analyses ahead.
 */
export const CONTENT_FILTER: boolean = true;
/**
 *   politics  the topic "politics"          conflict  the topic "conflict"
 *   sexual    sexual wording (text only; a picture or video itself is never judged)
 *   violence  the text calls for violence against people, describes a group as less than human, or praises an attack.
 *             Defined by what the text DOES: Contra never calls a person, a post or an opinion extremist.
 * The cover of a possible scam link is NOT a key here: it keeps its own switch `UiPrefs.hideScam` (one source of truth).
 */
export const FILTER_KEYS = ["politics", "conflict", "sexual", "violence"] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
/**
 * The categories the reader can switch on in this build. THE CUT LINE. Built value: politics and conflict only.
 * `sexual` and `violence` are built but dark until their gate passed (two paid checks, see ai/content-filter.ts ASK_FILTER);
 * then this becomes `FILTER_KEYS` and ASK_FILTER becomes true, in the same change.
 */
export const FILTER_KEYS_LIVE: readonly FilterKey[] = ["politics", "conflict"];
/** Categories whose full check is the cloud model's reading (Local mode has only a short word list). While one is on in Cloud mode on X, the glue analyses posts ahead of the viewport (extension/src/filter-gate.ts). */
export const FILTER_CLOUD_KEYS: readonly FilterKey[] = ["sexual", "violence"];
/**
 * A category an item matches, whatever the reader has switched on. Producer: ai/content-filter.ts.
 * provider: "rules" = decided without any cloud answer (word lists, local signals) · "model" = a cloud model's answer took part in the decision.
 */
export interface FilterHit { key: FilterKey; provider: "rules" | "model" }
/** The reader's switches: the member `filters` of the value under UI_PREFS_KEY. A missing key is off. */
export type FilterPrefs = Partial<Record<FilterKey, boolean>>;
export const isFilterKey = (x: unknown): x is FilterKey => typeof x === "string" && (FILTER_KEYS as readonly string[]).includes(x);
/** Storage data crosses a boundary: the ONE reader of the switches for ui, popup, dashboard and glue. `storedPrefs` = the value under UI_PREFS_KEY (or a UiPrefs object). Only live keys that are exactly `true`. `live` is a parameter for tests only. */
export function filtersOf(storedPrefs: unknown, live: readonly FilterKey[] = FILTER_KEYS_LIVE): FilterPrefs {
  const out: FilterPrefs = {};
  if (!CONTENT_FILTER) return out;
  const raw = (storedPrefs as { filters?: unknown } | null | undefined)?.filters;
  if (!raw || typeof raw !== "object") return out;
  for (const key of live) if ((raw as Record<string, unknown>)[key] === true) out[key] = true;
  return out;
}
/** Message and storage data: the valid hits of a list, each key once, in FILTER_KEYS order. Anything else gives []. */
export function validFilterHits(x: unknown): FilterHit[] {
  if (!Array.isArray(x)) return [];
  const out: FilterHit[] = [];
  for (const key of FILTER_KEYS) {
    const h = x.find((v) => v && typeof v === "object" && (v as { key?: unknown }).key === key) as { provider?: unknown } | undefined;
    if (h) out.push({ key, provider: h.provider === "model" ? "model" : "rules" });
  }
  return out;
}
