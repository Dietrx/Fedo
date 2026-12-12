/**
 * Contra: "Check for AI" on a picture the READER opened (the pill on the picture, the tools page). One run per click, with a
 * hard deadline the reader sees counting down (`PictureCheckRequest.deadlineAt`, 10 s):
 *
 *   1. evidence   what the post already says (sent by the glue, `postEvidence`) and what the file itself says (tools page)
 *   2. two looks  on the SAME fast picture model, in parallel: the describing look (`handPrompt`: the feed instruction plus two
 *                 description rules) and the confirm instruction (`confirmPrompt`). Never the stronger confirm model: it was
 *                 slower than the countdown and flagged nothing in the measurement.
 *   3. the rule   (`settle`, `decideOutcome` in picture-verdict.ts)
 *                   yes          evidence; a generator's mark counts as evidence only when TWO looks read the same mark
 *                   probably     the confirm look named a located flaw after its kind gate (`pictureEstimate`), or the
 *                                describing look named a flaw on a PHOTO, or one look alone read a generator's mark
 *                   cannot_tell  a look looked and nothing counted. What the describing look names on a drawing or 3D render
 *                                is shown (`noted`), never counted: no human-made drawing or render is in the measured set.
 *                   not_checked  nobody looked (`why`)
 *
 * Measured on eval/pictures (set and answers of 2026-12-09, runs A and C on the fast model; pinned in
 * ai/test/picture-answer.test.ts): of 50 AI-made pictures 3 "yes" (a mark read by both looks), 5 "probably", 42 "cannot tell";
 * of 50 ordinary real photos 0 and of 20 unusual real photos 1 "probably". `HAND_LOOKS` and `MEASURED` change only after a
 * measurement, together with that test.
 *
 * Budget: the caller's `pictureBudget` is asked once per run for all looks; a stored answer (same picture, same language)
 * costs nothing. No request starts with less than 1.5 s left. Never rejects. The log line carries the outcome and the time,
 * never the picture, an address or a quote.
 */
import type { AnalyzerConfig, OriginReport, PictureAnswer, PictureCheck, PictureCheckRequest, PictureEvidence, PictureLook } from "@contracts";
import { takePictures, withDeadline } from "./detector";
import { framesDigest, originOf, readMark } from "./media-check";
import { cleanEvidence, decideOutcome } from "./picture-verdict";
import { jsonObjectIn } from "./provider";
import { isPictureInput, perImageVerdicts, pictureEstimate, rawLook, visionApiOf, type Api, type ModelAnswer } from "./vision";

/** The reader's countdown. A later `deadlineAt` is capped to this. */
export const HAND_DEADLINE_MS = 10_000;
/** Time kept back for the answer to travel to the page before the countdown ends. */
const MARGIN_MS = 400;
/** No request is started with less time than this left: it could not answer in time anyway. */
const MIN_WINDOW_MS = 1_500;
/** Stored answers (raw texts per picture and language). */
const MAX_KEPT = 100;

export type HandLook = "hand" | "confirm" | "inventory";
/** The looks of one run, asked in parallel. Changed only after a measurement, see eval/pictures; the first must be "hand". */
export const HAND_LOOKS: readonly HandLook[] = ["hand", "confirm"];
/**
 * What the shipped rule did on the measured set, keyed by `HAND_LOOKS.join("+")`. Literals, pinned by
 * ai/test/picture-answer.test.ts; change them only together with that test and by hand.
 */
export const MEASURED: Partial<Record<string, NonNullable<PictureAnswer["test"]>>> = { "hand+confirm": { ai: 50, aiCannotTell: 42, real: 50, realProbably: 0, hard: 20, hardProbably: 1 } };

const LOOK_NAME: Record<HandLook, PictureLook["look"]> = { hand: "describe", confirm: "defects", inventory: "inventory" };
const MAX_DESCRIPTION = 160;
const MAX_TEXT = 300;

type Raw = Partial<Record<HandLook, string | undefined>>;
type Why = NonNullable<PictureAnswer["why"]>;

/**
 * The raw answers of the looks → what each look reported, in `order`. A missing or unparsable answer is "no_answer".
 *   hand (describe)     its per-picture score: >= 0.5 with a reason is a flaw; it counts ("signs", no place) on a photo only;
 *                       on a drawing or 3D render it is `noted`; on any other kind it is "cannot_tell". Also the description,
 *                       the text read in the picture and the kind.
 *   confirm, inventory  `pictureEstimate` (place AND description required, the kind gate).
 * Every look keeps a generator's mark it read on an allowed kind (`readMark`).
 */
