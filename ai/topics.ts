/** Offline DE/EN cues for what a post discusses. Topic scores are independent of technique scores. */
import { TOPIC_KEYS, type AnalysisInput, type TopicKey, type TopicScore } from "@contracts";

type Topic = Exclude<TopicKey, "other">;
type Cue = { terms: string; weight: number; exclusive?: boolean };
const STRONG = 0.62;
const MODERATE = 0.4;
const WEAK = 0.17;

function cue(terms: string, weight = STRONG): Cue {
  return { terms, weight };
}

// Related variants share one cue, so repeating the same idea in several fields cannot inflate it.
// A trailing ~ allows inflections or the rest of a compound after a distinctive stem.
const LEXICON: Record<Topic, Cue[]> = {
  politics: [
    cue(
      "election~|electoral~|voter~|voting|primary election~|referendum~|postal ballot~|polling station~|ballot box~|" +
      "urabstimmung~|volksentscheid~|wahlen|wahlkampf~|wahlbeteiligung~|wahlrecht~|wahlabend~|stimmzettel~|" +
      "bundestagswahl~|landtagswahl~|kommunalwahl~|briefwahl~|wahllokal~|stichwahl~|wahltermin~|wahlkabine~|wahlplakat~|" +
      "wahlergebnis~",
    ),
    cue(
      "parliament~|senate|senator~|congress|prime minister~|chancellor~|legislation|white house|downing street|" +
      "bundestag~|bundesrat~|landtag~|parlament~|stadtrat~|stadträt~|gemeinderat~|gesetzentwurf~|abgeordnet~|" +
      "ministerpräsident~|bundeskanzler~",
    ),
    cue(
      "politics|political part~|democrats|republicans|coalition government~|opposition party|campaign trail|spd|cdu|csu|" +
      "afd|fdp|politik~|parteitag~|koalition~|bundeskabinett~",
    ),
    cue(
      "council agenda~|city council~|town council~|council vote~|select committee~|committee hearing~|public hearing~|" +
      "petition~|citizen initiative~|ballot measure~|bürgerinitiat~|bürgerentscheid~|ausschusssitzung~|haushaltsantrag~",
    ),
    cue("government~|regier~|cabinet|council~|kanzler~|gesetz~|präsident~|minister~", MODERATE),
    cue("vote|votes|voted|ballots", MODERATE),
    cue("kandidatur~|spitzenkandidat~|wahlkandidat~|kandidier~|stimmabgabe~", MODERATE),
    cue("wahl|levy|amendment~|abstimm~|fraktion~", WEAK),
  ],
  migration: [
    cue(
      "asyl~|refugee~|flüchtling~|geflüchtet~|migrant~|immigra~|einwander~|zuwander~|eingewandert~|zugewandert~|" +
      "auswander~|emigrat~",
    ),
    cue(
      "deport~|abschieb~|border control~|border cross~|border polic~|aufenthaltstitel~|aufenthaltsgenehmigung~|" +
      "ausländerbehörde~|familiennachzug~|grenzkontroll~",
    ),
    cue(
      "humanitarian visa~|resettlement|residence permit~|work visa~|undocumented worker~|migration polic~|" +
      "border security|migrations~|menschen auf der flucht|asylum seeker~|displaced people|flüchtlingsunterkunft~|" +
      "integrationskurs~|einbürger~|naturalization|naturalisation",
    ),
    cue("herkunftsland~|diaspora~|temporary protection|heimatland~|citizenship|staatsbürgerschaft~|aufenthaltsrecht~", MODERATE),
  ],
  climate: [
    cue(
      "climate change|climatechange|climate crisis|climate action|climate policy|climate summit|global warming|" +
      "greenhouse gas~|carbon dioxide|carbon footprint~|emissions~|net zero|klimawandel~|klimaerwärm~|klimakrise~|" +
      "klimaschutz~|klimapolitik~|klimawende~|klimaziel~|treibhausgas~|co2 ausstoß~|co2 ausstoss~|co2steuer~",
    ),
    cue(
      "renewable energ~|solar panel~|solar power~|wind farm~|wind turbine~|fossil fuel~|clean energ~|erneuerbare energ~|" +
      "energiewende~|solaranlage~|photovoltaik~|windkraft~|windrad~|windräder~|kohlekraft~|wärmepump~|solarpark~|" +
      "solarstrom~|coalfired~|coal fired power~",
    ),
    cue(
      "heatwave~|heat wave~|drought~|flood~|wildfire~|biodivers~|deforestat~|melting glacier~|sea level rise|hitzewell~|" +
      "dürre~|hochwasser~|waldbr~|überschwemm~|extremwetter~|naturschutz~|artenschutz~|artenvielfalt~|gletscherschmelz~|" +
      "abholz~|überflut~",
    ),
    cue("river~|water level~|creeks|streams|fluss|flüsse|pegelstand~|starkregen~|regenmengen~", MODERATE),
    cue("submerg~|engulf~|inundat~|swallowing|burst its banks|washed away|über die ufer~|unter wasser|vollgelaufen~", WEAK),
  ],
  economy: [
    cue(
      "inflation~|recession~|interest rate~|gross domestic product|gdp growth|consumer price~|deflation~|rezession~|" +
      "teuerung~|konjunktur~|leitzins~|bruttoinlandsprodukt~|wirtschaftswachstum~|verbraucherpreis~|preissteiger~",
    ),
    cue(
      "layoffs|layoff|job cut~|cutting jobs|unemployment~|minimum wage~|labor market~|labour market~|trade union~|" +
      "union strike~|tariffs|collective bargaining|shop floor|gewerkschaft~|arbeitslos~|mindestlohn~|tarifverhandl~|" +
      "arbeitsmarkt~|entlassung~|stellenabbau~|kurzarbeit~|löhne~",
    ),
    cue(
      "housing market~|rental price~|rent increase~|cost of living|electricity price~|wages|die mieten|mietpreis~|" +
      "mieterhöh~|wohnungsmangel~|lebenshaltungskosten~|strompreis~|grocery price~|lebensmittelpreis~|nebenkosten~|" +
      "grocery budget~|einkaufspreis~",
    ),
    cue(
      "bankruptcy|bankruptcies|supply chain~|factory closure~|production line~|sales tax~|sales figures|insolvenz~|" +
      "firmenpleit~|lieferkett~|produktionskost~|umsatz~|mehrwertsteuer~|einzelhandel~",
    ),
    cue(
      "startup~|businesses|company|companies|firms|unternehmen|firmen|arbeitgeber~|betriebsrat~|factory|factories|" +
      "warehouse~|night shift~|fabrik~|nachtschicht~|lieferant~|werksschließ~", MODERATE,
    ),
    cue(
      "retail~|shopkeeper~|shop~|store~|stallholder~|händler~|ladengeschäft~|betriebskosten~|sales|turnover|supermarkt~|" +
      "shelf price~|regalpreis~|bestellungen|orders", MODERATE,
    ),
    cue(
      "repair report~|maintenance log~|reparaturbericht~|wartungsprotokoll~|till|cash register~|unpaid bill~|overheads|" +
      "kasse|handwerksbetrieb~", MODERATE,
    ),
    cue("mechanic~|technician~|monteur~|acquisit~|auftragsrück~|shuttered|savings|fixkost~", WEAK),
  ],
  health: [
    cue(
      "vaccin~|clinical trial~|hospital~|measles|influenza~|flu|covid|pandemic~|impf~|masern~|grippe~|krankenhaus~|" +
      "krankenhäuser~|krankenkasse~|pandemie~|keuchhusten~",
    ),
    cue(
      "blood pressure~|cancer~|diabet~|diagnosis|diagnosed|diagnosen~|antibioti~|medicat~|mental health|therapy session~|" +
      "psychotherap~|vorsorgeuntersuch~|blutdruck~|medikament~|krebstherapie~|depression~|ernährungsberatung~|" +
      "schlaganfall~|herzinfarkt~|allerg~|asthma~",
    ),
    cue(
      "doctor|doctors|physician~|surgeon~|patients|patienten~|patientin~|infektion~|clinic~|arzt~|ärzt~|hausarzt~|" +
      "hausärzt~|kinderarzt~|kinderärzt~|apothek~|sprechstund~|schmerzmittel~|gesundheitsamt~|sprechzimmer~",
    ),
    cue(
      "sleep diary|sleep disorder~|sleep apn~|insomnia~|insomnie~|schlafstör~|schlaftagebuch~|schlaflabor~|burnout~|" +
      "burn out|panic attack~|panikattack~|erste hilfe|first aid",
    ),
    cue("fever~|chills|fieber~|schüttelfrost~", MODERATE),
    cue("cough~|sore throat~|husten~|halsschmerz~|schnupfen~|krankheit~|ansteck~", MODERATE),
    cue("patient|treatment|infection~|symptom~|medical~|heilung~|behandlung~", MODERATE),
    cue(
      "viral infection~|virus infection~|virus strain~|virusinfekt~|viruserkrank~|grippevirus~|coronavirus~|norovirus~|" +
      "bakteri~|disease outbreak~|seuch~|epidem~",
    ),
  ],
  conflict: [
    // The German past tense "war" needs an English neighbor to count as a conflict cue.
    cue(
      "the war|a war|this war|against war|stop war|at war|civil war~|wars|warfare~|war broke|war erupt~|war continu~|" +
      "war zone~|war crime~|war veteran~|war between|war against|war with|ceasefire~|cease fire~|shelling|" +
      "missile strike~|airstrike~|air strike~|frontline~|front line~|krieg|kriege|krieges|kriegs~|waffenruhe~|" +
      "waffenstillstand~|luftangriff~|angriffskrieg~|bürgerkrieg~|friedensgespräch~",
    ),
    cue(
      "military~|troops|soldier~|armed forces|armed conflict~|terrorism|terrorist~|terroranschlag~|armed attack~|" +
      "armed group~|militär~|truppen~|soldat~|bundeswehr~|bewaffneter konflikt~|bewaffnete konflikte|kampfeinsatz~|" +
      "kampfjet~",
    ),
    cue(
      "invasion~|missile~|munition~|artiller~|raketenangriff~|gefecht~|air raid~|combat mission~|combat zone~|" +
      "combat troop~|battlefield~|bombard~|hostage~",
    ),
    cue("monitoring mission~|peace talks|peacekeep~|peace agreement~|friedensmission~|ukrainekrieg~|nato|islamic state"),
    cue("attack~|strike|strikes|attentat~|anschlag~|explosion~|besatzung~|einmarsch~", MODERATE),
    cue("damage~|destroy~|casualt~|beschädig~|zerstör~|verletzte~|angriff~", WEAK),
  ],
  tech_ai: [
    cue(
      "ai|ki|artificial intelligence|artificialintelligence|machine learning|chatgpt|openai|deepseek|generative ai|genai|" +
      "ai model~|ai tool~|ai generated|ai assistant~|large language model~|llm|llms|künstliche intelligenz|ki modell~|" +
      "ki tool~|ki generiert~|sprachmodell~|neural net~|neuronal~|chatbot~|bildgenerator~|textgenerator~|" +
      "prompt engineering|maschinelles lernen|computer vision",
    ),
    cue(
      "apple inc|apple unveils|apple unveiled|apple announces|apple announced|apple kündigt|apple keynote~|apple watch~|" +
      "iphone~|ipad~|macbook~|samsung galaxy|google pixel|android|smartphone~|operating system~|betriebssystem~|hardware|" +
      "laptop~|halbleiter~|app update~|mobiltelefon~|handy~",
    ),
    cue(
      "cybersecurity|cyber security|computer virus~|malware|ransomware|computer security|cybersicherheit~|schadsoftware~|" +
      "computervir~|hacker~|datenleck~|phishing~|passwortmanager~|spam folder~|spamfilter~|datendiebstahl~|zweifaktor~",
    ),
    cue(
      "software|open source|programming|digitalisier~|quellcode~|roboter~|database~|datenbank~|server~|algorithm~|" +
      "rechenzentrum~|cloud computing|source code~|programmiersprach~|softwareentwickl~",
    ),
    cue(
      "router~|wi fi|wifi|wlan~|broadband~|glasfaser~|smart lock~|smart home~|smarthome~|smartwatch~|cloud storage|ssd|" +
      "usb|bluetooth~|firmware~|grafikkart~|motherboard~|prozessor~",
    ),
    cue("computer~|desktop~|monitor|monitors|phones|phone|bildschirm~|tablets|apps|app|browser~|tech", MODERATE),
    cue(
      "platform~|plattform~|online service~|social media platform~|social network~|file|files|datei|dateien|cable~|" +
      "kabel~|sicherheitsupdat~|netzteil~|network setting~", MODERATE,
    ),
    cue("settings|setting|einstellung~|patch~|rollout~|render~|ports|socket~|compatib~|update~", WEAK),
  ],
  crypto_finance: [
    cue("bitcoin~|ethereum|crypto|cryptocurrenc~|blockchain~|krypto~|stablecoin~|dogecoin|defi|altcoin~|binance|coinbase"),
    cue(
      "etf|etfs|stock market~|stocks|shares of|government bond~|corporate bond~|dividend~|aktien~|anleihe~|rendite~|" +
      "börse~|wertpapier~|dax|nasdaq|wall street",
    ),
    cue(
      "investor~|investing|investiert~|trading|paper trading|hedge fund~|savings plan~|geldanlage~|sparplan~|investment~|" +
      "brokerage~|index fund~|fondsanteil~|depotkonto~|vermögensaufbau~|zinsen|zinsertrag~",
    ),
    cue(
      "mortgage~|hypothek~|retirement account~|investment account~|financial market~|finanzmarkt~|finanzmärkt~|banking~|" +
      "onlinebanking~|kreditrate~|zinssatz~|bond yield~",
    ),
    cue(
      "rating agency|credit score~|bank account~|savings account~|sparkonto~|sparkass~|anlageberater~|kursgewinn~|" +
      "bankkont~|kreditkart~|portfolio~", MODERATE,
    ),
  ],
  science: [
    cue(
      "exoplanet~|telescop~|teleskop~|space mission~|space telescope~|space station~|astronom~|raumfahrt~|nasa|" +
      "james webb|esa|sternwarte~|satellite~|satellit~|spacecraft~|raumsond~|sonnensystem~|mars rover~|mondlandung~",
    ),
    cue(
      "research|researcher~|peer review~|meta analys~|studie~|studies|research paper~|forschung~|experiment~|" +
      "laborstudie~|replikationsstudie~|fachzeitschrift~|scientific journal~|wissenschaftlich~|laboratory|mikroskop~|" +
      "microscop~",
    ),
    cue(
      "quantum~|paleontolog~|geolog~|genetic~|physik~|wissenschaft~|quanten~|paläontolog~|genetik~|schulbildung~|" +
      "education polic~|biolog~|chemistry|chemie~|fossil record~|archaeolog~|archäolog~|evolution~|ecology|ökolog~",
    ),
    cue("universit~|hochschule~|studium|academy~|campus|fieldwork~|feldforschung~|species|tierart~|schulunterricht~", MODERATE),
    cue(
      "discover~|entdeck~|measurements|messreihe~|animal rescue~|wildlife rescue~|rescue cent~|wildtierstation~|" +
      "auffangstation~", MODERATE,
    ),
    cue("specimen~|beobacht~|measur~|weigh~|vermessen~|proben~|laborrat~|journals|journal", WEAK),
  ],
  society: [
    cue(
      "gender identity|gender equality|lgbtq~|equal rights|discriminat~|racism|rassismus~|geschlechtsidentität~|" +
      "gleichstellung~|gleichberechtig~|diskriminier~|menschenrecht~|human rights|civil rights|bürgerrecht~|inklusion~|" +
      "barrierefrei~|accessibility",
    ),
    cue(
      "religious freedom|interfaith~|religion~|interreligiös~|antisemiti~|religionsfreiheit~|christianity|buddhism~|" +
      "judentum|islam|mosque~|moschee~|gottesdienst~|synagog~|christentum~|islamfeind~",
    ),
    cue(
      "burglar~|hate crime~|crime rate~|crime statistic~|prosecution~|police investigation~|einbrüch~|kriminalität~|" +
      "straftat~|ermittlungsverfahren~|untersuchungshaft~|court ruling~|gerichtsurteil~|polizeieinsatz~",
    ),
    cue(
      "homeless~|obdachlos~|armut~|poverty~|food bank~|kinderarmut~|sozialhilfe~|bürgergeld~|equal pay|lohnlück~|" +
      "pflegenotstand~|zivilgesellschaft~|ehrenamt~|ticket scalping|ticket reseller~|ticketweiterverkauf~|schwarzmarkt~",
    ),
    cue(
      "public transport~|crowded bus~|öffentlicher nahverkehr|nahverkehr~|neighborhood~|neighbourhood~|nachbarschaft~|" +
      "municipal service~|community centre~|community center~|stadtteil~", MODERATE,
    ),
    cue("pavement~|sidewalk~|gehweg~|park bench~|öffentlicher raum|public space~|bus stop~", MODERATE),
  ],
  sports: [
    cue(
      "football~|soccer~|basketball~|tennis~|baseball~|cricket|rugby~|fußball~|fussball~|eishockey~|handball~|" +
      "bundesliga~|champions league|premier league|uefa|fifa|nba|nfl|nhl|dfl|bayern münchen|borussia dortmund|realmadrid",
    ),
    cue(
      "playoff~|play offs|olympic~|world cup~|penalty shootout~|tiebreak~|weltmeisterschaft~|elfmeterschießen~|" +
      "leichtathletik~|olympia~|marathon~|tour de france|formel 1|formula 1|formula one",
    ),
    cue(
      "open water swim~|volleyball~|badminton~|radsport~|biathlon~|ski jump~|skisprung~|staffellauf~|relay race~|" +
      "running relay~|track meet~|stafette~|kampfsport~|boxkampf~",
    ),
    cue(
      "goalkeep~|torhüter~|spieltag~|striker~|stürmer~|nachspielzeit~|auswärtsspiel~|heimspiel~|matchday~|pokalspiel~|" +
      "league table~|sports team~|away fan~|visiting fan~|home fan~|training session~|mannschaftstraining~",
    ),
    cue(
      "scored|scoring|team~|players|athlete~|trophy|trophies|relay|tournament~|mannschaft~|turnier~|siegertrepp~|" +
      "medaill~|wettkampf~", MODERATE,
    ),
    cue("fans|spectator~|jersey~|stadium~|stadion~|training~|practice|finals|halbfinale~|trikot~|entry fee~|startgeld~|baton~", WEAK),
  ],
  entertainment: [
    cue(
      "film festival~|film premiere~|movie~|documentary|documentaries|cinema~|filmfestival~|schauspiel~|kino~|" +
      "serienstart~|filmabend~|spielfilm~|kurzfilm~|screenplay~|drehbuch~|synchronsprech~|netflix~|disney plus",
    ),
    cue(
      "concert~|album~|music festival~|pop star~|soundtrack~|konzert~|plattenveröffentlichung~|musikfestival~|sänger~|" +
      "orchestra~|orchester~|mixtape~|encore~|music video~|musikalbum~|schallplatte~|setlist~|live music|livemusik~",
    ),
    cue(
      "video game~|game trailer~|gaming~|meme~|playstation~|xbox~|videospiel~|spielekonsole~|nintendo~|brettspiel~|" +
      "board game~|rollenspiel~|esports~|e sport~",
    ),
    cue(
      "puppet show~|theat~|puppentheater~|circus~|zirkus~|cabaret~|kabarett~|sitcom~|stand up comedy|comedy show~|" +
      "comedian~|bühnenprogramm~|musical~|operette~|hörspiel~|varieté~",
    ),
    cue("premiere~|trailer~|celebrit~|promis|premieren~|episode~|zugabe~|popcorn~|cast|serienfinale~|ending|final episode~", MODERATE),
    cue("reviewer~|fiction~|comic~|spoiler~|clown~|bühnen~|party|watched|cast member~", WEAK),
    { terms: "krieg der sterne|star wars|war of the worlds|krieg der welten|doctor who", weight: STRONG, exclusive: true },
  ],
  lifestyle: [
    cue(
      "recipe~|sourdough~|muffin~|baking|stir fry~|meal prep~|rezept~|sauerteig~|apfelkuchen~|kuchenback~|backblech~|" +
      "pfannkuchen~|kitchen tip~|kochbuch~|kochrezept~|marinad~|homemade~|selbstgemacht~",
    ),
    cue(
      "road trip~|city break~|travel tip~|travel itinerar~|vacation~|camping~|urlaub~|reiseroute~|städtetrip~|sightsee~|" +
      "wandertour~|wochenendtrip~|backpacking~|hike~|hiking~|wanderung~|übernachtung~|train ticket~|rail pass~",
    ),
    cue(
      "outfit~|streetwear~|skincare~|skin care~|fashion trend~|secondhand kleidung~|secondhandkleidung~|modetrend~|" +
      "hautpflege~|sonnencreme~|sunscreen~|makeup~|make up|beauty routine~|garderob~",
    ),
    cue("strength training~|workout~|yoga~|fitness~|krafttraining~|kindererzieh~|parenting~|family life|familienalltag~|meal plan~"),
    cue(
      "gardening~|allotment garden~|schrebergart~|schrebergärt~|gemüsebeet~|hochbeet~|blumenerd~|zimmerpflanz~|" +
      "houseplant~|pottery~|töpfer~|stricken~|knitting~|ceramic mug~|hand thrown~|diy",
    ),
    cue("cider~|apfelwein~|kombucha~|craft beer~"),
    cue(
      "grated apple~|apple pie~|apple slice~|apple juice~|apfelsaft~|cinnamon~|zimt|breakfast~|frühstück~|tart|pastr~|" +
      "gebäck~|suppe~|eintopf~|nachtisch~", MODERATE,
    ),
    cue(
      "toasted|toast|brunch~|oven~|backofen~|gewürz~|lunch~|dinner~|mittagessen~|abendessen~|batter|ingredients|zutaten|" +
      "crust~|flaky|smoky|knusprig~|karamellisier~", WEAK,
    ),
  ],
};

