/**
 * v0.3 CLAIMS (owner: Team C). Checkable factual sentences in an item = candidates for a fact-check on click.
 *
 * Local and cheap (well under 2 ms for a post): runs for EVERY result via enrich.ts, so it must never cost latency
 * and never touches the network. It does not judge whether a claim is true — only whether a sentence states
 * something about the world that a web search could confirm or contradict.
 *
 *   check-worthy  numbers, percentages, dates, named entities, comparatives, attribution ("according to", "laut"),
 *                 plain "is / are / has / rose / lag bei" statements about the world
 *   never         questions, opinion markers ("I think", "ich finde"), joke tone ("lol", "😂", "/s"),
 *                 calls to action ("Share this", "Teilt das")
 *
 * The sentence the `factual_claim` signal's evidence points to gets a boost (the scorer already found a cue there).
 * Output: at most 3 claims with score ≥ 0.4, strongest first, each a verbatim quote of ≤ 280 chars.
 */
import type { AnalysisInput, AnalysisResult, Claim } from "@contracts";
import type { SeenItem } from "./state";

const MAX_CLAIMS = 3;
const MIN_SCORE = 0.4;
const MAX_LEN = 280;
/** Long articles and transcripts: the first ~6,000 chars are plenty for 3 candidates and keep the cost flat. */
const MAX_INPUT = 6_000;
const MAX_SENTENCES = 60;
const MIN_WORDS = 5;
const EVIDENCE_BOOST = 0.25;

// ── cues (EN + DE) ────────────────────────────────────────────────────────────────────

const NUMBER = /\d|\b(?:million|billion|trillion|thousand|hundred|dozens?|half|twice|doubled|tripled|millionen|milliarden|billionen|tausend|hundert|hälfte|doppelt|verdoppelt|verdreifacht|dreimal)\b/iu;
const PERCENT = /%|\bper ?cent\b|\bprozent\b|\bprozentpunkte?\b/iu;
const DATE =
  /\b(?:1[89]\d\d|20\d\d)\b|\b(?:january|february|march|april|june|july|august|september|october|november|december|januar|februar|märz|juni|juli|oktober|dezember)\b|\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)\b|\b(?:yesterday|last (?:week|month|year)|gestern|letzte[nmr]? (?:woche|monat|jahr)|vergangene[nmr]? (?:woche|monat|jahr))\b/iu;
const COMPARATIVE =
  /\b(?:more than|less than|fewer than|higher than|lower than|larger than|bigger than|smaller than|most|least|highest|lowest|largest|biggest|smallest|record|mehr als|weniger als|höher als|niedriger als|größer als|kleiner als|als je zuvor|am meisten|höchste[nmrs]?|niedrigste[nmrs]?|größte[nmrs]?|kleinste[nmrs]?|meiste[nmrs]?|rekord\w*)\b/iu;
const STATEMENT_EN =
  /\b(?:is|are|was|were|has|have|had|will be|has been|have been|rose|fell|increased|decreased|grew|dropped|declined|doubled|killed|died|won|lost|costs?|cost|earned|reached|caused|banned|passed|signed|announced|confirmed|shot|injured|arrested|charged|sentenced|convicted|attacked|destroyed|launched|released|resigned|elected|approved|rejected)\b/iu;
const STATEMENT_DE =
  /\b(?:ist|sind|war|waren|hat|haben|hatte|hatten|wurde|wurden|wird|werden|liegt|lag|lagen|stieg|stiegen|sank|sanken|beträgt|betrug|kostet|kostete|starben|gewann|verlor|verursachte|verboten|beschlossen|unterzeichnet|angekündigt|bestätigt|erschossen|verletzt|festgenommen|verhaftet|angeklagt|verurteilt|zerstört|gewählt|zurückgetreten|genehmigt|abgelehnt)\b/iu;
const ATTRIBUTION =
  /\b(?:according to|study|studies|report(?:ed|s)?|data|statistics|survey|census|official(?:ly|s)?|researchers?|scientists?|laut|zufolge|studie|studien|bericht(?:et)?|daten|statistik|umfrage|amtlich|offiziell|forscher(?:innen)?|wissenschaftler(?:innen)?)\b/iu;