export function looksFromRaw(raw: Raw, order: readonly HandLook[] = HAND_LOOKS): { looks: PictureLook[]; description?: string; kind?: PictureCheck["kind"]; text?: string } {
  const looks: PictureLook[] = [];
  let description: string | undefined;
  let text: string | undefined;
  let kind: PictureCheck["kind"] | undefined;
  for (const which of order) {
    const look = LOOK_NAME[which];
    const answer = parsed(raw?.[which]);
    if (which === "hand") {
      const v = answer ? perImageVerdicts(answer, [{ mediaIndex: 0, type: "image", url: "" }])[0] : undefined;
      if (!answer || !v) {
        looks.push({ look, result: "no_answer" });
        continue;
      }
      const flagged = v.synthetic >= 0.5 && !!v.reason;
      const result: PictureLook["result"] = flagged ? (v.kind === "photo" ? "signs" : "cannot_tell") : "none";
      const noted = flagged && (v.kind === "illustration" || v.kind === "render") ? v.reason : undefined;
      const mark = readMark(v.mark, v.kind);
      looks.push({ look, result, ...(result === "signs" ? { signs: [{ what: v.reason! }] } : {}), ...(noted ? { noted } : {}), ...(mark ? { mark } : {}) });
      description = line(answer.description, MAX_DESCRIPTION);
      text = line(answer.text, MAX_TEXT);
      kind = v.kind ?? kind;
      continue;
    }
    const est = answer ? pictureEstimate(answer) : undefined;
    if (!est) {
      looks.push({ look, result: "no_answer" });
      continue;
    }
    const result: PictureLook["result"] = est.verdict === "signs" ? "signs" : est.verdict === "no_signs" ? "none" : "cannot_tell";
    const mark = readMark(est.mark, est.kind);
    const signs = result === "signs" ? est.signs.map((s) => ({ where: s.where, what: s.what })) : [];
    looks.push({ look, result, ...(signs.length ? { signs } : {}), ...(mark ? { mark } : {}) });
    kind = kind ?? est.kind;
  }
  return { looks, ...(description ? { description } : {}), ...(kind ? { kind } : {}), ...(text ? { text } : {}) };
}

/** The generator's mark that at least TWO looks read (compared without case and punctuation), in the first look's spelling. */
export function agreedMark(looks: readonly PictureLook[]): string | undefined {
  const norm = (m: string) => m.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  for (let i = 0; i < looks.length; i++) {
    const mark = looks[i]!.mark;
    if (!mark || !norm(mark)) continue;
    if (looks.some((l, j) => j !== i && !!l.mark && norm(l.mark) === norm(mark))) return mark;
  }
  return undefined;
}

/**
 * The whole rule on raw answers: the looks, a mark two looks agree on appended to the evidence, the outcome. The engine below,
 * the pin test and the measurement runner all use this one function.
 */
export function settle(
  evidence: readonly PictureEvidence[],
  raw: Raw,
  order: readonly HandLook[] = HAND_LOOKS,
): { outcome: PictureAnswer["outcome"]; evidence: PictureEvidence[]; looks: PictureLook[]; description?: string; kind?: PictureCheck["kind"]; text?: string } {
  const { looks, description, kind, text } = looksFromRaw(raw, order);
  const mark = agreedMark(looks);
  const all = cleanEvidence(mark ? [...evidence, { by: "visible-mark", quote: mark }] : [...evidence]);
  return { outcome: decideOutcome(all, looks), evidence: all, looks, ...(description ? { description } : {}), ...(kind ? { kind } : {}), ...(text ? { text } : {}) };
}

/**
 * The reader-started check. `deps` for tests and tools: the picture endpoint, the request function, the clock.
 * `opts.model === false` (Local mode): no look, the evidence alone decides.
 */
