/**
 * What the reader reads about a picture check they started ("Check for AI" on a picture, ui/picture-check.ts; the tools page):
 * the headline (three outcomes, never "real") and the lines of the Details card, in a fixed order:
 *   1. evidence someone can point at (the platform's label, a statement, a generator's mark two looks read, the file's own data)
 *   2. no evidence: one sentence that says so when the post was read, or that no post was read (and a mark only ONE look read, as an estimate)
 *   3. what the looks named: concrete flaws with the small test's numbers, or "named none" with the sentence that this is NOT "real"
 *   4. what the picture shows, 5. text in the picture
 * Pure: imports @contracts types and ./i18n only, no DOM. Every value from a model or a page stays plain text here; the caller escapes.
 */
import type { PictureAnswer, PictureEvidence, PictureLook } from "@contracts";
import { t, type Lang, type StrKey } from "./i18n";

/** One line of the card. tone: fact = someone can point at it · estimate = a model's estimate · neutral = what was (not) found · none = a model looked and nothing counted */
export interface AnswerLine {
  tone: "fact" | "estimate" | "neutral" | "none";
  key: StrKey;
  vars?: Record<string, string | number>;
  note?: StrKey;
  noteVars?: Record<string, string | number>;
}

/**
 * The length of a check's countdown in whole seconds: the pill's timeout line, the tools page's countdown. The same deadline as the
 * glue's `PICTURE_DEADLINE_MS` and the answerer's `HAND_DEADLINE_MS`; extension/src/picture-hand.test.ts pins all three together.
 */
export const PICTURE_SECONDS = 10;

/**
 * What Contra read besides the pixels, for the "no evidence" sentence of step 2:
 *   post     the post (or article) that owns the picture was read: "there is no label and no statement" is a checked absence
 *   no-post  a picture on a page whose post Contra did not read: the card says exactly that and claims no absence
 *   file     a file on the tools page: no post exists, and the file's own origin row speaks for it (no sentence here)
 */
export type AnswerContext = "post" | "no-post" | "file";

/** The pill's headline; undefined for "not_checked" (the pill then shows the reason, `failureText`). */
export const headlineKey = (a: Pick<PictureAnswer, "outcome">): StrKey | undefined =>
  a.outcome === "yes" ? "pc.yes" : a.outcome === "probably" ? "pc.probably" : a.outcome === "cannot_tell" ? "pc.cannot" : undefined;

/** Why there is no answer, as one line. `seconds`: the countdown's length (the timeout line names it). */
export function failureText(why: PictureAnswer["why"], lang: Lang, seconds = PICTURE_SECONDS): string {
  switch (why) {
    case "timeout": return t(lang, "pc.why.timeout", { s: seconds });
    case "limit": return t(lang, "pc.why.limit");
    case "page-limit": return t(lang, "pc.why.page-limit");
    case "needs-cloud": return t(lang, "pc.why.needs-cloud");
    case "bad-file": return t(lang, "pc.why.bad-file");
    case "setup": return t(lang, "pc.why.setup");
    case "off": return t(lang, "tools.pic.why.off");
    case "feature-off": return t(lang, "tools.pic.why.feature-off");
    default: return t(lang, "pc.why.no-answer");
  }
}

/** A retry can help: the deadline, the per-minute bucket, an unreadable copy, a service that did not answer. Not: Local mode, no model in the build, the page's ceiling, Contra or the check switched off. */
export const canRetry = (why: PictureAnswer["why"]) => why === "timeout" || why === "limit" || why === "bad-file" || why === "no-answer" || why === undefined;

const QUOTE_MAX = 160;
/** Someone's words in the reader's quotation marks („…“ in German, “…” else), at most 160 characters (as ui/media-banner.ts, where it is private). */
function quoted(quote: string, lang: Lang): string {
  const flat = quote.replace(/\s+/g, " ").trim();
  const cut = flat.length > QUOTE_MAX ? `${flat.slice(0, QUOTE_MAX - 1).trimEnd()}…` : flat;
  return lang === "de" ? `„${cut}“` : `“${cut}”`;
}
const text = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** The lines of who says it, per kind of evidence. The quoted kinds need a quote; an entry without one says nothing and is left out. */
const SAID: Partial<Record<PictureEvidence["by"], { key: StrKey; note: StrKey }>> = {
  author: { key: "media.said.author", note: "media.said.note" },
  "community-note": { key: "media.said.note1", note: "media.said.note" },
  caption: { key: "media.said.caption", note: "media.said.note" },
  "page-label": { key: "media.said.label", note: "media.said.labelNote" },
  "visible-mark": { key: "media.said.mark", note: "media.said.markNote" },
};
function evidenceLine(e: PictureEvidence, lang: Lang): AnswerLine | undefined {
  const quote = text(e?.quote);
  switch (e?.by) {
    case "platform": return { tone: "fact", key: "media.fact.post", note: "media.factNote" };
    case "file-c2pa": return { tone: "fact", key: "tools.pic.origin.c2paAi", note: "tools.pic.origin.note" };
    case "file-iptc": return { tone: "fact", key: "tools.pic.origin.iptcAi", note: "tools.pic.origin.note" };
    case "file-tool": return { tone: "fact", key: "tools.pic.origin.tool", vars: { tool: quote ? quoted(quote, lang) : t(lang, "tools.pic.origin.toolUnknown") }, note: "tools.pic.origin.note" };
    default: {
      const row = e ? SAID[e.by] : undefined;
      return row && quote ? { tone: "fact", key: row.key, vars: { quote: quoted(quote, lang) }, note: row.note } : undefined;
    }
  }
}

