/**
 * What the reader reads after "Check for AI" on a picture (ui/picture-lines.ts): the lines of the Details card in their fixed order
 * for every canned answer, the small test's numbers, and the wording guards (never "real", no percentages, quotes in quotation marks).
 *   node --import tsx --test ui/test/picture-lines.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIXTURE_PICTURE_ANSWERS, LANGS, type PictureAnswer } from "@contracts";
import { DICTS, type Lang } from "../i18n";
import { answerLines, canRetry, failureText, headlineKey, lineText, type AnswerLine } from "../picture-lines";

type Name = keyof typeof FIXTURE_PICTURE_ANSWERS;
const NAMES = Object.keys(FIXTURE_PICTURE_ANSWERS) as Name[];
/** a line as `key` or `key>note` */
const shape = (lines: AnswerLine[]) => lines.map((l) => (l.note ? `${l.key}>${l.note}` : l.key));
/** the card on a page whose post Contra read (the context in which "no label, no statement" is a checked sentence) */
const rendered = (a: PictureAnswer, lang: Lang) => answerLines(a, lang, "post").map((l) => lineText(l, lang));
const flat = (a: PictureAnswer, lang: Lang) => rendered(a, lang).flatMap((r) => (r.note ? [r.text, r.note] : [r.text]));
const withoutTest = (a: PictureAnswer): PictureAnswer => { const { test: _drop, ...rest } = a; return rest; };

const EXPECTED: Record<Name, string[]> = {
  yesMark: ["media.said.mark>media.said.markNote", "pc.look.none>pc.look.notReal.plain", "pc.shows>pc.shows.note"],
  yesPost: ["media.said.author>media.said.note", "pc.look.nobody"],
  probably: ["pc.ev.none", "pc.look.signs", "tools.pic.where", "pc.look.agree1>pc.look.probNote", "pc.shows>pc.shows.note", "pc.text"],
  probablyMark: ["pc.ev.noneSaid", "pc.look.mark1>media.said.markNote", "pc.look.none>pc.look.notReal.plain", "pc.shows>pc.shows.note"],
  cannotTell: ["pc.ev.none", "pc.look.none>pc.look.notReal", "pc.look.noted", "pc.look.kindLimit", "pc.shows>pc.shows.note"],
  timeout: [],
  needsCloud: [],
};

test("every canned answer gives exactly these lines, in this order, in both languages", () => {
  for (const name of NAMES) {
    for (const lang of LANGS) assert.deepEqual(shape(answerLines(FIXTURE_PICTURE_ANSWERS[name], lang, "post")), EXPECTED[name], `${name} (${lang})`);
  }
  // tones: evidence is a fact, a flaw a model named an estimate, "named none" the quiet tone
  const tones = (name: Name) => answerLines(FIXTURE_PICTURE_ANSWERS[name], "en", "post").map((l) => l.tone);
  assert.deepEqual(tones("yesMark"), ["fact", "none", "neutral"]);
  assert.deepEqual(tones("probably"), ["neutral", "estimate", "estimate", "estimate", "neutral", "neutral"]);
  assert.deepEqual(tones("probablyMark"), ["neutral", "estimate", "none", "neutral"]);
});

test("headline, failure line and retry", () => {
  assert.equal(headlineKey(FIXTURE_PICTURE_ANSWERS.yesMark), "pc.yes");
  assert.equal(headlineKey(FIXTURE_PICTURE_ANSWERS.probably), "pc.probably");
  assert.equal(headlineKey(FIXTURE_PICTURE_ANSWERS.cannotTell), "pc.cannot");
  assert.equal(headlineKey(FIXTURE_PICTURE_ANSWERS.timeout), undefined);
  assert.equal(failureText("timeout", "en"), "No answer within 10 seconds");
  assert.equal(failureText("timeout", "de"), "Keine Antwort in 10 Sekunden");
  assert.equal(failureText("needs-cloud", "de"), "Bildprüfung braucht den Cloud-Modus. Contra-Popup öffnen, aufs Zahnrad klicken, Analyse auf Cloud stellen.");
  assert.equal(failureText("page-limit", "de"), "Genug Bildprüfungen auf dieser Seite. Seite neu laden, um weiterzumachen.");
  assert.equal(failureText("off", "en"), DICTS.en["tools.pic.why.off"]);
  assert.equal(failureText("feature-off", "de"), DICTS.de["tools.pic.why.feature-off"]);
  assert.equal(failureText(undefined, "de"), "Der KI-Dienst hat nicht geantwortet");
  assert.equal(failureText("no-answer", "en"), "The AI service did not answer");
  for (const why of ["timeout", "limit", "bad-file", "no-answer", undefined] as const) assert.equal(canRetry(why), true, String(why));
  for (const why of ["needs-cloud", "setup", "page-limit", "off", "feature-off"] as const) assert.equal(canRetry(why), false, why);
});

