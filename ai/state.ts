/**
 * Turns an AnalysisInput into the compact textual state that Jev (or any LLM) gets to see.
 * Video: spoken text + captions + post metadata. Vision output can be added here later.
 */
import type { AnalysisInput, FeedItem, SpanField } from "@contracts";
import { shownText, spokenText } from "./transcript";

/**
 * ai-internal: a FeedItem after vision.ts looked at its pictures. Not part of the contract:
 * the fields are added inside ai/ (with-vision.ts) and only read by the state builders below.
 */
export interface SeenItem extends FeedItem {
  /** text written IN the image(s): meme text, overlaid headline, screenshot. Part of the message → scored like post text. */
  imageText?: string;
  /** our neutral one-line description of the picture: context for the model, never scored or quoted as the author's words */
  imageDescription?: string;
}

/**
 * `item.captions` = the platform's full caption file. When the same captions also arrive as transcript
 * chunks (the scraper sends both), using the field too would count every sentence twice.
 */
export function captionsOf(input: AnalysisInput): string | undefined {
  if (input.kind === "transcript" && input.transcript.some((c) => c.source === "captions")) return undefined;
  return input.item.captions;
}

/**
 * The headline (`item.title`: an article's headline, a Reddit post title), when `text` does not already hold it.
 * The web scraper puts the headline at the start of an article's text, Reddit does not; on a tabloid the headline is
 * where the technique is. Compared lower-cased with single spaces, so it is never scored twice.
 */
export function headlineOf(item: FeedItem): string | undefined {
  const title = item.title?.trim();
  if (!title) return undefined;
  const flat = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  return flat(item.text).includes(flat(title)) ? undefined : title;
}

export function buildState(input: AnalysisInput): string {
  const { item } = input;
  const headline = headlineOf(item);
  const lines = [
    `platform: ${item.platform}`,
    `author: @${item.author.handle}${item.author.verified ? " (verified)" : ""}`,
    ...(headline ? [`title: ${headline}`] : []),
    `text: ${item.text}`,
  ];
  if (item.quotedText) lines.push(`quoted_text: ${item.quotedText}`);
  if (item.hashtags.length) lines.push(`hashtags: ${item.hashtags.map((h) => "#" + h).join(" ")}`);
  const captions = captionsOf(input);
  if (captions) lines.push(`captions: ${captions}`);
  if (item.media.length) lines.push(`media: ${item.media.map((m) => m.type + (m.altText ? ` (alt: ${m.altText})` : "")).join(", ")}`);
  const seen = item as SeenItem;
  if (seen.imageText) lines.push(`text_in_image: ${seen.imageText}`);
  if (seen.imageDescription) lines.push(`image_shows: ${seen.imageDescription}`);
  if (input.kind === "transcript") {
    const spoken = spokenText(input.transcript);
    const shown = shownText(input.transcript);
    if (spoken || !shown) lines.push(`spoken_text: ${spoken}`);
    if (shown) lines.push(`text_shown_in_the_video: ${shown}`);
  }
  return lines.join("\n");
}

export function allText(input: AnalysisInput): string {
  const { item } = input;
  const spoken = input.kind === "transcript" ? input.transcript.map((c) => c.text).join(" ") : "";
  return [headlineOf(item), item.text, (item as SeenItem).imageText, item.quotedText, captionsOf(input), spoken].filter(Boolean).join(" ");
}

/**
 * The same raw data, split by where it came from. The scoring engine weighs each source:
 * the author's own words count fully, a quoted post or an image alt text count less
 * (quoting something is not the same as saying it).
 */
export interface Segment {
  source: "text" | "image" | "captions" | "spoken" | "hashtags" | "quoted" | "alt";
  text: string;
  weight: number;
  /**
   * Contra round 2: which field of the item this text is, for `Signal.spans` (the headline is "title", although it is
   * scored like the text). Missing = words the reader does not see anywhere (the synthetic hashtag segment): never a span.
   */
  field?: SpanField;
}

export function buildSegments(input: AnalysisInput): Segment[] {
  const { item } = input;
  const headline = headlineOf(item);
  // The headline is the author's own wording → scored like the text, and first, so its quote wins a tie.
  const segments: Segment[] = [
    ...(headline ? [{ source: "text" as const, text: headline, weight: 1, field: "title" as const }] : []),
    { source: "text", text: item.text, weight: 1, field: "text" },
  ];
  // Text inside the picture is what the author chose to show → almost full weight (OCR can misread a word).
  const imageText = (item as SeenItem).imageText;
  if (imageText) segments.push({ source: "image", text: imageText, weight: 0.9, field: "image" });
  const captions = captionsOf(input);
  if (captions) segments.push({ source: "captions", text: captions, weight: 1, field: "captions" });
  if (input.kind === "transcript") {
    segments.push({ source: "spoken", text: spokenText(input.transcript), weight: 1, field: "spoken" });
    // Text the video shows is what its maker chose to put there → like text in a picture (a frame can be misread).
    segments.push({ source: "image", text: shownText(input.transcript), weight: 0.9, field: "image" });
  }
  if (item.hashtags.length) {
    // The scraper usually leaves hashtags inside `text` too → only add the ones that are not there already.
    const lower = item.text.toLowerCase();
    const extra = item.hashtags.filter((h) => !lower.includes("#" + h.toLowerCase()));
    if (extra.length) segments.push({ source: "hashtags", text: extra.map((h) => "#" + h).join(" "), weight: 0.8 });
  }
  if (item.quotedText) segments.push({ source: "quoted", text: item.quotedText, weight: 0.6, field: "quoted" });
  const alt = item.media.map((m) => m.altText).filter(Boolean).join(". ");
  if (alt) segments.push({ source: "alt", text: alt, weight: 0.5, field: "alt" });
  return segments.filter((s) => s.text.trim());
}

/**
 * Structured state for Jev. TypeSafe recommends an object with descriptive field names over one long
 * string, so the model can tell the post text from captions or spoken text.
 * The quoted post is deliberately left out: Jev scores it as if the author had said it (see fuse() in jev.ts).
 */
export function buildStateObject(input: AnalysisInput): Record<string, unknown> {
  const { item } = input;
  const headline = headlineOf(item);
  const state: Record<string, unknown> = {
    platform: item.platform,
    author: `@${item.author.handle}${item.author.verified ? " (verified)" : ""}`,
    ...(headline ? { headline } : {}),
    post_text: item.text,
  };
  if (item.hashtags.length) state.hashtags = item.hashtags.map((h) => "#" + h);
  const seen = item as SeenItem;
  if (seen.imageText) state.text_written_in_the_image = seen.imageText;
  if (seen.imageDescription) state.image_shows = seen.imageDescription;
  const captions = captionsOf(input);
  if (captions) state.video_captions = captions;
  if (input.kind === "transcript") {
    const spoken = spokenText(input.transcript);
    const shown = shownText(input.transcript);
    if (spoken || !shown) state.spoken_text = spoken;
    if (shown) state.text_shown_in_the_video = shown;
  }
  const alt = item.media.map((m) => m.altText).filter(Boolean);
  if (alt.length) state.image_descriptions = alt;
  return state;
}
