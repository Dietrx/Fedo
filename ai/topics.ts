/** Offline DE/EN cues for what a post discusses. Topic scores are independent of technique scores. */
import { TOPIC_KEYS, type AnalysisInput, type TopicKey, type TopicScore } from "@contracts";

type Cue = { pattern: RegExp; weight: number };
const STRONG = 0.62;
const MODERATE = 0.4;
const WEAK = 0.2;

function cue(source: string, weight = STRONG): Cue {
  const pattern = source.replaceAll("~", "[\\p{L}\\p{M}]*");
  return { pattern: new RegExp(`(?<!\\S)(?:${pattern})(?!\\S)`, "iu"), weight };
}

// Related variants share one cue, so repeating the same idea in multiple fields cannot inflate it.
const LEXICON: Record<Exclude<TopicKey, "other">, Cue[]> = {
  politics: [
    cue("elections?|electoral~|voters?|voting|referendum~|wahl(?:en|kampf~|beteiligung~|recht~|abend~)|bundestagswahl~|stimmzettel~|landtagswahl~"),
    cue("governments?|parliaments?|senate|congress|prime ministers?|chancellor~|legislation|regierungen?|bundestag~|bundesrat~|parlamente?~|gesetzentwurf~|abgeordnete~|ministerpräsident~|bundeskanzler~"),
    cue("politics|political part(?:y|ies)|democrats?|republicans?|spd|cdu|csu|afd|fdp|politik|parteitag~|koalition~"),
    cue("cabinet|council votes?|kanzler~|gesetz(?:e|en)?|präsident~", MODERATE),
  ],
  migration: [
    cue("asyl~|refugee~|flüchtling~|geflüchtete~|migrant(?:en|innen|s)?|immigra~|einwander~|zuwander~"),
    cue("deportation~|abschieb~|border (?:control~|crossing~|polic~)|aufenthaltstitel~|ausländerbehörde~|familiennachzug~"),
    cue("migration polic~|humanitarian visas?|border security|migrations~|integrationskurs~|einbürger~|naturalization"),
  ],
  climate: [
    cue("climate[- ]?change|climate (?:crisis|action|policy)|global warming|greenhouse gases|emissions?|klimawandel~|klima(?:krise|schutz|politik|wende|ziele)|treibhausgas~|co2[- ]ausstoß~"),
    cue("renewable energ~|solar (?:panels?|power)|wind farms?|fossil fuels?|erneuerbare energ~|energiewende~|solaranlage~|windkraft~"),
    cue("heat[- ]?waves?|droughts?|flooding|wildfires?|biodiversity|hitzewelle~|waldbr~|überschwemm~|extremwetter~|naturschutz~|artenvielfalt"),
  ],
  economy: [
    cue("inflation~|recessions?|interest rates?|gross domestic product|consumer prices|deflation~|rezession~|teuerung~|konjunktur~|leitzins~|bruttoinlandsprodukt~"),
    cue("layoffs?|unemployment|minimum wage|labor market|trade unions?|tariffs?|gewerkschaft~|arbeitslos~|mindestlohn~|tarifverhandl~|arbeitsmarkt~|löhne~"),
    cue("housing market|rental prices|cost of living|electricity prices|wages|mieten|mietpreis~|wohnungsmangel|lebenshaltungskosten|strompreis~"),
    cue("startups?|businesses|unternehmen|firmen|grocery prices|lebensmittelpreis~", MODERATE),
  ],
  health: [
    cue("vaccin~|clinical trials?|hospitals?|measles|influenza|flu|covid(?:[- ]19)?|impf~|masern~|grippe~|krankenhaus~|krankenhäuser~|krankenkasse~"),
    cue("blood pressure|cancer~|diabetes|diagnos~|antibiotic~|medicat~|mental health|psychotherapie~|vorsorgeuntersuch~|blutdruck~|medikament~|krebstherapie~|depression~|ernährungsberatung~"),
    cue("doctor~|ärzt~|arzt~|patient~|treatment|infection~|infektion~|symptom~|clinic~", MODERATE),
    cue("virus|viruses|viren", WEAK),
  ],
  conflict: [
    cue("wars?|civil wars?|cease[- ]?fires?|shelling|missile strikes?|air[- ]?strikes?|front[- ]line~|krieg(?:e|en|s~)?|waffenruhe~|waffenstillstand~|luftangriff~|luftangriffe~"),
    cue("military|troops|soldiers?|armed forces|armed conflict|terror(?:ism|ist~|anschlag~)|armed attacks?|militär~|truppen~|soldat~|bundeswehr~|bewaffnete[rsn]? konflikt~"),
    cue("invasion~|missile~|munitions?|raketenangriff~|artillerie~|kriegsgebiet~|gefecht~"),
  ],
  tech_ai: [
    cue("artificial[- ]?intelligence|machine learning|chatgpt|generative[- ]ai|ai[- ](?:models?|tools?|generated)|large language models?|llms?|künstliche[- ]?intelligenz|ki[- ](?:modell~|tool~|generiert~)|sprachmodell~"),
    cue("apple (?:inc|announc(?:e[sd]?)|unveil(?:s|ed)?|kündigt|stellt)|iphones?|ipads?|macbooks?|android|smartphones?|operating systems?|betriebssystem~|hardware|laptops?|halbleiter~|app updates?"),
    cue("cyber[- ]?security|computer[- ]virus~|malware|ransomware|computer security|cybersicherheit~|schadsoftware~|computervir~|hackers?|datenleck~"),
    cue("software|open[- ]source|programming|digitalisierung~|quellcode~|roboter~"),
    cue("apple|tech|ki|ai|apps?", WEAK),
  ],
  crypto_finance: [
    cue("bitcoin~|ethereum|crypto(?:currency|currencies)?|blockchain~|krypto~|stablecoins?|dogecoin|defi"),
    cue("etfs?|stock market|shares of|government bonds|corporate bonds|portfolio~|dividends?|aktien~|anleihe~|anleihen|dividende~|rendite~|börse~|wertpapier~"),
    cue("investors?|investing|trading|savings plans?|hedge funds?|geldanlage~|sparplan~|investment~"),
  ],
  science: [
    cue("exoplanet~|telescop~|teleskop~|space (?:mission~|telescope~|station~)|astronom~|raumfahrt~|nasa|james webb"),
    cue("research~|peer[- ]review(?:ed)?|meta[- ]analys~|studie~|studies|research paper|forschung~|experiment~|laborstudie~"),
    cue("quantum~|paleontolog~|geolog~|genetics|physik~|wissenschaft~|quanten~|paläontolog~|genetik|schulbildung|education polic~"),
    cue("universit~|hochschule~|laboratory|studium", MODERATE),
  ],
  society: [
    cue("gender[- ]identity|gender[- ]equality|lgbtq~|equal rights|discrimination|racism|rassismus~|geschlechtsidentität|gleichstellung~|diskriminier~"),
    cue("religious freedom|interfaith|religion~|interreligiös~|antisemiti~|religionsfreiheit~|christianity|buddhism~|judentum|islam"),
    cue("burglar~|hate crimes?|crime (?:rate~|statistic~)|prosecution~|police investigation~|einbrüch~|kriminalität~|straftat~|ermittlungsverfahren~"),
  ],
  sports: [
    cue("football|soccer|basketball|tennis|baseball|cricket|rugby|fu(?:ß|ss)ball~|eishockey~|handball~|bundesliga~|champions[- ]league"),
    cue("play[- ]?offs?|olympic~|world cup|penalty shootouts?|tiebreak~|weltmeisterschaft~|elfmeterschießen|leichtathletik~|olympia~"),
    cue("scored|sports teams?|goalkeeper~|torhüter~|spieltag~", MODERATE),
  ],
  entertainment: [
    cue("film festivals?|movies?|documentar(?:y|ies)|film premieres?|cinema~|filmfestival~|schauspiel~|kino~|serienstart~"),
    cue("concerts?|albums?|music festivals?|pop stars?|soundtracks?|konzert~|plattenveröffentlichung~|musikfestival~|sänger~"),
    cue("video[- ]games?|game trailers?|gaming|memes?|playstation~|xbox~|videospiel~|spielekonsole~|promis?"),
    cue("premieres?|trailers?|celebrity|celebrities|netflix", MODERATE),
  ],
  lifestyle: [
    cue("recipes?|sourdough|muffins?|baking|stir[- ]fry|meal prep|rezepte?~|sauerteig~|apfelkuchen~|kuchenback~"),
    cue("road trips?|city breaks?|travel (?:tips|itinerar~)|vacation~|camping|urlaub~|reiseroute~|städtetrip~"),
    cue("outfits?|streetwear|skin[- ]?care|fashion trends?|secondhand[- ]kleidung|modetrend~|hautpflege~"),
    cue("strength training|workouts?|yoga|fitness~|krafttraining~|kindererzieh~|parenting|family life"),
    cue("grated apples?|apple (?:pies?|slices?|juice)|apfelsaft~|cinnamon|zimt", MODERATE),
  ],
};

