/**
 * The Noul (yes/no) questions we ask Jev — one per text signal.
 * `instructions` comes from contracts/signals.ts (shared wording); `criteria` lives here because it is
 * prompt tuning: it tells the model what counts as a yes and, just as important, what does NOT.
 * Docs: https://docs.typesafe.ai/primitives/noul
 */
import { ARTICLE_SIGNALS, SIGNAL_KEYS, SIGNALS, TOPIC_KEYS, TOPICS, type PostSituation, type SignalKey, type TopicKey } from "@contracts";

export interface NoulQuestion {
  type: "noul";
  instructions: string;
  criteria?: { true: string; false: string };
}

/** Jev only sees text → synthetic_media is left to a future vision branch. */
export const JEV_KEYS = SIGNAL_KEYS.filter((k) => k !== "synthetic_media");

const CRITERIA: Partial<Record<SignalKey, { true: string; false: string }>> = {
  political_content: {
    true: "Mentions governments, parties, politicians, elections, laws, or contested policy topics such as migration or taxes.",
    false: "Everyday, personal, entertainment, or commercial content without a political subject.",
  },
  political_persuasion: {
    true: "Pushes the audience toward a political side: calls to vote, support, oppose, or resist, or emotionally loaded framing of a political subject.",
    false: "Not political, or news-style reporting that describes events or quotes people without the author taking a side, even when the events are violent or controversial.",
  },
  // The next four and `sensationalism` were reworded on 2026-12-08: on the gold set a hostile or dramatic post fired every
  // "hostile" question at once. Each "No when" now names the NEIGHBOURING technique it must not fire on, each "Yes when"
  // names form markers, says "in any language" and carries a German example. Not yet re-measured with the real model.
  fear_framing: {
    true: "Presents a threat, danger, or looming disaster to move the audience (e.g. destruction, invasion, 'before it's too late', harm to your family). The harm is to people, health, safety, home, money or country, in any language ('Stell dir vor, dein Erspartes ist weg').",
    false: "No threat language, or a news-style report of a real event (accident, disaster, conflict) without telling the audience to be afraid. Time pressure or a missed opportunity ('or your chance is gone', 'before it is deleted', 'sonst ist deine Chance vorbei') is urgency, not fear.",
  },
  anger_framing: {
    true: "Outrage vocabulary or an appeal to be outraged, in any language: 'disgrace', 'how dare they', 'makes my blood boil', 'enough is enough', 'you should be furious', 'Schande', 'Frechheit', 'es reicht', 'wo bleibt der Aufschrei'.",
    false: "Calm or merely critical tone. Also no when people are insulted, dehumanised, blamed or accused of secrecy WITHOUT outrage vocabulary; those are other techniques.",
  },
  us_vs_them: {
    true: "BOTH sides are present, in any language: a group the author speaks for ('we', 'our people', 'us on the shop floor', 'wir hier unten') is set against another group ('they', 'those people', 'the elites', 'die da oben'), or the audience is told to pick a side.",
    false: "Only one group is mentioned, criticised, insulted, blamed or suspected, with no 'we' side. Hidden actors in a secrecy claim are not an out-group by themselves. 'They' as an ordinary pronoun.",
  },
  scapegoating: {
    true: "A group is named as the cause of broad problems or of everything that goes wrong, in any language: 'they are to blame for…', 'every problem here is their fault', 'an allem sind die … schuld'.",
    false: "No group is blamed; a specific actor is criticised for one specific, named action; or a group is insulted or dehumanised without being blamed for a problem.",
  },
  urgency_language: {
    true: "Pressures the audience to act or share immediately: 'share before it's deleted', 'act now', 'wake up', 'last chance'.",
    false: "No time pressure, or a genuine date or deadline stated neutrally.",
  },
  sensationalism: {
    true: "At least one form marker is in the wording itself, in any language: hype superlatives ('the most … ever', 'of all time', 'aller Zeiten'), shock or tease words ('shocking', 'bombshell', 'you won't believe', 'unfassbar', 'Schock'), whole words in CAPITALS for emphasis, '!!!', or alarm emoji.",
    false: "The text is frightening, angry, urgent, insulting, blaming or conspiratorial but written in ordinary sentences without those markers; those are other techniques. A serious or dramatic topic alone is not sensational wording.",
  },
  conspiracy_framing: {
    true: "Suggests hidden actors or suppressed truths: 'they don't want you to know', 'the media won't tell you', cover-ups.",
    false: "No claim of secrecy or suppression, or documented wrongdoing reported with a source.",
  },
  factual_claim: {
    true: "States a checkable fact, statistic, or number as true WITHOUT naming a source or linking to one.",
    false: "No factual claim, only opinion or personal experience, or the claim names or links its source.",
  },
  personal_attack: {
    true: "Insults or demeans a specific person (idiot, liar, clown, traitor) instead of addressing what they said or did.",
    false: "Criticises actions or arguments without insulting the person, or contains no criticism.",
  },
  dehumanizing_language: {
    true: "Describes people or a group as animals, vermin, parasites, disease, filth, or otherwise less than human.",
    false: "Such words are absent or refer to actual animals, biology, or objects rather than people.",
  },
  engagement_bait: {
    true: "Asks for likes, shares, follows, tags, or comments as its main purpose, or teases to keep people watching.",
    false: "Shares content without soliciting engagement.",
  },
  commercial_persuasion: {
    true: "Promotes a product, service, course, discount code, or 'link in bio', disclosed or not.",
    false: "Nothing is being sold or promoted.",
  },
  // Contra round 2: reworded. It asks about the FORM of the text only (never who or what wrote it), in any language, with
  // German examples; "No when" names the look-alikes (short, plain or non-native wording, one list, a shop announcement).
  // Not yet measured with the real model on either provider.
  possible_ai_slop: {
    true: "In any language, at least two of these: a stock hook or closer ('Most people don't know this', 'Here's what I learned', 'Let that sink in', 'Die meisten wissen das nicht', 'Lass das mal sacken'); filler phrases without a concrete referent ('in today's fast-paced world', 'unlock your potential', 'in der heutigen schnelllebigen Welt', 'auf das nächste Level'); a numbered or emoji-bullet list whose items are generic; a contrast or triple cadence ('It's not X. It's Y.', 'No X. No Y. Just Z.', 'Kein X. Kein Y. Nur Z.'); a generic closing question ('Thoughts?', 'Was meint ihr?').",
    false: "The post names concrete details of its own: a specific place, person, date, price, product, event or personal experience. Short, plain, clumsy or non-native wording is NOT a yes. One list, one question to readers, one dash or emoji alone is NOT a yes. A shop or organisation announcing something concrete is NOT a yes. Do not guess who or what wrote the text; judge only its form.",
  },
};

