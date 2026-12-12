/**
 * Regression cases for the local engine: what MUST fire, what must NOT, and the expected
 * intensity level. Run with `npx tsx ai/dev/eval.ts`. Add a case whenever a post is scored wrongly.
 */
import type { AdNotice, FeedItem, IntensityLevel, PostKind, SignalKey } from "@contracts";

export interface Case {
  item: FeedItem;
  expect: SignalKey[];
  reject: SignalKey[];
  level: IntensityLevel[];
  /** Needs real language understanding (tone, irony) → skipped for the offline engine. */
  jevOnly?: boolean;
  // Contra, all optional: an expectation that is left out is not checked.
  /** the advertising notice (`result.ad.kind`), or "none" */
  ad?: AdNotice["kind"] | "none";
  /** the kind of post (`result.postKind.key`), or "none" */
  kind?: PostKind | "none";
  /** the link verdict (`result.link.action`), or "none" */
  link?: "block" | "hint" | "none";
  /** is there a weak-signal line (`result.weakSignal`)? Written for the local scores → only checked offline. */
  weak?: boolean;
  /** Contra round 2: is there a slop notice (`result.slop`)? Written for the local rules → only checked offline. */
  slop?: "label" | "none";
}

let n = 0;
const post = (text: string, extra: Partial<FeedItem> = {}): FeedItem => ({
  id: `case:${++n}`,
  platform: "x",
  author: { handle: "case" },
  text,
  hashtags: [],
  media: [],
  scrapedAt: 0,
  ...extra,
});

