/**
 * The tools page without the page: what the reader typed (a link or a sentence), how a picture is reduced and encoded,
 * and which sentences a picture check ends in. No DOM, no chrome, so every rule here runs in a plain Node test.
 *
 * Wording rule for the picture result: up to three independent blocks (what the FILE says · what a MODEL estimates ·
 * extras). They are never merged into one verdict, and none of them is a number. An answer of the reader-started check
 * (`PictureCheck.answer`, 2026-12-09) has a headline of three outcomes (never "real") and the same lines as the Details card on a page.
 */
import type { OriginFinding, PictureAnswer, PictureCheck } from "@contracts";
import { t, type Lang, type StrKey } from "../i18n";
import { PICTURE_SECONDS, answerLines } from "../picture-lines";

export type ToolInput = { kind: "empty" } | { kind: "url"; url: string } | { kind: "claim"; text: string } | { kind: "bad-url"; text: string };

/** A claim is cut here (the fact-check takes at most this much). */
export const CLAIM_MAX = 600;

const httpUrl = (s: string): string | undefined => {
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : undefined;
  } catch {
    return undefined;
  }
};

/** A bare address: host labels (letters of any script, digits, hyphens), a top-level name of two letters or more, then an optional port, path, query or fragment. */
const BARE = /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.\p{L}{2,}(:\d{1,5})?([/?#]\S*)?$/u;
/** scripts that write a sentence without blanks: such a token can be a claim */
const NO_BLANKS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
/**
 * What the one input holds. A link = starts with http(s):// and parses, or a bare address ("example.org/page", "münchen.de",
 * "example.org:8080/a") which gets "https://" in front. A link never contains a blank, so "https://… says X" stays a sentence.
 * ONE token that is no such link is never a claim (the field asks for a sentence; "htps://…" or "chrome://…" sent to the
 * fact-check would be a paid check of an address): it is "bad-url", and the page says so without sending anything.
 */
export function parseInput(raw: string): ToolInput {
  const s = raw.trim();
  if (!s) return { kind: "empty" };
  if (!/\s/.test(s)) {
    const url = /^https?:\/\//i.test(s) ? httpUrl(s) : BARE.test(s) ? httpUrl(`https://${s}`) : undefined;
    if (url) return { kind: "url", url };
    if (!NO_BLANKS.test(s) || s.includes("://")) return { kind: "bad-url", text: s.slice(0, CLAIM_MAX) };
  }
  return { kind: "claim", text: s.slice(0, CLAIM_MAX) };
}

/** Size of the reduced copy: longest edge at most `max`, never enlarged, whole pixels, at least 1 × 1. */
export function fitSize(w: number, h: number, max: number): { w: number; h: number } {
  const longest = Math.max(w, h);
  const k = longest > max && longest > 0 ? max / longest : 1;
  const px = (n: number) => Math.max(1, Math.round((Number.isFinite(n) ? n : 0) * k));
  return { w: px(w), h: px(h) };
}

/** Base64 of raw bytes. Built in pieces of 0x8000 bytes: spreading a whole file into one call overflows the stack. */
export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000) as unknown as number[]);
  return btoa(bin);
}

/**
 * One sentence of the picture result.
 *   fact      the file itself says so (read, not verified)   neutral   a plain remark
 *   estimate  an AI model's estimate                          none      nobody could judge / not checked
 * `key` and `note` are i18n keys; `vars` / `noteVars` fill their placeholders (text from the file or the model: escape it before it
 * reaches HTML). The lines of ui/picture-lines.ts (`AnswerLine`) have the same fields.
 */
export interface PictureLine { tone: "fact" | "neutral" | "estimate" | "none"; key: StrKey; vars?: Record<string, string | number>; note?: StrKey; noteVars?: Record<string, string | number> }

const WHY: Record<NonNullable<PictureCheck["why"]>, StrKey> = {
  off: "tools.pic.why.off", "feature-off": "tools.pic.why.feature-off", "needs-cloud": "tools.pic.why.needs-cloud",
  setup: "tools.pic.why.setup", "bad-file": "tools.pic.why.bad-file", "no-answer": "tools.pic.why.no-answer",
};
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** ORIGIN: the first row that matches, looked up over all findings. An AI mention wins over "carries data, no AI". */
function originLine(findings: readonly OriginFinding[]): PictureLine {
  const has = (source: OriginFinding["source"], claim: OriginFinding["claim"]) => findings.some((f) => f.source === source && f.claim === claim);
  const fact = (key: StrKey, vars?: Record<string, string>): PictureLine => ({ tone: "fact", key, ...(vars ? { vars } : {}), note: "tools.pic.origin.note" });
  if (has("c2pa", "ai_generated")) return fact("tools.pic.origin.c2paAi");
  if (has("c2pa", "ai_edited")) return fact("tools.pic.origin.c2paEdit");
  if (has("iptc", "ai_generated")) return fact("tools.pic.origin.iptcAi");
  if (has("iptc", "ai_edited")) return fact("tools.pic.origin.iptcEdit");
  const tools = findings.filter((f) => f.source === "generator");
  if (tools.length) {
    // no `tool` var = the file names none; `lineText` then writes the word of "tools.pic.origin.toolUnknown"
    const tool = tools.map((f) => text(f.tool)).find(Boolean);
    return fact("tools.pic.origin.tool", tool ? { tool } : undefined);
  }
  if (findings.some((f) => f.source === "c2pa")) return { tone: "neutral", key: "tools.pic.origin.noAi" };
  // a capture or screen-capture mark IS origin data: "carries no origin data" would be false here
  if (findings.length) return { tone: "neutral", key: "tools.pic.origin.metaNoAi" };
  return { tone: "neutral", key: "tools.pic.origin.none" };
}