test("the card in German reads as the plan says (probably, marks, cannot tell)", () => {
  const de = (name: Name) => rendered(FIXTURE_PICTURE_ANSWERS[name], "de");
  const p = de("probably");
  assert.equal(p[0]!.text, "Zu diesem Bild gibt es keine Kennzeichnung, keine Angabe und kein Wasserzeichen eines Bildgenerators.");
  assert.equal(p[1]!.text, "Ein KI-Modell hat Fehler benannt, die du selbst nachsehen kannst:");
  assert.equal(p[2]!.text, "Wo: person's right hand. fingers appear fused around the wrist");
  assert.equal(p[3]!.text, "Eine von zwei Prüfungen hat Fehler benannt, die andere keine.");
  assert.equal(p[3]!.note, "Eine Schätzung, kein Beweis. In unserem kleinen Test lag diese Antwort bei 0 von 50 gewöhnlichen und 1 von 20 ungewöhnlichen echten Fotos falsch.");
  assert.equal(p[4]!.text, "Was das Bild zeigt (Foto): Two people at a table with candles.");
  assert.equal(p[5]!.text, "Text im Bild: HAPPY BIRTHDAY");
  assert.equal(de("yesMark")[0]!.text, "Ein Wasserzeichen im Bild lautet: „Grok“");
  assert.equal(de("probablyMark")[1]!.text, "Nur eine von zwei Prüfungen hat im Bild das Wasserzeichen eines Bildgenerators gelesen: „Grok“");
  assert.equal(de("yesPost")[0]!.text, "Der Post selbst sagt: „#aiart“");
  assert.equal(de("yesPost")[1]!.text, "Kein KI-Modell hat sich die Pixel angesehen.");
  const c = de("cannotTell");
  assert.match(c[2]!.text, /^Eine Prüfung hat dies benannt\..*: mechanical parts appear fused$/);
  assert.equal(c[4]!.text, "Was das Bild zeigt (3D-Grafik): A machine with pipes in a workshop.");
  assert.equal(rendered(FIXTURE_PICTURE_ANSWERS.yesMark, "en")[0]!.text, "A mark in the picture reads: “Grok”");
});

test("the numbers come from `test`: 42 of 50, 0 of 50 and 1 of 20; without `test` no number at all", () => {
  const all = (a: PictureAnswer, lang: Lang) => flat(a, lang).join("\n");
  assert.match(all(FIXTURE_PICTURE_ANSWERS.cannotTell, "de"), /42 von 50 KI-Bildern/);
  assert.match(all(FIXTURE_PICTURE_ANSWERS.cannotTell, "en"), /42 of 50 AI-made pictures/);
  assert.match(all(FIXTURE_PICTURE_ANSWERS.probably, "de"), /0 von 50 gewöhnlichen/);
  assert.match(all(FIXTURE_PICTURE_ANSWERS.probably, "de"), /1 von 20 ungewöhnlichen/);
  // the numbers follow the field, not a literal in the ui
  const other = { ...FIXTURE_PICTURE_ANSWERS.cannotTell, test: { ai: 60, aiCannotTell: 51, real: 40, realProbably: 2, hard: 10, hardProbably: 3 } };
  assert.match(all(other, "de"), /51 von 60 KI-Bildern/);

  const cannot = answerLines(withoutTest(FIXTURE_PICTURE_ANSWERS.cannotTell), "de");
  assert.equal(cannot.find((l) => l.key === "pc.look.none")!.note, "pc.look.notReal.plain");
  const probably = answerLines(withoutTest(FIXTURE_PICTURE_ANSWERS.probably), "de");
  assert.equal(probably.find((l) => l.key === "pc.look.agree1")!.note, "media.hint");
  for (const name of NAMES) {
    for (const lang of LANGS) {
      for (const line of flat(withoutTest(FIXTURE_PICTURE_ANSWERS[name]), lang)) assert.doesNotMatch(line, /\d+ (of|von) \d+/, `${name} (${lang}): ${line}`);
    }
  }
});