/**
 * Four reworded questions also change the question TEXT. That text lives in contracts/signals.ts, where the UI shows it
 * to the reader; the model gets the sharper wording from here. Everything else still asks `SIGNALS[key].question`.
 * Exported for the chat path (ai/llm.ts), which asks the same questions in its prompt.
 */
export const QUESTION_OVERRIDES: Partial<Record<SignalKey, string>> = {
  sensationalism: "Does the author's own wording use hype or shock FORM: superlatives, shock words, capitals for emphasis, or stacked exclamation marks?",
  us_vs_them: "Does this content set a 'we' group against a 'they' group?",
  scapegoating: "Does this content blame a group of people for broad or many unrelated problems?",
  possible_ai_slop:
    "Is this a low-effort template post: wording that would fit almost any topic or author, built from stock hooks, list scaffolding or filler phrases instead of concrete content of its own? Judge only the form of the text. Ignore the author field.",
};

export const JEV_QUESTIONS: Record<string, NoulQuestion> = Object.fromEntries(
  JEV_KEYS.map((key) => [key, { type: "noul" as const, instructions: QUESTION_OVERRIDES[key] ?? SIGNALS[key].question, criteria: CRITERIA[key] }]),
);

/**
 * Contra round 2: what a SENTENCE request asks. `possible_ai_slop` is a form signal of the whole post (a hook, a list and a
 * closer are in different sentences), so its sentence answer was never useful; leaving it out means the longer wording
 * above is paid once per post instead of up to seven times.
 */
export const JEV_SENTENCE_QUESTIONS: Record<string, NoulQuestion> = Object.fromEntries(Object.entries(JEV_QUESTIONS).filter(([key]) => key !== "possible_ai_slop"));

/**
 * Context questions: not signals, but HOW the post is meant. Asked in the same request (whole post only).
 * Measured on real satire/meme accounts: Jev reads everything literally ("like an insane animal" → dehumanizing),
 * but it separates these three dimensions very reliably — including hate dressed up as "just joking".
 */