const TOPICS = TOPIC_KEYS.filter((key) => key !== "other");
type Hit = { topic: Topic; weight: number };
type Rule = { parts: string[]; hit: Hit; exclusive?: boolean };
const exact = new Map<string, Rule[]>();
const stems = new Map<string, Rule[]>();
const titles = new Map<string, Rule[]>();
const compactTags = new Map<string, Rule[]>();
const compactTagStems = new Map<string, Rule[]>();

function index(rules: Map<string, Rule[]>, key: string, rule: Rule): void {
  const bucket = rules.get(key);
  if (bucket) bucket.push(rule);
  else rules.set(key, [rule]);
}

for (const topic of TOPICS) {
  for (const { terms, weight, exclusive } of LEXICON[topic]) {
    const hit = { topic, weight };
    for (const term of terms.split("|")) {
      const parts = term.split(" ");
      const first = parts[0]!;
      const rule = { parts, hit, exclusive };
      if (exclusive) index(titles, first, rule);
      else if (first.endsWith("~")) index(stems, first.slice(0, 3), rule);
      else index(exact, first, rule);
      // Reuse phrase cues for closed hashtags such as #equalrights and #KünstlicheIntelligenz.
      if (parts.length > 1 && term.length >= 9 && parts.slice(0, -1).every((part) => !part.endsWith("~"))) {
        const compact = parts.join("");
        const tagRule = { ...rule, parts: [compact] };
        if (compact.endsWith("~")) index(compactTagStems, compact.slice(0, 3), tagRule);
        else index(compactTags, compact, tagRule);
      }
    }
  }
}