test("wording guards over every line of every canned answer: never real/echt outside the sentences that deny it, no %, quotes in marks, German says Post", () => {
  const REAL = /\b(real|echt|genuine|authentic)\b/i;
  for (const name of NAMES) {
    for (const lang of LANGS) {
      for (const line of (["post", "no-post", "file"] as const).flatMap((context) => answerLines(FIXTURE_PICTURE_ANSWERS[name], lang, context))) {
        const r = lineText(line, lang);
        for (const [s, key] of [[r.text, line.key], [r.note, line.note]] as const) {
          if (s === undefined) continue;
          assert.doesNotMatch(s, /%/, `${name} (${lang}): ${s}`);
          // the only "real" there is: the sentence that says the answer does NOT mean it, and the real photos of the small test
          if (key === "pc.look.notReal" || key === "pc.look.notReal.plain") {
            assert.match(s, /^(That does not mean the picture is real\b|Das heißt nicht, dass das Bild echt ist\b)/, `${name} (${lang}): ${s}`);
            assert.doesNotMatch(s.replace(/^(That does not mean the picture is real|Das heißt nicht, dass das Bild echt ist)/, ""), REAL, `${name} (${lang}): ${s}`);
          } else if (key === "pc.look.probNote") assert.doesNotMatch(s.replace(/unusual real photos|echten Fotos/, ""), REAL, `${name} (${lang}): ${s}`);
          else assert.doesNotMatch(s, REAL, `${name} (${lang}): ${s}`);
          if (lang === "de") {
            assert.doesNotMatch(s, /Beitrag/, `${name}: ${s}`);
            assert.doesNotMatch(s, /Sie können/, `${name}: ${s}`);
          }
        }
      }
    }
  }
  // the mark is quoted in the reader's quotation marks, everywhere it appears
  for (const name of ["yesMark", "probablyMark"] as const) {
    assert.ok(flat(FIXTURE_PICTURE_ANSWERS[name], "de").some((s) => s.includes("„Grok“")), name);
    assert.ok(flat(FIXTURE_PICTURE_ANSWERS[name], "en").some((s) => s.includes("“Grok”")), name);
    for (const lang of LANGS) for (const s of flat(FIXTURE_PICTURE_ANSWERS[name], lang)) assert.doesNotMatch(s, /(^|[^„“])Grok([^“”]|$)/, `${lang}: ${s}`);
  }
  // the headlines never say "real" either
  for (const lang of LANGS) for (const k of ["pc.yes", "pc.probably", "pc.cannot"] as const) assert.doesNotMatch(DICTS[lang][k], /\b(real|echt|genuine|authentic)\b/i);
  // German says what happens: two "Prüfungen", never the word-for-word "Blicke" of the English "looks"
  for (const [k, s] of Object.entries(DICTS.de)) if (k.startsWith("pc.")) assert.doesNotMatch(s, /\bBlick/, k);
  // the pill's accessible name starts with its visible text (voice control: "click Prüfe KI")
  for (const lang of LANGS) assert.ok(DICTS[lang]["pc.check.aria"].startsWith(DICTS[lang]["pc.check"]), lang);
});

test("the 'no evidence' sentence: claimed only when the post was read; without a post the card says so; a file gets none", () => {
  const a = FIXTURE_PICTURE_ANSWERS.cannotTell;
  assert.deepEqual(shape(answerLines(a, "de", "post")).slice(0, 1), ["pc.ev.none"]);
  assert.deepEqual(shape(answerLines(a, "de", "no-post")), ["pc.ev.unread", ...EXPECTED.cannotTell.slice(1)]);
  assert.deepEqual(shape(answerLines(a, "de")), shape(answerLines(a, "de", "no-post")), "the default claims no absence");
  assert.deepEqual(shape(answerLines(a, "de", "file")), EXPECTED.cannotTell.slice(1), "a file: the origin row on the tools page speaks for it");
  assert.equal(lineText(answerLines(a, "de", "no-post")[0]!, "de").text, "Zu diesem Bild hat Contra keinen Post und keinen Artikel gelesen, also auch keine Kennzeichnung und keine Angabe geprüft.");
  assert.equal(answerLines(a, "en", "no-post")[0]!.tone, "neutral");
  // a mark only one look read is quoted as an estimate whatever was read; "no label and no statement" only after reading the post
  assert.deepEqual(shape(answerLines(FIXTURE_PICTURE_ANSWERS.probablyMark, "en", "no-post")).slice(0, 2), ["pc.ev.unread", "pc.look.mark1>media.said.markNote"]);
  assert.deepEqual(shape(answerLines(FIXTURE_PICTURE_ANSWERS.probablyMark, "en", "file")).slice(0, 1), ["pc.look.mark1>media.said.markNote"]);
  // evidence someone can point at: no such sentence in any context
  for (const context of ["post", "no-post", "file"] as const) {
    assert.equal(answerLines(FIXTURE_PICTURE_ANSWERS.yesPost, "en", context).some((l) => l.key.startsWith("pc.ev.")), false, context);
    assert.deepEqual(answerLines(FIXTURE_PICTURE_ANSWERS.timeout, "en", context), [], context);
  }
});