export const TONE_QUESTIONS = {
  humor: {
    type: "noul",
    instructions: "Is this content a joke, satire, parody, absurdist humor, or a meme rather than a sincere statement?",
    criteria: {
      true: "Clearly comedic, absurd, exaggerated for laughs, a satirical headline, or a meme format.",
      false: "A sincere statement, report, opinion, complaint, or advertisement, even if it is angry or sarcastic in tone.",
    },
  },
  sarcasm: {
    type: "noul",
    instructions: "Does the author use sarcasm or irony, saying the opposite of what they mean, to criticise someone or something?",
    criteria: {
      true: "Mock praise, 'oh great', 'truly heroes', eye-roll emoji, or praise that is obviously meant as criticism.",
      false: "The words are meant literally.",
    },
  },
  targets_group: {
    type: "noul",
    instructions: "Does this content speak negatively about a real group of people (political, ethnic, religious, national, gender, or social group)?",
    criteria: {
      true: "A real-world group of people is attacked, mocked, or blamed.",
      false: "No group is targeted, or the target is the author, a fictional character, an object, an animal, or a single celebrity.",
    },
  },
} satisfies Record<string, NoulQuestion>;

export type ToneKey = keyof typeof TONE_QUESTIONS;

/**
 * v0.3 topic questions: what the post is ABOUT (for the topic dashboard), asked in the same whole-post request.
 * Jev answers every question independently against the same state, so adding them cannot change a technique score,
 * and output is free → a few hundred input tokens per post. Keys are prefixed so they never collide with signal keys.
 * The offline word list in topics.ts stays the fallback (local mode, or when Jev is unreachable).
 */
export const TOPIC_QUESTION_KEYS = TOPIC_KEYS.filter((k) => k !== "other");
export type TopicQuestionKey = `topic_${Exclude<TopicKey, "other">}`;

export const TOPIC_QUESTIONS: Record<string, NoulQuestion> = Object.fromEntries(
  TOPIC_QUESTION_KEYS.map((key) => [
    `topic_${key}`,
    {
      type: "noul" as const,
      instructions: `Is this content mainly or substantially about this topic: ${TOPICS[key].label} (${TOPICS[key].description})?`,
      criteria: {
        true: `A central subject of the content is ${TOPICS[key].label.toLowerCase()}, in any language, even if not named with an obvious keyword.`,
        false: "The topic is absent, only a passing word, or a different meaning of the same word (e.g. Apple the fruit vs. the company, a computer virus vs. an illness).",
      },
    },
  ]),
);

/**
 * Advertising: two context questions, whole post only (ai/ads.ts turns the answers into an `AdNotice`).
 * `ad_disclosed` = does the content itself carry an advertising label; `ad_personal` = is a product recommended in the
 * FORM of a personal tip together with a way to buy it. Both describe the content, never what a person intends.
 * Unmeasured: the thresholds in ai/ads.ts are a first guess.
 */
export const AD_QUESTIONS = {
  ad_disclosed: {
    type: "noul",
    instructions: "Does this content itself say that it is advertising, sponsored, a paid partnership, gifted, or that it contains affiliate links?",
    criteria: {
      true: "A disclosure is present in the text, hashtags or captions, in any language: '#ad', 'Ad', 'Sponsored', 'Paid partnership with', 'gifted', 'affiliate link', 'Anzeige', 'Werbung', 'bezahlte Partnerschaft'.",
      false: "No disclosure wording. A brand or product is only mentioned, or the word 'ad' or 'Anzeige' is used with another meaning (a police report, a display board, talking about an advert).",
    },
  },
  ad_personal: {
    type: "noul",
    instructions: "Is a specific product, brand or service recommended in the form of a personal experience, tip, routine, review or news item, together with a way to buy it?",
    criteria: {
      true: "A first-person testimonial or an editorial-looking text steers the audience to a named product and gives a personal discount code, an affiliate or shop link, or 'link in bio', in any language.",
      false: "The seller's own plain advertisement or shop announcement; a product is mentioned without any way to buy it; or nothing is promoted.",
    },
  },
} satisfies Record<string, NoulQuestion>;

export type AdKey = keyof typeof AD_QUESTIONS;

/**
 * Kind of post: HOW it is written (opinion, real question, news-style report), never whether it is right.
 * Whole post only. The other three kinds reuse answers that are there anyway: `humor` (tone), the advertising notice,
 * and an extracted claim. ai/kind.ts picks a kind only when one answer clearly leads. Unmeasured.
 */
