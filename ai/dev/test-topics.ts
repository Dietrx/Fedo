/** Offline synthetic cases. Exact-set accuracy and macro-F1 include the fallback "other" class. */
import assert from "node:assert/strict";
import { TOPIC_KEYS, type AnalysisInput, type FeedItem, type TopicKey } from "@contracts";
import { classifyTopics } from "../topics";

type TopicItem = FeedItem & { imageText?: string };
type Sample = [expected: TopicKey | TopicKey[], text: string, fields?: Partial<TopicItem>, spoken?: string];
const samples: Sample[] = [
  ["politics", "Voters head to the polls after a short election campaign."],
  ["politics", "Im Bundestag beginnt die Debatte über den Gesetzentwurf."],
  ["politics", "The prime minister named a new cabinet on Friday."],
  ["politics", "Die Wahlbeteiligung lag diesmal deutlich höher."],
  ["politics", "Die CDU stellt ihre Kandidaten vor."],
  ["migration", "The city added places for refugees seeking asylum."],
  ["migration", "Die Ausländerbehörde hat mehr Termine für Aufenthaltstitel freigeschaltet."],
  ["migration", "People described their experiences with the deportation process."],
  ["migration", "Beim Sprachkurs treffen sich Geflüchtete aus verschiedenen Ländern."],
  ["climate", "The heatwave broke an overnight temperature record."],
  ["climate", "Der Klimawandel verändert den Beginn der Pollensaison."],
  ["climate", "The offshore wind farm began generating renewable energy."],
  ["climate", "Im Naturschutzgebiet werden Flächen für die Artenvielfalt renaturiert."],
  ["economy", "A rise in grocery prices pushed inflation higher this month."],
  ["economy", "Die Gewerkschaft verhandelt über höhere Löhne."],
  ["economy", "Factory workers heard about layoffs at the morning shift change."],
  ["economy", "Die Mieten stiegen, obwohl mehr Wohnungen frei wurden."],
  ["health", "The clinic is offering a measles vaccine this weekend."],
  ["health", "Die Krankenkasse verlängert die Kostenübernahme für Psychotherapie."],
  ["health", "The flu virus spreads easily in crowded indoor spaces."],
  ["health", "Bei der Vorsorgeuntersuchung wurde mein Blutdruck gemessen."],
  ["conflict", "Negotiators agreed to a ceasefire after a week of shelling."],
  ["conflict", "Die Waffenruhe wurde nach einem Luftangriff unterbrochen."],
  ["conflict", "Military units withdrew from the front line overnight."],
  ["conflict", "Das Militär verlegt Truppen in die Grenzregion."],
  ["tech_ai", "Apple unveiled a smaller MacBook at its product event."],
  ["tech_ai", "Apple stellt ein neues Betriebssystem vor."],
  ["tech_ai", "The computer virus spread through an email attachment."],
  ["tech_ai", "Ein Sprachmodell läuft jetzt lokal auf meinem Smartphone."],
  ["tech_ai", "The cybersecurity team isolated the infected laptop."],
  ["crypto_finance", "The fund disclosed its holdings in a new Bitcoin ETF."],
  ["crypto_finance", "Der Sparplan investiert monatlich in einen Aktienfonds."],
  ["crypto_finance", "Long-term investors are moving from stocks into bonds."],
  ["crypto_finance", "Die Rendite der Anleihen ist diese Woche gestiegen."],
  ["science", "The telescope captured a bright exoplanet during transit."],
  ["science", "Das Forschungsteam hat eine neue Methode für die Quantenphysik veröffentlicht."],
  ["science", "The university published a peer-reviewed paper on the experiment."],
  ["science", "Am Samstag hebt eine Rakete für die Raumfahrtmission ab."],
  ["society", "The library is hosting a discussion on gender identity."],
  ["society", "In der Gemeinde findet ein Treffen zum interreligiösen Dialog statt."],
  ["society", "The police released figures on burglaries in the city."],
  ["society", "Die Ausstellung beschäftigt sich mit Rassismus im Alltag."],
  ["sports", "The striker scored in the final minute of the football match."],
  ["sports", "Beim Tennis gewann sie den zweiten Satz im Tiebreak."],
  ["sports", "The basketball team reached the playoffs."],
  ["sports", "Der Verein freut sich über den Aufstieg in die Bundesliga."],
  ["entertainment", "The film festival announced its opening-night premiere."],
  ["entertainment", "Die Band spielt beim Konzert ihr komplettes neues Album."],
  ["entertainment", "The studio released a trailer for its new video game."],
  ["entertainment", "Die Schauspielerin spricht über ihre nächste Rolle im Kino."],
  ["lifestyle", "Add a grated apple and some cinnamon to the muffin batter."],
  ["lifestyle", "Das Rezept für den Apfelkuchen kommt von meiner Oma."],
  ["lifestyle", "Here is what I packed for a weekend road trip."],
  ["lifestyle", "Mein Outfit für den Frühling besteht aus Secondhand-Kleidung."],
  ["lifestyle", "I finished my strength training routine before work."],
  ["other", "I left the blue one on the windowsill."],
  ["other", "Danke für gestern. Ich melde mich später."],
  ["other", "Virus?"],
  ["other", "Apple. Apple. Apple."],
  ["other", "Die Gründungsfeier beginnt um sechs."],
  ["other", "Their bios have changed again."],
  ["other", ""],
  ["other", "The wildlife photographer followed the migration of swallows."],
  ["other", "The office party was yesterday."],
  ["politics", "The updated schedule is below.", { title: "Parliament sets a date for the referendum" }],
  ["tech_ai", "", { outlet: "r/cybersecurity" }],
  ["climate", "", { hashtags: ["#ClimateChange"] }],
  ["migration", "Dazu hier der Ausschnitt.", { quotedText: "Das Asylverfahren dauert mehrere Monate." }],
  ["society", "", { captions: "Das Museum lädt zu einer Diskussion über Religionsfreiheit ein." }],
  ["entertainment", "", {}, "The documentary premieres at a film festival tomorrow."],
  ["sports", "", { imageText: "FUSSBALL BUNDESLIGA" }],
  [["health", "science"], "A peer-reviewed study tested the vaccine in a clinical trial."],
  [["politics", "migration"], "Das Parlament debattiert über den Familiennachzug für Geflüchtete."],
  [["tech_ai", "crypto_finance"], "The open-source software connects your Bitcoin wallet to the dashboard."],
  [["climate", "economy"], "Renewable energy costs fell while electricity prices pushed up inflation."],
];