/** ESTIMATE: what the model said about the pixels, or why nobody looked. The "can be wrong" note sits under the block. */
function estimateLines(check: PictureCheck): PictureLine[] {
  if (check.estimate === "signs") {
    const signs = (Array.isArray(check.signs) ? check.signs : [])
      .map((s) => ({ where: text(s?.where), what: text(s?.what) })).filter((s) => s.where && s.what).slice(0, 2);
    const lines: PictureLine[] = [{ tone: "estimate", key: "media.estimate" }, ...signs.map((vars): PictureLine => ({ tone: "estimate", key: "tools.pic.where", vars }))];
    lines[lines.length - 1]!.note = "media.hint";
    return lines;
  }
  if (check.estimate === "no_signs") return [{ tone: "estimate", key: "media.none", note: "media.hint" }];
  if (check.estimate === "cannot_tell") return [{ tone: "none", key: "tools.pic.cannotTell" }];
  // "not_checked", and anything unknown that crossed the message boundary
  return [{ tone: "none", key: (check.estimate === "not_checked" && check.why && WHY[check.why]) || "tools.pic.why.no-answer" }];
}

/** The headline of a reader-started check (`check.answer`) as a line: one of three outcomes, or why nobody looked. */
function headlineLine(a: PictureAnswer): PictureLine {
  if (a.outcome === "yes") return { tone: "fact", key: "pc.yes" };
  if (a.outcome === "probably") return { tone: "estimate", key: "pc.probably" };
  if (a.outcome === "cannot_tell") return { tone: "none", key: "pc.cannot" };
  // "not_checked", and anything unknown that crossed the message boundary
  if (a.why === "timeout") return { tone: "none", key: "pc.why.timeout", vars: { s: PICTURE_SECONDS } };
  if (a.why === "limit") return { tone: "none", key: "pc.why.limit" };
  const why = typeof a.why === "string" && Object.prototype.hasOwnProperty.call(WHY, a.why) ? WHY[a.why as keyof typeof WHY] : undefined;
  return { tone: "none", key: why ?? "tools.pic.why.no-answer" };
}

/**
 * Which sentences to show for a picture check, in order: origin (only when the original bytes were read), estimate, extras.
 * An origin fact and a model estimate may disagree: both are returned.
 * A check the reader started (`check.answer`, sent with `explain`): the origin row (only when no evidence came from the file
 * itself, which `answerLines` then names), the headline (three outcomes, never "real"), then the lines of the Details card.
 * A file has no post: the card's "no label, no statement" sentence is left out (`answerLines` context "file"), the origin row speaks for the file.
 */
export function pictureLines(check: PictureCheck, lang?: Lang): PictureLine[] {
  const out: PictureLine[] = [];
  const answer = check.answer && typeof check.answer === "object" ? check.answer : undefined;
  if (answer) {
    const evidence = Array.isArray(answer.evidence) ? answer.evidence : [];
    const fromFile = evidence.some((e) => typeof e?.by === "string" && e.by.startsWith("file-"));
    if (check.origin && !fromFile) out.push(originLine(Array.isArray(check.origin.findings) ? check.origin.findings : []));
    out.push(headlineLine(answer));
    out.push(...answerLines(answer, lang ?? "en", "file"));
    return out;
  }
  if (check.origin) out.push(originLine(Array.isArray(check.origin.findings) ? check.origin.findings : []));
  out.push(...estimateLines(check));
  if (check.kind === "screenshot" || check.kind === "meme") out.push({ tone: "neutral", key: "tools.pic.screenshot" });
  const mark = text(check.mark);
  if (mark) out.push({ tone: "neutral", key: "tools.pic.mark", vars: { mark } });
  return out;
}

/** The sentence (and its note) of a line in the reader's language. Plain text: the caller escapes it. */
export function lineText(line: PictureLine, lang: Lang): { text: string; note?: string } {
  const vars = line.key === "tools.pic.origin.tool" ? { tool: t(lang, "tools.pic.origin.toolUnknown"), ...line.vars } : line.vars;
  return { text: t(lang, line.key, vars), ...(line.note ? { note: t(lang, line.note, line.noteVars) } : {}) };
}