export const KIND_QUESTIONS = {
  kind_opinion: {
    type: "noul",
    instructions: "Is this content mainly the author's own opinion, judgement or prediction rather than a report of facts?",
    criteria: {
      true: "First-person views, evaluations, 'should', or rhetorical questions that assert a view, in any language.",
      false: "Reporting, a real question, an advertisement, or a joke.",
    },
  },
  kind_question: {
    type: "noul",
    instructions: "Is the author really asking for information, advice or recommendations?",
    criteria: {
      true: "A real request for information, advice or recommendations that the author wants answered, in any language.",
      false: "A rhetorical question that makes a point, or no question at all.",
    },
  },
  kind_news: {
    type: "noul",
    instructions: "Is this content a news-style report of an event, written in a neutral register?",
    criteria: {
      true: "Reports an event in a neutral register, with a source, an outlet or a link, in any language.",
      false: "The author takes a side or mainly comments.",
    },
  },
} satisfies Record<string, NoulQuestion>;

export type KindKey = keyof typeof KIND_QUESTIONS;

/**
 * Article-only question, asked only when the WHOLE article text was read (the other side's reply often stands at the
 * end). The answer travels in `AnalysisResult.articleSignals`: not a technique, not part of the level. Unmeasured.
 * The scraper puts a mark such as "Comment." at the start of an opinion piece's text; such a piece is a "no".
 */
export const ARTICLE_QUESTIONS = {
  one_sided: {
    type: "noul",
    instructions: ARTICLE_SIGNALS.one_sided_framing.question,
    criteria: {
      true: "Only one party's view, accusations or quotes are given; the criticised person or group has no reply in the text; or the reporter's own voice uses loaded labels for one side.",
      false: "Both sides are quoted, a reply or 'was approached for comment' is included, or the matter is not disputed (a sports result, the weather, a court verdict, a product test). Also no when the piece is clearly marked as opinion or comment.",
    },
  },
} satisfies Record<string, NoulQuestion>;

export type ArticleQuestionKey = keyof typeof ARTICLE_QUESTIONS;

/**
 * Contra: the context row (code name `situation`, the reader sees "Context"). Four yes/no questions about the situation
 * a post stands in, or about what it asks the reader to do. ai/situation.ts turns the answers into at most ONE
 * `AnalysisResult.situation`, and only when one answer clearly leads.
 * Whole post only, for posts and articles only (ai/jev.ts `wholeQuestions`): never a sentence, a transcript update, a
 * draft or marked text. NEVER spread these into JEV_QUESTIONS: that would put them into every sentence request through
 * JEV_SENTENCE_QUESTIONS.
 * Each "No when" names the neighbouring finding it must not repeat (the politics topic, advertising, engagement bait,
 * the election question). The wording names a situation or what the post does, never a side or an intention.
 * Unmeasured: the gold set is eval/gold/situations.jsonl.
 */