const coverageCases: Sample[] = [
  ["politics", "Im Stadtrat wurde der Haushaltsantrag angenommen."],
  ["economy", "The warehouse is cutting jobs in September."],
  ["health", "Der Hausarzt hat heute seine Sprechstunde abgesagt."],
  ["science", "Der Satellit schickt Aufnahmen vom Saturn."],
  ["sports", "Die Stürmerin traf in der Nachspielzeit."],
  ["lifestyle", "Im Schrebergarten habe ich schon die Tomaten gepflanzt."],
  ["tech_ai", "Apple will roll out a patch for its phones tomorrow."],
  ["lifestyle", "These apples are great for making cider."],
  ["other", "Apples were her first choice."],
  ["health", "Ein Virus kann Fieber und Husten auslösen."],
  ["tech_ai", "A virus locked the files on my desktop."],
  ["entertainment", "Wir schauen heute Abend Krieg der Sterne."],
  [["entertainment", "conflict"], "Beim Filmabend lief Krieg der Sterne. Danach las ich über den Krieg im Sudan."],
  ["politics", "Vor der Wahl stellen sich die Spitzenkandidatinnen vor."],
  ["other", "Bei der Farbe hast du freie Wahl."],
  ["other", "Diese Farbe ist für mich keine Wahl."],
  ["tech_ai", "", { hashtags: ["#AIForTeachers"] }],
  ["society", "", { hashtags: ["#gleichberechtigungjetzt"] }],
  ["migration", "", { hashtags: ["#migrationspolitik"] }],
  ["sports", "Heute nur unterwegs #frauenfussball"],
  ["entertainment", "#KriegDerSterne", { hashtags: ["#KriegDerSterne"] }],
  ["other", "", { hashtags: ["#freie", "#Wahl"] }],
  ["other", "Das war mein erster Versuch. Irgendwie kriegen wir es hin."],
  ["entertainment", "War das dein erstes Konzert?"],
  ["conflict", "Although the war has ended, nobody has been able to return home."],
  ["climate", "", { hashtags: ["#solarpanels"] }],
  ["entertainment", "We finally watched another Doctor Who episode."],
  ["entertainment", "We finally watched the War of the Worlds adaptation."],
  ["other", "The patient gardener waited for spring."],
];