export function createPictureAnswerer(
  config: AnalyzerConfig,
  deps: { api?: Api; look?: typeof rawLook; now?: () => number } = {},
): { answer(req: PictureCheckRequest, opts?: { model?: boolean }): Promise<PictureCheck> } {
  const api = deps.api ?? visionApiOf(config);
  const look = deps.look ?? rawLook;
  const now = deps.now ?? Date.now;
  const lookSet = HAND_LOOKS.join("+");
  const kept = new Map<string, Partial<Record<HandLook, string>>>();

  return {
    async answer(req, opts = {}) {
      const started = now();
      let evidence: PictureEvidence[] = [];
      let origin: OriginReport | undefined;
      try {
        // 1. Evidence: the post's (unchecked input) and the file's own origin data.
        origin = originOf(req?.original);
        evidence = cleanEvidence([...cleanEvidence(req?.evidence), ...fileEvidence(origin)]);
        // 2. What the model would look at.
        const preview = isPictureInput(req?.preview) ? req.preview : undefined;
        // 3. No looks at all.
        let reason: Why | undefined = opts.model === false ? "needs-cloud" : !preview ? "bad-file" : !api ? "setup" : undefined;
        let raw: Partial<Record<HandLook, string>> = {};
        let looked = false;
        let allLate = false;
        let storeKey: string | undefined;
        if (!reason && preview && api) {
          // 4. The same picture in the same language again: the stored answers, no budget, no request.
          const key = `${preview.startsWith("data:") ? framesDigest([preview]) : preview}|${req.lang ?? "en"}|${lookSet}`;
          const stored = kept.get(key);
          if (stored) {
            raw = stored;
            looked = true;
          } else {
            // 6. The time left before the reader's countdown ends (checked before the budget: a run that cannot be sent takes nothing).
            const left = Math.min(HAND_DEADLINE_MS, (typeof req.deadlineAt === "number" ? req.deadlineAt : now() + HAND_DEADLINE_MS) - now()) - MARGIN_MS;
            if (!(left >= MIN_WINDOW_MS)) reason = "timeout";
            // 5. One take for all looks of the run.
            else if (!takePictures(config.pictureBudget, HAND_LOOKS.length, "hand")) reason = "limit";
            else {
              // 7. All looks at once, on the same (fast) model. A look that is not back in time counts as no answer.
              const ask = (which: HandLook): Promise<string | undefined> => {
                try {
                  return look(api, which, preview, req.lang, { timeoutMs: left }).then((r) => r.text, () => undefined);
                } catch {
                  return Promise.resolve(undefined);
                }
              };
              const answers = await Promise.all(HAND_LOOKS.map((which) => withDeadline(ask(which), left, "late" as const)));
              looked = true;
              storeKey = key;
              allLate = answers.every((a) => a === "late");
              HAND_LOOKS.forEach((which, i) => {
                const a = answers[i];
                if (typeof a === "string" && a !== "late") raw[which] = a;
              });
            }
          }
        }

        // 8. The rule. Looks that were never asked are not listed.
        const settled = settle(evidence, raw, looked ? HAND_LOOKS : []);
        // 9. Why nobody looked: the reason of 3, 5 or 6, else every look was late, else no usable answer.
        const why: Why = reason ?? (allLate ? "timeout" : "no-answer");
        // 10. Stored only when EVERY look answered with something readable.
        if (storeKey && settled.looks.length === HAND_LOOKS.length && settled.looks.every((l) => l.result !== "no_answer")) {
          kept.set(storeKey, { ...raw });
          if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value!);
        }
        // 11. The answer, and the older fields for older readers.
        const estimate: PictureCheck["estimate"] = settled.looks.some((l) => l.result === "signs")
          ? "signs"
          : settled.looks.some((l) => l.result === "none")
            ? "no_signs"
            : settled.looks.some((l) => l.result === "cannot_tell")
              ? "cannot_tell"
              : "not_checked";
        const test = settled.outcome === "not_checked" ? undefined : MEASURED[lookSet];
        const mark = agreedMark(settled.looks);
        const answer: PictureAnswer = {
          outcome: settled.outcome,
          ...(settled.outcome === "not_checked" ? { why } : {}),
          evidence: settled.evidence,
          looks: settled.looks,
          ...(settled.description ? { description: settled.description } : {}),
          ...(settled.kind ? { kind: settled.kind } : {}),
          ...(settled.text ? { text: settled.text } : {}),
          ...(test ? { test: { ...test } } : {}),
        };
        console.debug("[fedo:ai] picture by hand:", answer.outcome, now() - started);
        return {
          estimate,
          ...(estimate === "not_checked" ? { why: olderWhy(why) } : {}),
          ...(settled.kind ? { kind: settled.kind } : {}),
          ...(mark ? { mark } : {}),
          ...(origin ? { origin } : {}),
          verdict: unknownVerdict(),
          answer,
        };
      } catch (e) {
        console.warn("[fedo:ai] picture by hand failed:", e instanceof Error ? e.name : "unknown error");
        const outcome = decideOutcome(evidence, []);
        console.debug("[fedo:ai] picture by hand:", outcome, now() - started);
        return {
          estimate: "not_checked",
          why: "no-answer",
          ...(origin ? { origin } : {}),
          verdict: unknownVerdict(),
          answer: { outcome, ...(outcome === "not_checked" ? { why: "no-answer" as const } : {}), evidence, looks: [] },
        };
      }
    },
  };
}

/** What the file's own origin data says, as evidence: only a claim "AI-generated" counts (read, not verified). */
function fileEvidence(origin: OriginReport | undefined): PictureEvidence[] {
  return (origin?.findings ?? []).flatMap((f): PictureEvidence[] => {
    if (f.claim !== "ai_generated") return [];
    if (f.source === "c2pa") return [{ by: "file-c2pa" }];
    if (f.source === "iptc") return [{ by: "file-iptc" }];
    if (f.source === "generator") return [{ by: "file-tool", quote: f.tool || "?" }];
    return [];
  });
}

/** `PictureCheck.why` knows neither "limit" nor "timeout" (older readers): both arrive there as "no-answer". */
function olderWhy(why: Why): NonNullable<PictureCheck["why"]> {
  return why === "limit" || why === "timeout" || why === "page-limit" ? "no-answer" : why;
}

const unknownVerdict = (): PictureCheck["verdict"] => ({ mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision" });

/** A raw model text → its JSON object, or nothing (not a string, no JSON object, not parseable). */
function parsed(text: unknown): ModelAnswer | undefined {
  if (typeof text !== "string") return undefined;
  try {
    const answer = jsonObjectIn<ModelAnswer>(text, "vision");
    return answer && typeof answer === "object" ? answer : undefined;
  } catch {
    return undefined;
  }
}

/** Unchecked model text → one line of at most `max` characters, or nothing. */
function line(s: unknown, max: number): string | undefined {
  const t = typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "";
  if (!t) return undefined;
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
}