const QUESTION = /\?\s*["”»)]*\s*$/u;
const OPINION =
  /\b(?:i think|i believe|i feel|i guess|i suppose|i hope|i wish|i fear|i love|i hate|in my (?:opinion|view)|imo|imho|personally|i'm sure|i am sure|ich finde|ich glaube|ich denke|ich meine|ich hoffe|ich wünsche|ich fürchte|ich liebe|ich hasse|meiner meinung nach|meines erachtens|finde ich|glaube ich)\b/iu;
const JOKE = /\b(?:lol|lmao|rofl|haha\w*|hehe\w*|jk|just kidding|xd)\b|(?:^|\s)\/s\b|[😂🤣😜🙃😆😹🤪]/iu;
const CALL_TO_ACTION =
  /^(?:(?:please|bitte|jetzt|now)\s+)?(?:share|retweet|rt|follow|like|subscribe|click|sign|join|vote|buy|order|watch|read|check out|don'?t miss|tag|comment|donate|teilt|teile|teilen sie|folgt|folge|liked|abonniert|abonniere|klickt|klick|unterschreibt|unterschreib|macht mit|wählt|kauft|kauf|bestellt|bestell|schaut|lest|kommentiert|spendet)\b|\b(?:link in (?:bio|comments?)|swipe up|use code|jetzt kaufen|rabattcode|link in der bio)\b/iu;
const NORMATIVE = /\b(?:should|must|need to|ought to|sollte|sollten|soll|müssen|muss)\b/iu;
/** "My friend Anna is visiting Berlin": about the author's own life, not something a web search can check. */
const PERSONAL = /\b(?:i|i'm|i've|my|me|ich|mein|meine|meinen|meinem|meiner|mir|mich)\b/iu;
const HEDGE = /\b(?:maybe|perhaps|might|probably|possibly|vielleicht|wahrscheinlich|eventuell|möglicherweise|könnte)\b/iu;

const DE_WORDS = /\b(?:der|die|das|und|ist|nicht|ein|eine|ich|mit|von|zu|auf|für|sind|wir|sie|den|dem|des|im|wurde|auch)\b/giu;
const EN_WORDS = /\b(?:the|and|is|not|a|an|with|of|to|on|for|are|we|they|this|that|was|were|in|has|have)\b/giu;

/** Abbreviations that end in a dot but do not end a sentence. */
const ABBREVIATION = /(?:\b(?:z\.\s?b|u\.\s?a|d\.\s?h|bzw|ca|vs|etc|nr|dr|prof|mr|mrs|ms|st|jr|sen|gov|no|inkl|vgl|evtl|u\.s|e\.g|i\.e)\.|\b[A-Z]\.)$/iu;

// ── extraction ────────────────────────────────────────────────────────────────────────

interface Sentence {
  /** position in the item's sentence list → stable claim id */
  index: number;
  text: string;
}

export function extractClaims(input: AnalysisInput, result: AnalysisResult): Claim[] {
  const item = input.item;
  const parts = [item.title, item.text, (item as SeenItem).imageText];
  // Videos: what is said is part of the item. Only final sentences (partial ones may still change).
  if (input.kind === "transcript") parts.push(input.transcript.filter((c) => c.isFinal).map((c) => c.text).join(" "));

  const sentences = splitSentences(parts);
  if (!sentences.length) return [];
  const hint = evidenceHint(result);

  const seen = new Set<string>();
  const scored: (Claim & { order: number })[] = [];
  for (const s of sentences) {
    const key = normalize(s.text);
    if (seen.has(key)) continue;
    seen.add(key);
    let score = checkWorthiness(s.text);
    if (score <= 0) continue; // rejected (question, opinion, joke, call to action, too short)
    if (hint && key.includes(hint)) score += EVIDENCE_BOOST;
    score = Math.round(Math.min(1, score) * 100) / 100;
    if (score < MIN_SCORE) continue;
    scored.push({ id: `${item.id}#${s.index}`, text: clipVerbatim(s.text), score, order: s.index });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, MAX_CLAIMS)
    .map(({ id, text, score }) => ({ id, text, score }));
}

/**
 * 0 = not a claim (hard reject). Otherwise the sum of the cues found, minus hedges and "should" statements.
 * Exported for tests and the dev harness.
 */
export function checkWorthiness(sentence: string): number {
  const s = sentence.trim();
  const words = s.split(/\s+/).filter((w) => /\p{L}|\d/u.test(w));
  if (words.length < MIN_WORDS) return 0;
  if (QUESTION.test(s) || OPINION.test(s) || JOKE.test(s) || CALL_TO_ACTION.test(s)) return 0;

  const german = isGerman(s);
  let score = 0;
  if (NUMBER.test(s)) score += 0.35;
  if (PERCENT.test(s)) score += 0.15;
  if (DATE.test(s)) score += 0.15;
  if (COMPARATIVE.test(s)) score += 0.15;
  if ((german ? STATEMENT_DE : STATEMENT_EN).test(s)) score += 0.15;
  if (ATTRIBUTION.test(s)) score += 0.15;
  const entities = namedEntities(s, german);
  if (entities >= 1) score += 0.2;
  if (entities >= 2) score += 0.1; // "in Austin, Texas", "EU and WHO": concrete, searchable

  if (NORMATIVE.test(s)) score -= 0.2;
  if (HEDGE.test(s)) score -= 0.1;
  if (PERSONAL.test(s)) score -= 0.15;
  return Math.max(0.01, score); // still "a sentence", just not check-worthy; 0 is reserved for rejects
}

/**
 * Named entities without a model (a count, capped at 2). English: a capitalized word that is not the first word, or an acronym.
 * German capitalizes every noun, so there only acronyms (EU, WHO, CDU) and runs of two capitalized words count
 * (Olaf Scholz, Deutsche Bahn) — at the sentence start only when the first word is not an article or pronoun.
 */
function namedEntities(s: string, german: boolean): number {
  const letters = s.replace(/[^\p{L}]/gu, "");
  const upper = letters.replace(/[^\p{Lu}]/gu, "").length;
  if (letters.length && upper / letters.length > 0.6) return 0; // shouting, not acronyms
  let n = s.match(/(?<![\p{L}\d])\p{Lu}{2,6}(?![\p{L}\d])/gu)?.length ?? 0;
  const tokens = s.split(/\s+/).map((t) => t.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, "")).filter(Boolean);
  const cap = (t?: string) => Boolean(t && /^\p{Lu}\p{Ll}/u.test(t));
  if (german) {
    for (let i = 0; i < tokens.length - 1 && n < 2; i++) {
      if (i === 0 && DE_STARTERS.has(tokens[0]!.toLowerCase())) continue;
      if (cap(tokens[i]) && cap(tokens[i + 1])) {
        n++;
        i++; // "Olaf Scholz" is one name, not two
      }
    }
  } else {
    n += tokens.slice(1).filter(cap).length;
  }
  return Math.min(2, n);
}

/** Capitalized only because they start the sentence → never the first half of a German name. */
const DE_STARTERS = new Set(["der", "die", "das", "den", "dem", "des", "ein", "eine", "einer", "eines", "einem", "einen", "ich", "du", "er", "es", "wir", "ihr", "sie", "man", "dieser", "diese", "dieses", "jeder", "jede", "alle", "viele", "im", "in", "am", "auf", "laut", "nach", "seit", "mit", "für", "bei", "von", "vor", "unser", "unsere", "mein", "meine", "kein", "keine"]);

function isGerman(s: string): boolean {
  const de = s.match(DE_WORDS)?.length ?? 0;
  const en = s.match(EN_WORDS)?.length ?? 0;
  return de > en || (de === en && /[äöüß]/iu.test(s));
}

function splitSentences(parts: (string | undefined)[]): Sentence[] {
  const out: Sentence[] = [];
  let budget = MAX_INPUT;
  for (const part of parts) {
    if (!part || budget <= 0) continue;
    const text = part.slice(0, budget);
    budget -= text.length;
    for (const line of text.split(/\n+/)) {
      const pieces = line.split(/(?<=[.!?…])["”»)]*\s+(?=\S)/u);
      // Re-join pieces that were cut after an abbreviation ("z. B.", "Dr.", "U.S.").
      const merged: string[] = [];
      for (const p of pieces) {
        const prev = merged.at(-1);
        if (prev !== undefined && ABBREVIATION.test(prev)) merged[merged.length - 1] = `${prev} ${p}`;
        else merged.push(p);
      }
      for (const m of merged) {
        const t = trimDecoration(m);
        if (t) out.push({ index: out.length, text: t });
        if (out.length >= MAX_SENTENCES) return out;
      }
    }
  }
  return out;
}

/** Hashtags, @handles, links and emoji at the edges are not part of the statement. The rest stays verbatim. */
function trimDecoration(s: string): string {
  return s
    .replace(/^(?:\s|[-–—•*>]|[@#][\p{L}\d_]+|\p{Extended_Pictographic}|️)+/u, "")
    .replace(/(?:\s|https?:\/\/\S+|[@#][\p{L}\d_]+|\p{Extended_Pictographic}|️)+$/u, "")
    .trim();
}

/** ≤ 280 chars and still a verbatim prefix: cut at a clause break if one is far enough in, else at a word break. */
function clipVerbatim(s: string): string {
  if (s.length <= MAX_LEN) return s;
  const head = s.slice(0, MAX_LEN);
  const clause = Math.max(head.lastIndexOf(", "), head.lastIndexOf("; "), head.lastIndexOf(": "), head.lastIndexOf(" – "));
  const cut = clause >= 120 ? clause : head.lastIndexOf(" ");
  return (cut > 0 ? head.slice(0, cut) : head).replace(/[\s,;:–-]+$/u, "");
}

/** The `factual_claim` evidence quote, normalized for a substring match (engine snippets end in "…" when cut). */
function evidenceHint(result: AnalysisResult): string | undefined {
  const sig = result.signals.find((s) => s.key === "factual_claim");
  if (!sig || sig.score < 0.3 || !sig.evidence) return undefined;
  const hint = normalize(sig.evidence.replace(/…/g, " "));
  return hint.length >= 4 ? hint : undefined;
}

const normalize = (s: string) => s.toLowerCase().replace(/["“”„»«'’]/g, "").replace(/\s+/g, " ").trim();