const TOPICS = TOPIC_KEYS.filter((key) => key !== "other");
const MAX_METADATA = 600;
const MAX_POST_TEXT = 2_400;
const MAX_TRANSCRIPT = 2_000;

// Bound both scanning and text assembly, since long articles and live transcript histories can grow.
function clip(text: string | undefined, limit: number): string {
  if (!text || text.length <= limit) return text ?? "";
  const half = limit / 2;
  const head = text.slice(0, half).replace(/[\p{L}\p{M}\p{N}]+$/u, "");
  const tail = text.slice(-half).replace(/^[\p{L}\p{M}\p{N}]+/u, "");
  return `${head}\n${tail}`;
}

export function classifyTopics(input: AnalysisInput): TopicScore[] {
  const { item } = input;
  const hashtags = item.hashtags.slice(0, 40).map((tag) => clip(tag, 100).replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")).join(" ");
  let spoken = "";
  if (input.kind === "transcript") {
    // Match across adjacent chunks, keeping recent speech even when the middle of a long video is omitted.
    const { transcript } = input;
    const join = (chunks: typeof transcript) => chunks.map(({ text }) => clip(text, MAX_METADATA)).join(" ");
    spoken = transcript.length <= 24
      ? clip(join(transcript), MAX_TRANSCRIPT)
      : [transcript.slice(0, 12), transcript.slice(-12)].map((chunks) => clip(join(chunks), MAX_TRANSCRIPT / 2)).join("\n");
  }
  // Keep field and sentence breaks so phrases cannot form from unrelated text.
  const text = [
    clip(item.text, MAX_POST_TEXT), clip(item.title, MAX_METADATA), clip(item.outlet, MAX_METADATA),
    clip(hashtags, MAX_METADATA), clip(item.quotedText, MAX_METADATA), clip(item.captions, MAX_TRANSCRIPT),
    clip((item as { imageText?: string }).imageText, MAX_METADATA), spoken,
  ].filter(Boolean).join("\n").normalize().replace(/[.!?;…]+/g, "\n").replace(/[^\p{L}\p{M}\p{N}\n]+/gu, " ");
  if (!text.trim()) return [];

  const scores: TopicScore[] = [];
  for (const key of TOPICS) {
    let noHit = 1;
    for (const { pattern, weight } of LEXICON[key]) {
      if (pattern.test(text)) noHit *= 1 - weight;
    }
    const score = 1 - noHit;
    if (score >= 0.35) scores.push({ key, score });
  }
  return scores.sort((a, b) => b.score - a.score).slice(0, 3);
}