test("other evidence: the platform's label, the file's own data, a statement without words says nothing; quotes are cut at 160 characters", () => {
  const base: PictureAnswer = { outcome: "yes", evidence: [], looks: [] };
  const lines = (evidence: PictureAnswer["evidence"], lang: Lang = "en") => answerLines({ ...base, evidence }, lang);
  assert.deepEqual(shape(lines([{ by: "platform" }])), ["media.fact.post>media.factNote", "pc.look.nobody"]);
  assert.deepEqual(shape(lines([{ by: "file-c2pa" }, { by: "file-iptc" }, { by: "file-tool", quote: "Stable Diffusion" }])),
    ["tools.pic.origin.c2paAi>tools.pic.origin.note", "tools.pic.origin.iptcAi>tools.pic.origin.note", "tools.pic.origin.tool>tools.pic.origin.note", "pc.look.nobody"]);
  assert.equal(lineText(lines([{ by: "file-tool", quote: "Stable Diffusion" }], "de")[0]!, "de").text, "Diese Datei enthält Einstellungen eines KI-Bildwerkzeugs: „Stable Diffusion“");
  assert.deepEqual(shape(lines([{ by: "community-note", quote: "Made with AI" }, { by: "caption", quote: "AI image" }, { by: "page-label", quote: "AI-generated" }])),
    ["media.said.note1>media.said.note", "media.said.caption>media.said.note", "media.said.label>media.said.labelNote", "pc.look.nobody"]);
  assert.deepEqual(shape(lines([{ by: "author" }, { by: "nobody" as never, quote: "x" }])), ["pc.look.nobody"], "an entry that says nothing is left out");
  const long = lineText(lines([{ by: "author", quote: "a".repeat(400) }])[0]!, "en").text;
  assert.ok(long.endsWith("…”") && long.length < 220, long);
});

test("looks: two with signs agree, a late look is named, at most three sign lines, a sign without a place, unknown kinds read as 'picture'", () => {
  const sign = (what: string, where?: string) => (where ? { where, what } : { what });
  const a: PictureAnswer = {
    outcome: "probably", evidence: [],
    looks: [
      { look: "describe", result: "signs", signs: [sign("the shadow falls two ways")] },
      { look: "defects", result: "signs", signs: [sign("six fingers", "left hand"), sign("text is garbled", "sign in the back"), sign("ear melts into hair", "woman's ear")] },
    ],
    description: "A woman at a market.", kind: "landscape" as never,
  };
  const l = answerLines(a, "en", "post");
  assert.deepEqual(shape(l), ["pc.ev.none", "pc.look.signs", "pc.look.what", "tools.pic.where", "tools.pic.where", "pc.look.agree2>media.hint", "pc.shows>pc.shows.note"]);
  assert.equal(lineText(l[2]!, "en").text, "the shadow falls two ways");
  assert.equal(lineText(l[6]!, "en").text, "What the picture shows (picture): A woman at a market.");

  const late: PictureAnswer = { outcome: "cannot_tell", evidence: [], looks: [{ look: "describe", result: "none" }, { look: "defects", result: "no_answer" }], test: FIXTURE_PICTURE_ANSWERS.cannotTell.test };
  assert.deepEqual(shape(answerLines(late, "de", "post")), ["pc.ev.none", "pc.look.none>pc.look.notReal", "pc.look.late"]);
  // one look with signs and nobody else answered: no agree line; the note sits on the last sign line
  const alone: PictureAnswer = { outcome: "probably", evidence: [], looks: [{ look: "defects", result: "signs", signs: [sign("six fingers", "left hand")] }, { look: "describe", result: "no_answer" }], test: FIXTURE_PICTURE_ANSWERS.probably.test };
  assert.deepEqual(shape(answerLines(alone, "en", "post")), ["pc.ev.none", "pc.look.signs", "tools.pic.where>pc.look.probNote", "pc.look.late"]);
});