function inputFor(text: string, fields: Partial<TopicItem> = {}, spoken?: string): AnalysisInput {
  const item: TopicItem = { id: "x:synthetic", platform: "x", author: { handle: "example" }, text, hashtags: [], media: [], scrapedAt: 0, ...fields };
  return spoken === undefined ? { kind: "post", item }
    : { kind: "transcript", item, transcript: [{ itemId: item.id, text: spoken, t: 0, isFinal: true, source: "stt" }] };
}

let correct = 0;
const regressions: string[] = [];
const counts = Object.fromEntries(TOPIC_KEYS.map((key) => [key, { expected: 0, predicted: 0, correct: 0 }])) as
  Record<TopicKey, { expected: number; predicted: number; correct: number }>;

const cases = [...samples, ...coverageCases];
for (const [i, [label, text, fields, spoken]] of cases.entries()) {
  const expected = new Set(Array.isArray(label) ? label : [label]);
  const input = inputFor(text, fields, spoken);
  const scores = classifyTopics(input);
  const counted = scores.filter(({ score }) => score >= 0.5).map(({ key }) => key);
  const predicted = new Set<TopicKey>(counted.length ? counted : ["other"]);
  assert.deepEqual(classifyTopics(input), scores, "Classification should be deterministic");
  assert.ok(scores.length <= 3 && scores.every(({ score }, i) => score >= 0.35 && score <= (scores[i - 1]?.score ?? 1)));
  assert.equal(scores.some(({ key }) => key === "other"), false, "Unmatched items should return no scores");
  if (predicted.size === expected.size && [...expected].every((key) => predicted.has(key))) correct++;
  else {
    const mismatch = `Expected ${[...expected]}, got ${[...predicted]} — ${text || spoken || JSON.stringify(fields)}`;
    console.log(mismatch);
    if (i >= samples.length) regressions.push(mismatch);
  }
  for (const key of expected) counts[key].expected++;
  for (const key of predicted) {
    counts[key].predicted++;
    if (expected.has(key)) counts[key].correct++;
  }
}

assert.ok(samples.length >= 50 && TOPIC_KEYS.every((key) => counts[key].expected >= 3));
const macroF1 = TOPIC_KEYS.reduce((sum, key) => {
  const { expected, predicted, correct } = counts[key];
  return sum + 2 * correct / (expected + predicted);
}, 0) / TOPIC_KEYS.length;
console.log(`${cases.length} synthetic cases · accuracy ${(correct / cases.length).toFixed(3)} · macro-F1 ${macroF1.toFixed(3)}`);
if (macroF1 < 0.8) process.exitCode = 1;
assert.deepEqual(regressions, [], "Coverage and ambiguity regressions should pass at the dashboard threshold");

const election = classifyTopics(inputFor("Election"));
const corroborated = classifyTopics(inputFor("The election took place in parliament."));
assert.ok((corroborated[0]?.score ?? 0) > (election[0]?.score ?? 0), "Independent cues should reinforce each other");
assert.deepEqual(classifyTopics(inputFor("Election", { title: "Election", quotedText: "Election" })), election,
  "Repeating a cue across sources should not raise confidence");
assert.equal(classifyTopics(inputFor("The election, an asylum case, a missile strike and the climate crisis.")).length, 3,
  "Only the strongest three topics should be returned");

assert.deepEqual(classifyTopics(inputFor("Heute #ClimateChange", { hashtags: ["#ClimateChange"] })),
  classifyTopics(inputFor("Climate change")), "One hashtag should count once across text and metadata");
assert.deepEqual(classifyTopics(inputFor("Wir schauen heute Abend Krieg der Sterne.")).map(({ key }) => key),
  ["entertainment"], "A film title should not leave a weak conflict score either");
assert.deepEqual(classifyTopics(inputFor("Bei der Farbe hast du freie Wahl.")), [],
  "An isolated Wahl in the sense of choice should not leave a weak election score");