const KINDS = new Set(["photo", "screenshot", "meme", "illustration", "render", "chart", "document", "other"]);
/** at most this many sign lines in all (the engine sends at most 2 per look) */
const MAX_SIGNS = 3;

/**
 * The card's lines for an answer, in the order above. "not_checked" without evidence gives no line (the pill says why).
 * `context` (default "no-post": nothing is claimed that was not read): see `AnswerContext`.
 */
export function answerLines(a: PictureAnswer, lang: Lang, context: AnswerContext = "no-post"): AnswerLine[] {
  const out: AnswerLine[] = [];
  const evidence = Array.isArray(a.evidence) ? a.evidence : [];
  const looks: PictureLook[] = Array.isArray(a.looks) ? a.looks.filter((l) => !!l && typeof l === "object") : [];

  // (1) evidence someone can point at
  for (const e of evidence) {
    const line = evidenceLine(e, lang);
    if (line) out.push(line);
  }
  // (2) no evidence: say so, but only when the post was read (else: that it was not); a mark only one look read is an estimate, quoted
  if (!evidence.length && a.outcome !== "not_checked") {
    const single = looks.map((l) => text(l.mark)).find(Boolean);
    if (context === "post") out.push({ tone: "neutral", key: single ? "pc.ev.noneSaid" : "pc.ev.none" });
    else if (context === "no-post") out.push({ tone: "neutral", key: "pc.ev.unread" });
    if (single) out.push({ tone: "estimate", key: "pc.look.mark1", vars: { quote: quoted(single, lang) }, note: "media.said.markNote" });
  }
  // (3) what the looks named
  const answered = looks.filter((l) => l.result !== "no_answer");
  const withSigns = answered.filter((l) => l.result === "signs");
  if (withSigns.length) {
    const block: AnswerLine[] = [{ tone: "estimate", key: "pc.look.signs" }];
    let n = 0;
    for (const l of withSigns) {
      for (const s of Array.isArray(l.signs) ? l.signs : []) {
        if (n >= MAX_SIGNS) break;
        const what = text(s?.what);
        if (!what) continue;
        const where = text(s?.where);
        block.push(where ? { tone: "estimate", key: "tools.pic.where", vars: { where, what } } : { tone: "estimate", key: "pc.look.what", vars: { what } });
        n++;
      }
    }
    if (withSigns.length >= 2) block.push({ tone: "estimate", key: "pc.look.agree2" });
    else if (answered.length >= 2) block.push({ tone: "estimate", key: "pc.look.agree1" });
    const last = block[block.length - 1]!;
    if (a.test) {
      last.note = "pc.look.probNote";
      last.noteVars = { wrong: a.test.realProbably, real: a.test.real, hardWrong: a.test.hardProbably, hard: a.test.hard };
    } else last.note = "media.hint";
    out.push(...block);
  } else if (answered.length) {
    out.push(a.test && a.outcome === "cannot_tell"
      ? { tone: "none", key: "pc.look.none", note: "pc.look.notReal", noteVars: { missed: a.test.aiCannotTell, ai: a.test.ai } }
      : { tone: "none", key: "pc.look.none", note: "pc.look.notReal.plain" });
  }
  for (const l of looks) {
    const noted = text(l.noted);
    if (noted) out.push({ tone: "none", key: "pc.look.noted", vars: { what: noted } });
  }
  if (looks.some((l) => l.result === "cannot_tell")) out.push({ tone: "none", key: "pc.look.kindLimit" });
  if (answered.length && looks.some((l) => l.result === "no_answer")) out.push({ tone: "none", key: "pc.look.late" });
  if (!answered.length && a.outcome === "yes") out.push({ tone: "none", key: "pc.look.nobody" });
  // (4) what the picture shows, (5) text in the picture
  const description = text(a.description);
  if (description) {
    const kind = typeof a.kind === "string" && KINDS.has(a.kind) ? a.kind : "other";
    out.push({ tone: "neutral", key: "pc.shows", vars: { kind: t(lang, `pc.kind.${kind}` as StrKey), description }, note: "pc.shows.note" });
  }
  const inPicture = text(a.text);
  if (inPicture) out.push({ tone: "neutral", key: "pc.text", vars: { text: inPicture } });
  return out;
}

/** The text of a line and of its note. Plain text: the caller escapes. */
export function lineText(line: AnswerLine, lang: Lang): { text: string; note?: string } {
  return { text: t(lang, line.key, line.vars), ...(line.note ? { note: t(lang, line.note, line.noteVars) } : {}) };
}