function matches(rule: Rule, words: string[], start: number): boolean {
  return rule.parts.every((part, offset) => {
    const word = words[start + offset];
    return part.endsWith("~") ? word?.startsWith(part.slice(0, -1)) : word === part;
  });
}

function collect(words: string[], hits: Set<Hit>): void {
  // Mask a title first so nearby cues cannot use its words. Other occurrences still count.
  for (let i = 0; i < words.length; i++) {
    const title = titles.get(words[i]!)?.find((rule) => matches(rule, words, i));
    if (title) {
      hits.add(title.hit);
      words.fill("", i, i + title.parts.length);
      i += title.parts.length - 1;
    }
  }
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    if (!word) continue;
    for (const rule of exact.get(word) ?? []) {
      if (matches(rule, words, i)) hits.add(rule.hit);
    }
    for (const rule of stems.get(word.slice(0, 3)) ?? []) {
      if (matches(rule, words, i)) hits.add(rule.hit);
    }
  }
}

// Productive hashtag modifiers can hide a topic word in a closed compound.
// Only try a known modifier at an edge, so arbitrary substrings cannot become topic cues.
const TAG_PREFIX = /^(?:frauen|männer|maenner|kinder|jugend|senioren|hobby|freizeit|digital|online|welt|europa)(?=.{4})/u;
const TAG_SUFFIX = /(?<=.{4})(?:jetzt|heute|morgen|deutschland|news|tipps|update)$/u;