export const SITUATION_QUESTIONS = {
  sit_election: {
    type: "noul",
    instructions: "Is this content about a specific election or referendum: a coming, running or just finished vote by citizens, its candidates, campaign, polls or result?",
    criteria: {
      true: "A concrete election or referendum is named or clearly meant, in any language: a polling day, candidates or parties campaigning for it, polls, a result, a run-off, a call to go and vote in it ('the general election', 'polls open on Thursday', 'Landtagswahl', 'Wahlkampf', 'Stichwahl', 'Volksentscheid', 'geht wählen'). A report on an election result counts.",
      false: "Politics without a citizens' vote: a law, a government decision, a politician's statement, an opinion about a party (that is the politics topic). A vote in a parliament, council, company or union. 'Vote' or 'Wahl' with another meaning: a comment poll, a TV show vote, 'erste Wahl', 'keine Wahl haben'. An election mentioned only in passing.",
    },
  },
  sit_fundraising: {
    type: "noul",
    instructions: "Does this content ask the reader to give money to a cause, a person or an organisation: a donation, a fundraiser or crowdfunding?",
    criteria: {
      true: "The reader is asked to donate or chip in, in any language, often with a link, an account or a target sum ('please donate', 'GoFundMe', 'every pound helps', 'Spendenaufruf', 'Jetzt spenden', 'Spendenkonto').",
      false: "Something is sold: tickets, merchandise, a course, a subscription, a discount code (that is advertising). An investment, trading or 'earn money' offer. A report about a fundraiser that does not ask the reader to give.",
    },
  },
  sit_civic_action: {
    type: "noul",
    instructions: "Does this content call on the reader to take a concrete civic action: sign a petition, join a protest, demonstration or strike, boycott something, or contact a politician?",
    criteria: {
      true: "A named, concrete action outside the platform, in any language ('sign the petition', 'join us on Saturday at the town hall', 'boycott X', 'write to your MP', 'Petition unterschreiben', 'Kommt alle zur Demo', 'Boykottiert …').",
      false: "Asking for likes, shares, comments or follows (that is engagement bait). Buying or donating. A call to vote in an election (that is the election question). A general appeal without a concrete action ('wake up', 'wehrt euch'). A report about a protest or strike that does not ask the reader to join.",
    },
  },
  sit_legal_case: {
    type: "noul",
    instructions: "Is this content about a specific court case, trial, lawsuit or criminal investigation?",
    criteria: {
      true: "A concrete legal process is named or clearly meant, in any language: a charge, an arrest, a trial, a verdict, a sentence, a lawsuit, a police or prosecutors' investigation ('charged with', 'appeared in court', 'jailed', 'sued', 'Anklage', 'Prozess', 'Urteil', 'Staatsanwaltschaft ermittelt').",
      false: "Crime or law as a general subject without a named case. A new law being debated (that is politics). A referee or video review in sport. Legal tips. A joke that only uses the words.",
    },
  },
} satisfies Record<`sit_${PostSituation}`, NoulQuestion>;

export type SituationQuestionKey = keyof typeof SITUATION_QUESTIONS;

/**
 * Contra: the reader's content filter. Two yes/no questions for the two categories no existing answer covers
 * (ai/content-filter.ts turns them into `AnalysisResult.filter`). Politics and War and conflict need no question: they
 * use the topic answers. Whole post only, posts and articles only (ai/jev.ts `wholeQuestions`), never a sentence, a
 * transcript update, a draft or marked text. NEVER spread these into JEV_QUESTIONS.
 * Wording rule: each question describes what the text DOES. No word for a motive, a camp or a person. Each "No when"
 * names what must not fire: reporting, quoting, sharp opinion, fiction, health and education.
 * Unmeasured on both providers. Only in the request while ASK_FILTER (ai/content-filter.ts) is true.
 */
export const FILTER_QUESTIONS = {
  flt_sexual: {
    type: "noul",
    instructions: "Is this content sexually explicit or sexually suggestive: does its text describe, offer or tease sex acts, nudity, pornography or erotic services?",
    criteria: {
      true: "The wording itself is sexual, in any language: an explicit or teasing description of sex acts or of a naked or nearly naked body ('strips off', 'steamy sex scenes', 'oben ohne'), an offer or teaser for adult content or erotic services ('OnlyFans', 'nudes', 'NSFW', 'uncensored version in my bio', 'Erotik', 'Nacktbilder'), or a sexualised description of a person's body.",
      false: "Sex or the body as a subject without sexual wording: health, sex education, contraception, pregnancy, medicine, biology. News reporting, including reports on sexual violence, abuse or a court case. Relationships, dating or love without sexual description. The word 'sex' meaning gender. A swear word or a mild joke that only uses a sexual term. Fashion, sport or swimwear described without sexual wording.",
    },
  },
  flt_violence: {
    type: "noul",
    instructions: "Does this content, in the author's own voice, call for violence against people, describe a group of people as less than human, or praise an attack on people?",
    criteria: {
      true: "The author's own words do at least one of these, in any language: call for, wish for or threaten physical harm or death to a person or a group ('they should all be shot', 'hang them', 'gehören an die Wand gestellt'); describe a group of people as animals, vermin, disease or filth; celebrate or justify a killing, an attack or a massacre ('they got what they deserved', 'more of this, please').",
      false: "Reporting or quoting violence or such words in order to inform, criticise or condemn them. Sharp criticism, anger, insults or blame without a call for harm (other questions cover those). An opinion on war, policing, punishment or self-defence that wishes no harm on people. Criticism of a state, a government, a party, a religion or an idea. Fiction, games, films, sport, music or history. Obvious exaggeration between friends ('I will kill you if you spoil the ending').",
    },
  },
} satisfies Record<string, NoulQuestion>;

export type FilterQuestionKey = keyof typeof FILTER_QUESTIONS;
