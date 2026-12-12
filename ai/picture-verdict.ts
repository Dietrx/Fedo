/**
 * Contra: "Check for AI" on a picture the reader opened. The pure part of the decision: what counts as EVIDENCE (something
 * someone can point at) and which of the three outcomes a run gives. Never "real".
 *
 *   yes          `evidence` holds something someone can point at (the platform's label, a statement in the post, a generator's
 *                mark that two looks read, the file's own origin data)
 *   probably     no evidence, and a look named a flaw that counts, or one look read a generator's mark (an estimate)
 *   cannot_tell  a model looked and nothing counted: this is NOT "real"
 *   not_checked  nobody looked and there is no evidence
 *
 * A LEAF: imports only @contracts and `statedVerdicts` (./stated), so the content script can bundle it (Local mode decides
 * with the post's evidence alone, `localAnswer`). The looks themselves are read in picture-answer.ts. No network, no model.
 */
import { mediaTier, type FeedItem, type MediaVerdict, type PictureAnswer, type PictureEvidence, type PictureLook } from "@contracts";
import { statedVerdicts } from "./stated";

const MAX_EVIDENCE = 6;
const MAX_QUOTE = 160;
const BY: readonly PictureEvidence["by"][] = ["platform", "author", "community-note", "caption", "page-label", "visible-mark", "file-c2pa", "file-iptc", "file-tool"];
/** These say who says it with their words: without a quote they point at nothing. */
const NEEDS_QUOTE: readonly PictureEvidence["by"][] = ["author", "community-note", "caption", "page-label", "visible-mark", "file-tool"];

/**
 * Unchecked input (a message of the page, a list built here) → at most six entries: a known `by`, a quote as one line of at
 * most 160 characters where `by` names who says it (missing for "platform", "file-c2pa", "file-iptc"), no entry twice.
 * Anything else (not an array, not an object, an empty quote) is dropped. Never throws.
 */
export function cleanEvidence(raw: unknown): PictureEvidence[] {
  if (!Array.isArray(raw)) return [];
  const out: PictureEvidence[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (out.length >= MAX_EVIDENCE) break;
    if (!entry || typeof entry !== "object") continue;
    const by = (entry as { by?: unknown }).by;
    if (typeof by !== "string" || !BY.includes(by as PictureEvidence["by"])) continue;
    const quote = NEEDS_QUOTE.includes(by as PictureEvidence["by"]) ? clip((entry as { quote?: unknown }).quote) : "";
    if (NEEDS_QUOTE.includes(by as PictureEvidence["by"]) && !quote) continue;
    const key = `${by}\n${quote}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(quote ? { by: by as PictureEvidence["by"], quote } : { by: by as PictureEvidence["by"] });
  }
  return out;
}

/**
 * What the post that owns the picture already says about it (glue, before the request; Local mode decides with it alone):
 *   1. the platform's own AI label on the post, or a verdict at this index that is a fact (`mediaTier`) → "platform"
 *   2. a statement about this picture in the post (`statedVerdicts`: the author, a Community Note, a page label, its caption)
 *   3. a verdict at this index that already carries such a statement. NOT a generator's mark: a mark read earlier by ONE
 *      automatic look is not evidence; the run reads marks itself.
 * `mediaIndex` undefined (the picture is not one of the post's known media): the platform's label only. Never throws.
 */
export function postEvidence(item: FeedItem, mediaIndex: number | undefined, media?: MediaVerdict[]): PictureEvidence[] {
  try {
    const out: unknown[] = [];
    const here = mediaIndex === undefined || !Array.isArray(media) ? [] : media.filter((v) => v && v.mediaIndex === mediaIndex);
    if (item?.labels?.aiGenerated === true || here.some((v) => mediaTier(v) === "fact")) out.push({ by: "platform" });
    if (mediaIndex !== undefined) {
      const said = statedVerdicts(item).find((v) => v.mediaIndex === mediaIndex)?.said;
      if (said) out.push({ by: said.by, quote: said.quote });
      for (const v of here) if (v.said && v.said.by !== "visible-mark") out.push({ by: v.said.by, quote: v.said.quote });
    }
    return cleanEvidence(out);
  } catch {
    return [];
  }
}

/**
 * The outcome of a run. Evidence decides first ("yes"); else a look that named a flaw that counts, or that read a generator's
 * mark, gives "probably"; else a look that looked gives "cannot_tell"; else nobody looked.
 */
export function decideOutcome(evidence: readonly PictureEvidence[], looks: readonly PictureLook[]): PictureAnswer["outcome"] {
  if (evidence.length) return "yes";
  if (looks.some((l) => l.result === "signs" || !!l.mark)) return "probably";
  if (looks.some((l) => l.result === "none" || l.result === "cannot_tell")) return "cannot_tell";
  return "not_checked";
}

/** Local mode: the post's evidence alone, nothing sent. Evidence → "yes"; else the check needs Cloud mode. */
export function localAnswer(evidence: PictureEvidence[]): PictureAnswer {
  const clean = cleanEvidence(evidence);
  if (clean.length) return { outcome: "yes", evidence: clean, looks: [] };
  return { outcome: "not_checked", why: "needs-cloud", evidence: [], looks: [] };
}

/** One line, at most 160 characters; not a string → "". */
function clip(s: unknown): string {
  const t = typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "";
  return t.length > MAX_QUOTE ? t.slice(0, MAX_QUOTE - 1).trimEnd() + "…" : t;
}