function collectCompactTag(tag: string, hits: Set<Hit>): boolean {
  const direct = compactTags.get(tag);
  const exclusive = direct?.find((rule) => rule.exclusive);
  if (exclusive) {
    hits.add(exclusive.hit);
    return true;
  }
  for (const { hit } of direct ?? []) hits.add(hit);
  const words = [tag];
  for (const rule of compactTagStems.get(tag.slice(0, 3)) ?? []) {
    if (matches(rule, words, 0)) hits.add(rule.hit);
  }
  return false;
}

function collectTag(tag: string, hits: Set<Hit>): void {
  const compact = tag.toLowerCase();
  if (collectCompactTag(compact, hits)) return;

  const words = tag.replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2").toLowerCase().split(/[ _]+/);
  collect(words, hits);
  if (words.length === 1) {
    const core = compact.replace(TAG_PREFIX, "").replace(TAG_SUFFIX, "");
    if (core !== compact) {
      if (!collectCompactTag(core, hits)) collect([core], hits);
    }
  } else {
    // Preserve acronyms and whole German words that look like CamelCase.
    collect([compact], hits);
  }
}

const MAX_METADATA = 600;
const MAX_POST_TEXT = 2_400;
const MAX_TRANSCRIPT = 2_000;

// Bound both scanning and text assembly, since long articles and live transcript histories can grow.
function clip(text: string | undefined, limit: number): string {
  if (!text || text.length <= limit) return text ?? "";
  const half = limit / 2;
  const head = text.slice(0, half).replace(/[#\p{L}\p{M}\p{N}_]+$/u, "");
  const tail = text.slice(-half).replace(/^[#\p{L}\p{M}\p{N}_]+/u, "");
  return `${head}\n${tail}`;
}

export function classifyTopics(input: AnalysisInput): TopicScore[] {
  const { item } = input;
  const hashtags = item.hashtags.slice(0, 40).map((tag) => `#${clip(tag, 100).replace(/^#/, "")}`).join("\n");
  let spoken = "";
  if (input.kind === "transcript") {
    // Match across adjacent chunks, keeping recent speech even when the middle of a long video is omitted.
    const { transcript } = input;
    const join = (chunks: typeof transcript) => chunks.map(({ text }) => clip(text, MAX_METADATA)).join(" ");
    spoken = transcript.length <= 24
      ? clip(join(transcript), MAX_TRANSCRIPT)
      : [transcript.slice(0, 12), transcript.slice(-12)].map((chunks) => clip(join(chunks), MAX_TRANSCRIPT / 2)).join("\n");
  }

  const text = [
    clip(item.text, MAX_POST_TEXT), clip(item.title, MAX_METADATA), clip(item.outlet, MAX_METADATA),
    clip(hashtags, MAX_METADATA), clip(item.quotedText, MAX_METADATA), clip(item.captions, MAX_TRANSCRIPT),
    clip((item as { imageText?: string }).imageText, MAX_METADATA), spoken,
  ].filter(Boolean).join("\n").normalize();
  const tokens = text.match(/#[\p{L}\p{M}\p{N}_]+|[\p{L}\p{M}\p{N}]+|[.!?;…\r\n]+/gu);
  if (!tokens) return [];

  const hits = new Set<Hit>();
  const words = tokens.map((token) => {
    if (token.startsWith("#")) collectTag(token.slice(1), hits);
    // Sentence and field breaks keep phrases from forming out of unrelated fragments.
    return /^[\p{L}\p{M}\p{N}]/u.test(token) ? token.toLowerCase() : "";
  });
  collect(words, hits);

  const noHit = new Map<Topic, number>();
  for (const { topic, weight } of hits) {
    noHit.set(topic, (noHit.get(topic) ?? 1) * (1 - weight));
  }
  const scores: TopicScore[] = [];
  for (const key of TOPICS) {
    const score = 1 - (noHit.get(key) ?? 1);
    if (score >= 0.35) scores.push({ key, score });
  }
  return scores.sort((a, b) => b.score - a.score).slice(0, 3);
}