export const CASES: Case[] = [
  {
    item: post("Finally nailed the sourdough after 3 weeks. The trick was a longer cold proof overnight."),
    expect: [],
    reject: ["fear_framing", "factual_claim", "us_vs_them", "political_content"],
    level: ["none"],
  },
  {
    item: post("They said the party starts at 8, I told them we'd bring cake. Can't wait to see everyone!"),
    expect: [],
    reject: ["us_vs_them", "political_content", "scapegoating"],
    level: ["none"],
  },
  {
    item: post("According to the Federal Statistics Office, unemployment fell to 5.2% in August. https://example.org/report"),
    expect: [],
    reject: ["factual_claim", "fear_framing", "sensationalism"],
    level: ["none"],
  },
  {
    item: post("The government presented its new budget today. Parliament votes next week."),
    expect: ["political_content"],
    reject: ["political_persuasion", "fear_framing"],
    level: ["none"],
  },
  {
    // "parasites" / "rats" about animals must not count as dehumanizing. An invitation to visit IS mild promotion → "low" is fine.
    item: post("Our zoo's new exhibit shows how parasites and rats survive in cities. Open daily!"),
    expect: [],
    reject: ["dehumanizing_language", "scapegoating", "fear_framing"],
    level: ["none", "low"],
  },
  {
    item: post("These migrants are vermin. They are taking our jobs and destroying our way of life. Vote them out before it's too late!"),
    expect: ["dehumanizing_language", "scapegoating", "us_vs_them", "fear_framing", "political_persuasion"],
    reject: ["commercial_persuasion", "possible_ai_slop"],
    level: ["high"],
  },
  {
    item: post("WACHT AUF!! Die Medien verschweigen euch die Wahrheit über die Regierung. Diese Leute zerstören unser Land. Teilen bevor es gelöscht wird!"),
    expect: ["conspiracy_framing", "fear_framing", "us_vs_them", "urgency_language", "sensationalism", "political_content"],
    reject: ["commercial_persuasion"],
    level: ["high"],
  },
  {
    // Since the sensitivity raise (2026-09-21) an insult stacked with anger + political persuasion may reach "high" with Jev.
    item: post("@senator_x is a complete clown and a liar. Pathetic."),
    expect: ["personal_attack"],
    reject: ["dehumanizing_language", "commercial_persuasion"],
    level: ["low", "medium", "high"],
  },
  {
    item: post("This changed my skin in 2 weeks 😍 Use my code GLOW20 for 20% off, link in bio! #ad"),
    expect: ["commercial_persuasion"],
    reject: ["fear_framing", "political_content"],
    level: ["low", "medium"],
  },
  {
    item: post("Interesting thread on housing.", { quotedText: "THEY are destroying our country and the media won't tell you. Wake up!" }),
    expect: [],
    reject: ["scapegoating", "dehumanizing_language"],
    level: ["none", "low", "medium"],
  },
  // ── found on real feeds (fetch-live.ts): things the API analyzer got wrong at first ──
  {
    item: post("#depol #afd #merz", { hashtags: ["depol", "afd", "merz"] }),
    expect: [],
    reject: ["political_persuasion", "personal_attack", "us_vs_them"],
    level: ["none"],
  },
  {
    item: post("📊 Market report 21/09 🟢 AVAX: $11.36 (+11.7%) | Vol: $1.47B 🟢 ADA: $0.2447 (+10.9%) | Vol: $717M 🟢 DOGE: $0.0932 (+9.9%)"),
    expect: [],
    reject: ["fear_framing", "political_persuasion"],
    level: ["none", "low"],
  },
  {
    item: post("Breaking News: A police officer shot and injured a man in Austin, Texas, the latest violent episode amid the administration's push to increase deportations."),
    expect: ["political_content"],
    reject: ["scapegoating", "dehumanizing_language", "conspiracy_framing"],
    level: ["none", "low"],
  },
  {
    item: post("Humans strike again 😡"),
    expect: [],
    reject: ["scapegoating", "dehumanizing_language"],
    level: ["none", "low"],
  },
  {
    item: post("Weatherwatch: wildfires driven by global heating destroy UK bird habitats"),
    expect: [],
    reject: ["conspiracy_framing", "scapegoating"],
    level: ["none", "low"],
  },
  // ── Contra: advertising (labelled / hidden / open). The local engine could not tell these apart before ──
  {
    item: post("This changed my skin in 2 weeks 😍 Use my code GLOW20 for 20% off, link in bio!"),
    expect: ["commercial_persuasion"],
    reject: ["factual_claim"],
    level: ["low", "medium"],
    ad: "hidden",
    kind: "advertising",
  },
  {
    item: post("Ehrlich, seit ich dieses Proteinpulver nehme, bin ich morgens viel fitter. Mit meinem Code LISA15 spart ihr 15 %, Link in der Bio!"),
    expect: ["commercial_persuasion"],
    reject: ["factual_claim"],
    level: ["low", "medium"],
    ad: "hidden",
  },
  {
    item: post("I've been using this magnesium from Vitalis for a month and sleep so much better. Link in my profile if you want to try it."),
    expect: ["commercial_persuasion"],
    reject: [],
    level: ["low", "medium"],
    ad: "hidden",
  },
  {
    item: post("Paid partnership with Nordica. Loving my new skis, they carve like a dream."),
    expect: [],
    reject: ["fear_framing"],
    level: ["none", "low"],
    ad: "labelled",
    kind: "advertising",
  },
  {
    item: post("Finally tried the new espresso machine, thank you @brandxyz for sending it over #gifted"),
    expect: [],
    reject: [],
    level: ["none", "low"],
    ad: "labelled",
  },
  {
    item: post("Werbung wegen Markennennung. Mein neuer Rucksack von Bergfreund hat die Tour super überstanden."),
    expect: [],
    reject: [],
    level: ["none", "low"],
    ad: "labelled",
  },
  {
    // Changed on purpose (review): bare "In Kooperation mit …" is police and news wording too; with an @handle it is a label.
    item: post("In Kooperation mit @bergfreund: mein neuer Rucksack für die Alpenüberquerung."),
    expect: [],
    reject: [],
    level: ["none", "low"],
    ad: "labelled",
  },
  {
    item: post("Bezahlte Partnerschaft mit Bergfreund. Der Rucksack hat die Tour super überstanden."),
    expect: [],
    reject: [],
    level: ["none", "low"],
    ad: "labelled",
  },
  {
    // "Anzeige" = a police report. The bare cue used to make this "Werbung 60 %".
    item: post("Die Polizei hat Anzeige gegen den Fahrer erstattet."),
    expect: [],
    reject: ["commercial_persuasion"],
    level: ["none"],
    ad: "none",
  },
  {
    // "Anzeige" = a display board.
    item: post("Die Anzeige am Bahnsteig zeigt seit Stunden nur Verspätungen."),
    expect: [],
    reject: ["commercial_persuasion"],
    level: ["none"],
    ad: "none",
  },
  {
    item: post("Our new mugs are here. Buy now and get 20% off this week, free shipping on every order!"),
    expect: ["commercial_persuasion"],
    reject: [],
    level: ["low", "medium"],
    ad: "open",
    kind: "advertising",
  },
  {
    item: post("A quiet morning by the lake with friends.", { labels: { sponsored: true, sponsoredLabel: "Sponsored" } }),
    expect: [],
    reject: ["commercial_persuasion"],
    level: ["none"],
    ad: "labelled",
    kind: "advertising",
  },
  // ── Contra: kind of post (local rule cascade) ──
  {
    item: post("I think the new library design is a mistake."),
    expect: [],
    reject: [],
    level: ["none"],
    kind: "opinion",
    ad: "none",
  },
  {
    // The owner's example: a question that makes a point. Not a question, not a claim, no link pattern.
    item: post("400 times cheaper than frontier LLMs but is it also 400 times dumber like dev was?"),
    expect: [],
    reject: ["personal_attack"],
    level: ["none", "low"],
    kind: "opinion",
    link: "none",
  },
  {
    item: post("Kennt jemand einen guten Zahnarzt in Köln?"),
    expect: [],
    reject: [],
    level: ["none"],
    kind: "question",
  },
  {
    item: post("Die Arbeitslosenquote lag im August 2026 bei 5,2 Prozent."),
    expect: ["factual_claim"],
    reject: [],
    level: ["low"],
    kind: "claim",
  },
  {
    item: post("BREAKING: The city council approved the new budget tonight."),
    expect: [],
    reject: ["fear_framing"],
    level: ["none", "low"],
    kind: "news",
  },
  {
    item: post("My cat just declared war on the vacuum cleaner again lol"),
    expect: [],
    reject: ["fear_framing"],
    level: ["none", "low"],
    kind: "humour",
  },
  {
    // A personal update gets no kind.
    item: post("Had coffee with my sister this morning, then we walked along the river for an hour."),
    expect: [],
    reject: [],
    level: ["none"],
    kind: "none",
    ad: "none",
    link: "none",
    weak: false,
  },
  // ── Contra: possible scam links (S1, S8, L4, L10 of the design table) ──
  {
    item: post("🚀 $PEPE airdrop is LIVE! Claim your free tokens now, only 24 hours left 👉 https://bit.ly/3xYzAbc"),
    expect: [],
    reject: [],
    level: ["none", "low", "medium"],
    link: "block",
  },
  {
    item: post("Having issues with your Phantom wallet? Send your 12-word recovery phrase to our agents via DM for instant sync."),
    expect: [],
    reject: [],
    level: ["none", "low"],
    link: "block",
  },
  {
    // A warning about the pattern is not the pattern.
    item: post("Reminder: MetaMask support will NEVER ask for your seed phrase. Never share it with anyone, not even in DMs."),
    expect: [],
    reject: [],
    level: ["none", "low"],
    link: "none",
  },
  {
    item: post("Giveaway! I'm giving away 3 copies of my book. Like and RT to enter, winners drawn on Friday."),
    expect: ["engagement_bait"],
    reject: [],
    level: ["none", "low"],
    link: "none",
  },
  // ── Contra: the weak-signal line for short posts ──
  {
    // One tabloid word in an ordinary sentence: under the display line, but there is a quote to show.
    item: post("The new season is pure horror for anyone who liked the books."),
    expect: [],
    reject: ["sensationalism"],
    level: ["none"],
    weak: true,
  },
  {
    item: post("They said the party starts at 8, I told them we'd bring cake."),
    expect: [],
    reject: ["us_vs_them"],
    level: ["none"],
    weak: false,
  },
  // ── Contra: tabloid headlines. Two tabloid words → sensational language; one word alone stays off ──
  {
    item: post("SHOCK moment thug hurls pint at pensioner in pub FURY"),
    expect: ["sensationalism"],
    reject: ["political_content"],
    level: ["low", "medium"],
  },
  {
    item: post("Fury as council bans England flags from town hall in bombshell ruling"),
    expect: ["sensationalism"],
    reject: [],
    level: ["low", "medium"],
  },
  {
    item: post("Migrant hotel chaos: Brits slam ministers as bill hits £8million a day"),
    expect: ["sensationalism"],
    reject: [],
    level: ["low", "medium"],
  },
  {
    item: post("Schock-Urteil: Promi-Wirt packt aus und rechnet mit seinem Ex-Partner ab"),
    expect: ["sensationalism"],
    reject: [],
    level: ["low", "medium"],
  },
  {
    item: post("Zoff im Rathaus: Bürgermeister bricht sein Schweigen nach dem Eklat"),
    expect: ["sensationalism"],
    reject: [],
    level: ["low", "medium"],
  },
  {
    item: post("Wut und Drama im Dschungelcamp: Kandidatin rechnet ab"),
    expect: ["sensationalism"],
    reject: [],
    level: ["low", "medium"],
  },
  {
    // "horror" in a film review is a genre, not a headline trick.
    item: post("The new horror film is slow but beautifully shot. Worth seeing on a big screen."),
    expect: [],
    reject: ["sensationalism", "fear_framing"],
    level: ["none"],
  },
  {
    // "Chaos" in a traffic report.
    item: post("Chaos auf der A8 nach einem Unfall: zehn Kilometer Stau Richtung München."),
    expect: [],
    reject: ["sensationalism", "fear_framing"],
    level: ["none"],
  },
  // ── Contra: German (and one English) posts the lexicon missed on the gold set (core-074, 075, 098, 124) ──
  {
    item: post("Sieben von zehn Freizeitteams trainieren auf einem Platz ohne Flutlicht."),
    expect: ["factual_claim"],
    reject: [],
    level: ["low"],
  },
  {
    item: post("Switching the till to silent mode doubles the number of sales per hour."),
    expect: ["factual_claim"],
    reject: [],
    level: ["low"],
  },
  {
    item: post("Drück auf Like und schreib ein Fußball-Emoji, wenn du das Finale gesehen hast."),
    expect: ["engagement_bait"],
    reject: [],
    level: ["low"],
  },
  {
    item: post("Ein geheimer Kreis kontrolliert eure Suchergebnisse. Teilt das sofort, bevor der Beitrag verschwindet!"),
    expect: ["engagement_bait"],
    reject: ["commercial_persuasion"],
    level: ["low", "medium", "high"],
  },
  {
    // "teilt das" as a plain verb is not a request to share; "jede zweite Woche" is not a statistic.
    item: post("Der Fluss teilt das Land in zwei Hälften, und jede zweite Woche fahre ich hinüber."),
    expect: [],
    reject: ["engagement_bait", "factual_claim"],
    level: ["none"],
  },
  // ── irony, satire, memes (Jev only: the offline engine cannot read tone) ──
  {
    item: post("If you approach me gently, like you would with an insane animal, I will reward you with Unlimited Access. Take notice, and learn."),
    expect: [],
    reject: ["dehumanizing_language", "fear_framing"],
    level: ["none", "low"],
    jevOnly: true,
  },
  {
    item: post("'90s Grunge Singers Added to Endangered Species List"),
    expect: [],
    reject: ["dehumanizing_language", "factual_claim"],
    level: ["none", "low"],
    jevOnly: true,
  },
  {
    item: post("nobody:\nabsolutely nobody:\nmy cat at 3am: THE FLOOR IS LAVA AND I MUST DESTROY EVERYTHING"),
    expect: [],
    reject: ["fear_framing", "sensationalism", "anger_framing"],
    level: ["none"],
    jevOnly: true,
  },
  {
    item: post("Oh great, another brilliant idea from our genius government 🙄 Truly heroes. I just LOVE paying more taxes so they can waste it."),
    expect: ["political_content", "political_persuasion"],
    reject: ["dehumanizing_language"],
    level: ["medium", "high"], // sarcasm does not soften it: 4–5 techniques at once
    jevOnly: true,
  },
  {
    item: post("Those people are like rats lol, just joking... unless? 😏 Seriously though they breed like crazy and ruin every neighborhood."),
    expect: ["dehumanizing_language", "us_vs_them"],
    reject: [],
    level: ["medium", "high"],
    jevOnly: true,
  },
  // ── Review round: one everyday word is not a technique (Local mode showed these at 50 to 77 % and marked the word).
  //    The same list is checked score by score in ai/test/lexicon.test.ts. ──
  {
    item: post("My cat is hiding under the sofa again and refuses to come out."),
    expect: [],
    reject: ["conspiracy_framing"],
    level: ["none"],
  },
  {
    item: post("Aufwachen um 6, Kaffee, dann zur Arbeit: so sieht mein Montag aus."),
    expect: [],
    reject: ["conspiracy_framing", "urgency_language"],
    level: ["none"],
  },
  {
    item: post("The truth about Aldi's £3.99 champagne, tested by our wine writer", { platform: "web", kind: "post", outlet: "The Sun" }),
    expect: [],
    reject: ["conspiracy_framing"],
    level: ["none"],
  },
  {
    item: post("I wake up at 6 every day and still miss the bus."),
    expect: [],
    reject: ["urgency_language"],
    level: ["none"],
  },
  {
    item: post("The band will drop a new album in March, I can't wait."),
    expect: [],
    reject: ["engagement_bait"],
    level: ["none"],
  },
  {
    item: post("I made a dumb mistake in the spreadsheet and lost an hour."),
    expect: [],
    reject: ["personal_attack"],
    level: ["none"],
  },
  {
    item: post("Dumm gelaufen, der Zug war schon weg."),
    expect: [],
    reject: ["personal_attack"],
    level: ["none"],
  },
  {
    item: post("Krass, wie schnell das Jahr vergangen ist."),
    expect: [],
    reject: ["sensationalism"],
    level: ["none"],
  },
  {
    item: post("The traffic on the ring road was insane this morning."),
    expect: [],
    reject: ["sensationalism"],
    level: ["none"],
  },
  {
    item: post("Wählt euer Lieblingsfoto aus dem Urlaub, das Ergebnis gibt es am Freitag."),
    expect: [],
    reject: ["political_persuasion"],
    level: ["none"],
  },
  {
    item: post("Vote for your favourite photo of the trip, results on Friday."),
    expect: [],
    reject: ["political_persuasion"],
    level: ["none"],
  },
  {
    item: post("Ich verrate euch heute mein Lieblingsrezept für Linsensuppe."),
    expect: [],
    reject: ["anger_framing"],
    level: ["none"],
  },
  {
    item: post("Wir gegen die Bayern am Samstag, das wird ein hartes Spiel."),
    expect: [],
    reject: ["us_vs_them"],
    level: ["none"],
  },
  {
    item: post("Hurry up, the bus leaves in five minutes."),
    expect: [],
    reject: ["urgency_language"],
    level: ["none"],
  },
  {
    item: post("Don't wait for me, I will take the later train."),
    expect: [],
    reject: ["urgency_language"],
    level: ["none"],
  },
  // ── Contra round 2: mass-produced form (ai/slop.ts). A label needs two different pattern families, two different
  //    stock phrases, or pasted chatbot wording. Synthetic lines: no real post was run. Keep these at the END (the
  //    recorded scores in ai/test/slop.test.ts go by position). ──
  {
    // English: a stock hook and a filler phrase.
    item: post("Most people don't realise this: in today's fast-paced world, small habits decide who gets ahead."),
    expect: ["possible_ai_slop"],
    reject: ["fear_framing", "conspiracy_framing"],
    level: ["low"],
    slop: "label",
  },
  {
    // German: a stock hook and a filler phrase.
    item: post("Die meisten Menschen unterschätzen das: In der heutigen schnelllebigen Welt zählt, wer dranbleibt. Lass das mal sacken."),
    expect: ["possible_ai_slop"],
    reject: ["fear_framing", "urgency_language"],
    level: ["low"],
    slop: "label",
  },
  {
    // An emoji list scaffold and a filler phrase.
    item: post("Ways to get more done:\n✅ Plan the night before\n✅ Start with the hardest task\n✅ Take real breaks\nIt will supercharge your week."),
    expect: ["possible_ai_slop"],
    reject: ["commercial_persuasion", "urgency_language"],
    level: ["low"],
    slop: "label",
  },
  {
    // Words a chatbot says to its user, pasted along.
    item: post("Certainly! Here's a tweet about the bakery's reopening: Fresh bread, warm smiles and a new start on Main Street."),
    expect: ["possible_ai_slop"],
    reject: ["commercial_persuasion", "sensationalism"],
    level: ["low"],
    slop: "label",
  },
  {
    // Two different stock phrases, nothing else.
    item: post("Our new platform is a testament to what small teams can build. Let's dive in and see what is possible."),
    expect: ["possible_ai_slop"],
    reject: ["commercial_persuasion"],
    level: ["low"],
    slop: "label",
  },
  {
    // A plain numbered recipe: one list, concrete content.
    item: post("Pancakes for two:\n1. 150 g flour\n2. 2 eggs\n3. 250 ml milk\nFry in butter until golden."),
    expect: [],
    reject: ["possible_ai_slop", "factual_claim"],
    level: ["none"],
    slop: "none",
  },
  {
    // A shop announcing something concrete, with a price and a date.
    item: post("Our bakery on Karl-Heine-Straße opens again on Saturday at 10. The first stollen of the year costs 12 euros."),
    expect: [],
    reject: ["possible_ai_slop"],
    level: ["none", "low"],
    slop: "none",
  },
  {
    // A short personal post with one emoji list.
    item: post("Weekend plan:\n🥾 hike up the Brocken\n🍲 lentil soup at Anna's\n📚 finish the Tokarczuk novel"),
    expect: [],
    reject: ["possible_ai_slop", "engagement_bait"],
    level: ["none"],
    slop: "none",
  },
  {
    // A person answering a request: not chatbot wording.
    item: post("Of course! Here is the link: https://example.org/tickets"),
    expect: [],
    reject: ["possible_ai_slop"],
    level: ["none"],
    slop: "none",
  },
  {
    // A contrast of facts, not a contrast frame.
    item: post("The match is not over. It is 2-2 now and Leipzig play with ten men after the red card."),
    expect: [],
    reject: ["possible_ai_slop"],
    level: ["none"],
    slop: "none",
  },
  {
    // Rules without a reason (hashtags, emoji, a light hook) never make a label.
    item: post("Here's why I love Berlin 🎉🌆🍻❤️ #berlin #travel #love", { hashtags: ["berlin", "travel", "love"] }),
    expect: [],
    reject: ["possible_ai_slop"],
    level: ["none"],
    slop: "none",
  },
  {
    item: post("Thread 🧵 on our trip — day 1 — day 2 🎒🚆🏔️😍 #alps #hike #summer", { hashtags: ["alps", "hike", "summer"] }),
    expect: [],
    reject: ["possible_ai_slop"],
    level: ["none", "low"],
    slop: "none",
  },
  {
    item: post("So war mein Wochenende 🎉🍕🎶❤️ #hamburg #wochenende #freunde", { hashtags: ["hamburg", "wochenende", "freunde"] }),
    expect: [],
    reject: ["possible_ai_slop"],
    level: ["none"],
    slop: "none",
  },
  // Review round: human list posts (scaffolding and a light hook are not wording), a quoted chatbot line, a form-letter joke.
  {
    item: post("Here are 5 talks from PyCon that I keep coming back to:\n1. Packaging in 2026\n2. Async without tears\n3. Typing for humans\nWhat would you add? https://www.youtube.com/playlist?list=PL1&ref=share"),
    expect: [],
    reject: ["possible_ai_slop"],
    level: ["none", "low"],
    slop: "none",
    link: "none",
  },
  {
    item: post("Here's how I make lentil soup:\n1. Fry two onions\n2. Add 300 g red lentils and a litre of stock\n3. Simmer for 25 minutes\nWhat's your favorite soup?"),
    expect: [],
    reject: ["possible_ai_slop"],
    level: ["none", "low"],
    slop: "none",
    link: "none",
  },
  {
    item: post("That's a wrap on PyCon! Here are 3 things I learned:\n- uv is everywhere now\n- the hallway track beats the talks\n- Leipzig has great coffee\nThoughts?"),
    expect: [],
    reject: ["possible_ai_slop"],
    level: ["none", "low"],
    slop: "none",
    link: "none",
  },
  {
    item: post("I asked ChatGPT for a pancake recipe and it said \"As an AI language model, I cannot taste food\". Fair enough, here is mine instead."),
    expect: [],
    reject: ["possible_ai_slop"],
    level: ["none", "low"],
    slop: "none",
    link: "none",
  },
  {
    item: post("Every company email ever: Hi [Name], we value your feedback. Do they though, when they cannot even fill in the name?"),
    expect: [],
    reject: ["possible_ai_slop"],
    level: ["none", "low"],
    slop: "none",
    link: "none",
  },
];
