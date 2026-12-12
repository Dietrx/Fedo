/**
 * Weighted cue patterns per signal (EN + DE). This is the "declaration" part of the local engine:
 * which wording counts as evidence for which technique, and how strongly.
 *
 * Pattern syntax (compiled by `cue()`):
 *   - plain regex source, matched case-insensitively on whole words (unicode-aware, so umlauts work)
 *   - `~` = "any word ending", e.g. `destroy~` matches destroy / destroyed / destroying
 * Weight = how much ONE hit moves the score (0..1). Hits are combined with a noisy-OR in engine.ts,
 * so two medium cues add up, and a single weak cue never crosses the 0.5 display threshold.
 *
 * Wording principle: cues describe TECHNIQUES. No party names as "bad", no opinions.
 */
import type { SignalKey } from "@contracts";

export interface Cue {
  re: RegExp;
  weight: number;
}

const STRONG = 0.6;
const MEDIUM = 0.45;
const WEAK = 0.25;

/** Exported for ai/ads.ts, which builds its own cue lists (advertising labels, personal recommendation) the same way. */
export function cue(source: string, weight: number): Cue {
  const body = source.replaceAll("~", "[\\p{L}]*");
  return { re: new RegExp(`(?<![\\p{L}\\p{N}])(?:${body})(?![\\p{L}\\p{N}])`, "giu"), weight };
}

/** For emoji / punctuation cues where word boundaries make no sense. */
export function raw(re: RegExp, weight: number): Cue {
  return { re, weight };
}

/** People-group references, reused by the scapegoating / dehumanizing cues. */
const GROUP =
  "(?:they|them|these people|those people|immigrants?|migrants?|foreigners?|refugees?|the elites?|the rich|the poor|the left|the right|liberals?|conservatives?|boomers?|the media|muslims?|jews?|christians?|" +
  "diese leute|die alle|ausländer|migranten|flüchtlinge|die eliten|die linken|die rechten|die medien|die da oben)";

// Keep linked cues in the same clause and bound the search on long posts and transcripts.
const GAP = "[^.!?;\\n]{0,56}?";
const WORD_GAP = `(?:${GAP}[ \\t])?`;
const CLAUSE_START = "(?:^|(?<=[.!?;:\\n]))[ \\t]*";
const IMAGINE_EN = "(?:imagine|picture|what if|just think what would happen if)";
const LOSS_EN =
  "(?:los(?:e|es|ing|t)|gone|burn~|shutter~|wiped? out|swallow~|invad~|taken away|" +
  "(?:intruder~|stranger~) (?:break~ in(?:to)?|walk~ (?:(?:right|straight) )?in(?:to)?|get~ in(?:to)?|enter~))";
const AT_RISK_EN = "(?:your|our) (?:famil(?:y|ies)|children|kids|homes?|livelihood~|jobs?|savings|business~|shops?)";
const IMAGINE_DE = "(?:stell(?:e|t|en sie)? (?:dir|euch|sich) vor,?|was(?: wäre| ist)?,? wenn|denk(?:t|e)? nur daran,? wie)";
const LOSS_DE = "(?:verlier~|verloren|weggenommen|abbrenn~|niederbrenn~|zerstör~|einbrecher~|ruiniert|überschwemm~)";
const AT_RISK_DE = "(?:(?:dein|eur|ihr|unser)(?:e[rmns]?)?|euer) (?:familie~|kinder~|zuhause|wohnung~|haus|häuser|arbeit|job~|erspartes|existenz~|geschäft~)";
const COLLECTIVE_EN = "(?:crowds?|crews?|groups?|teams?|shifts?|staff|management|communit(?:y|ies)|outsiders|newcomers|workers|supporters)";
/** After "vote for" / "wählt": the reader's own pick follows, not a party or a candidate. */
const NOT_A_POLL = "(?! (?:your|my|our|euer|eure[nrms]?|euren|dein|deine[nrms]?|unser|unsere[nrms]?)(?![\\p{L}]))";
const BLAMED_GROUP_EN = `(?:${GROUP}|(?:the|those|these) ${WORD_GAP}${COLLECTIVE_EN})`;

/**
 * A commercial TIE: a code, a discount or a pointer to where to buy. Says "something is promoted here", not who promotes it.
 * Part of `commercial_persuasion` below (German posts had almost no commercial cue before) and read by ai/ads.ts.
 * The code itself is matched case-sensitively ("Code LISA15"), so "mit Code arbeiten" is not a discount code.
 */
export const TIE_CUES: Cue[] = [
  cue("spart ihr \\d+ ?%|\\d+ ?% (?:rabatt|sparen)|link in (?:der|meiner) bio|link im profil|link in (?:my )?profile", STRONG),
  raw(/(?<![\p{L}\p{N}])(?:[Mm]it (?:dem )?[Cc]ode [A-Z0-9]{4,}|[Cc]ode [A-Z]+\d+)(?![\p{L}\p{N}])/gu, STRONG),
];

export const LEXICON: Partial<Record<SignalKey, Cue[]>> = {
  political_content: [
    cue("government~|election~|parliament~|congress|senate|president~|minister~|chancellor|democra~|republican~|legislation|referendum", STRONG),
    cue("regierung~|wahl|wahlen|wahlkampf|partei~|bundestag|kanzler~|politik~|abgeordnete~|koalition|afd|cdu|csu|spd|fdp|grünen?", STRONG),
    // Civic bodies and specific policy instruments are useful topic cues even without party names.
    cue([
      "(?:city|town|county|municipal) council|council (?:agenda|meeting|budget|vote)",
      "ballot (?:measure|initiative)|(?:asylum|immigration) (?:law|bill|policy)",
      "vote (?:for|against) (?:the |an? )?(?:[\\p{L}-]+ ){0,3}(?:levy|ordinance)",
    ].join("|"), STRONG),
    cue("stadtr(?:at~|äte~)|gemeinder(?:at~|äte~)|kreistag~|landtag~|haushaltsentwurf~|bürger(?:begehren|entscheid~)|volks(?:abstimmung~|entscheid~)|asyl(?:gesetz~|recht~)", STRONG),
    cue("politic~|policy|policies|administration|deport~|abschieb~|tariff~|sanction~|immigra~|migra~|asyl~|refugee~|flüchtling~|left-wing|right-wing|border (?:crisis|control|policy)|vote|votes|voting|voters?", MEDIUM),
    cue("our country|this country|unser land|the media|die medien|mainstream media|taxpayers?|steuerzahler", MEDIUM),
    cue("crime|tax|taxes|steuern|liberals?|conservatives?|protest~|party", WEAK),
  ],
  political_persuasion: [
    // Not a poll among readers: "Vote for your favourite photo", "Wählt euer Lieblingsfoto".
    cue(`vote (?:for${NOT_A_POLL}|against|them out|him out|her out)|don'?t vote|never vote|wählt${NOT_A_POLL}|wähl(?:en sie)?${NOT_A_POLL}|abwählen|nicht wählbar`, STRONG),
    cue("must be stopped|has to go|muss weg|müssen weg|take (?:our|the) country back|holt euch euer land zurück|save (?:our|this) country", STRONG),
    cue("stand with|stand up (?:to|against)|fight back|time we fight|wehrt euch|widerstand", MEDIUM),
  ],
  fear_framing: [
    // A concrete prospect of harm makes the invitation to picture a scenario persuasive.
    cue(`${IMAGINE_EN} ${WORD_GAP}(?:${AT_RISK_EN} ${WORD_GAP}${LOSS_EN}|${LOSS_EN} ${WORD_GAP}${AT_RISK_EN})`, STRONG),
    cue(`${IMAGINE_DE} ${WORD_GAP}(?:${AT_RISK_DE} ${WORD_GAP}${LOSS_DE}|${LOSS_DE} ${WORD_GAP}${AT_RISK_DE})`, STRONG),
    cue("(?:destroy~|ruin~|threaten~) (?:our|your) (?:country|nation|way of life|future|livelihood~)|(?:zerstör~|bedroh~|vernicht~) (?:unser|euer|dein)(?:e|en)? (?:land|zukunft|lebensgrundlage~)", 0.7),
    // Disaster vocabulary also appears in news and safety reporting.
    cue("destroy~|invasion|invad~|collaps~|terror~|catastroph~|deadly|apocalyp~|zerstör~|untergang|katastroph~|bedroh~", WEAK),
    cue("danger~|threat~|not safe|unsafe|afraid|scared|terrif~|nightmare|gefahr~|gefähr~|angst|unsicher", MEDIUM),
    cue("before it'?s too late|bevor es zu spät ist|your (?:children|kids|family|job|savings)|eure kinder|deine kinder|coming for (?:you|your)", MEDIUM),
    cue("attack~|crisis|krise|kill~|dying|krieg|chaos", WEAK),
  ],
  anger_framing: [
    // "verrat~" matched "Ich verrate euch mein Rezept": only the noun, the traitor and the accusation count.
    cue("disgust~|outrag~|furious|betray~|shameful|disgrace~|sickening|how dare|unverschämt~|skandal~|widerlich|verrat|verräter~|uns verraten|verraten (?:hat|haben|wurde|wurden)|frechheit|schande", STRONG),
    cue("shame|sick of|fed up|enough is enough|had enough|unacceptable|es reicht|satt haben|wütend|angry|rage", MEDIUM),
  ],
  us_vs_them: [
    cue("these people|those people|people like them|their kind|diese leute|solche leute|die da oben", STRONG),
    cue("real (?:americans?|patriots?|germans?|men|women|people)|echte (?:deutsche|patrioten)|the elites?|globalists?|the establishment|die eliten|das establishment|the swamp", STRONG),
    // "wir gegen die" is also every match report ("Wir gegen die Bayern"): alone it stays under the display line.
    cue("our (?:country|people|way of life|culture|values|nation)|unser (?:land|volk)|unsere (?:kultur|werte|heimat)|wir gegen die", MEDIUM),
    cue("us (?:vs\\.?|versus|(?:on [^.!?;\\n]{1,24} )?against) them|they hate (?:us|you)|they think (?:we|you)|sie hassen uns", STRONG),
    // A demand for allegiance or exclusion expresses a division even without naming both groups.
    cue("with us or against us|never (?:be|become) one of us|don['’]t belong among us|(?:those|these) outsiders (?:don['’]t belong|can['’]t be trusted|are (?:parasites?|vermin|a threat))|their lot (?:never|will never) belong", STRONG),
    cue([
      "(?:für|mit) uns oder gegen uns|wer nicht für uns ist, ist gegen uns",
      "entweder (?:auf )?unserer seite oder (?:auf )?ihrer|nie(?:mals)? einer von uns",
      `wer nicht auf unserer seite ${WORD_GAP}gehört nicht zu uns`,
    ].join("|"), STRONG),
    cue("they|them", 0.15),
  ],
  scapegoating: [
    cue(`${GROUP} (?:are|is|sind|ist) (?:to blame|responsible|the (?:real )?problem|the reason|ruining|destroying|taking|stealing|schuld|das problem|verantwortlich)`, 0.8),
    // Totalizing blame can target any group, including ones outside the named group list.
    cue([
      `blame ${BLAMED_GROUP_EN} for (?:everything|all (?:of )?(?:our|the) (?:problems?|troubles?|failures?)|every (?:problem|failure|crisis))`,
      `(?:lay|put|place) (?:it all|all the blame) (?:at the feet of|on) ${BLAMED_GROUP_EN}`,
      `(?:everything|all (?:our|the) (?:problems|failures)|every ${GAP} and every ${GAP}) (?:is|are) their fault`,
    ].join("|"), STRONG),
    cue(`(?:sind|seid) (?:an allem|an all unseren problemen|an allem übel) schuld|(?:alle (?:probleme|misserfolge)|alles übel) (?:gehen?|geht) auf (?:deren|ihr~) konto|(?:schieb~|geb~) ${GAP} (?:die schuld an allem|die ganze schuld)`, STRONG),
    cue(`(?:because of|thanks to|wegen|dank) ${GROUP}`, WEAK),
    cue(`blame ${GROUP}`, STRONG),
    cue("since (?:they|these people|those people) (?:arrived|came|took over)|seit (?:die|sie) (?:hier|da) sind", 0.7),
    cue("taking our (?:jobs|homes|money|benefits)|nehmen uns (?:die|unsere) (?:jobs|arbeit|wohnungen)|on our dime|auf unsere kosten", 0.7),
  ],
  urgency_language: [
    cue("share before|before (?:it'?s|this gets|they) (?:deleted|removed|taken down|delete)|bevor (?:es|das) gelöscht wird|teilen bevor", 0.75),
    cue("act now|only \\d+ (?:left|hours?|days?)|time is running out|jetzt handeln|wacht auf|wach auf|nur noch heute", STRONG),
    // "wake up" only as a call: at the start of a clause and addressed to somebody ("Wake up, people!"), not "I wake up at 6".
    cue(`${CLAUSE_START}wake up(?= (?:people|sheeple|america|everyone|everybody|world)|[,!])`, STRONG),
    // Everyday on their own ("Hurry up, the bus leaves", "Don't wait for me"): one alone stays under the display line.
    cue("don'?t wait|hurry", MEDIUM),
    // A bare "last chance" can be a title. A deadline paired with action supplies pressure.
    cue("last chance(?= to |!|[.:]?$)|letzte chance(?= zu |!|[.:]?$)", STRONG),
    cue(
      `${CLAUSE_START}(?:please |drop (?:everything|what you['’]re doing) and )?` +
      `(?:buy|order|commit|decide|send|reply|respond|sign(?: up)?|share|submit|click|call|apply|donate) ${WORD_GAP}` +
      "(?:this (?:instant|minute)|right this second|before (?:the|your) (?:time|timer|countdown) (?:runs? out|ends?))",
      STRONG,
    ),
    cue(
      `${CLAUSE_START}(?:kauf|bestell|entscheid|schick|antwort|unterschreib|teil|meld)(?:e|t|en sie)? ${WORD_GAP}` +
      "(?:auf der stelle|noch in dieser minute|bevor (?:der countdown|die zeit) abläuft)",
      STRONG,
    ),
    cue("right now|sofort|immediately|urgent~|now or never|today only|dringend|jetzt teilen|share this|spread the word|weitersagen", MEDIUM),
  ],
  sensationalism: [
    cue("shocking|you won'?t believe|mind-?blowing|jaw-?dropping|bombshell|exposed|unfassbar|schockierend|unglaublich|skandal~", STRONG),
    // Everyday intensifiers ("Krass, wie schnell das Jahr vergangen ist", "insane traffic"): one alone stays under the display line.
    cue("insane|krass|unbelievable", MEDIUM),
    cue("breaking|eilmeldung|must see|must watch", MEDIUM),
    // Tabloid headline vocabulary. MEDIUM on purpose: one word alone ("horror" in a film review, "chaos" in a traffic
    // report) stays under the display line, two together show. "bombshell" and "you won't believe" are in the STRONG cue above.
    // ("horror" stands in the German cue only, as `horror~`: in both it would count twice and show on its own.)
    cue("shock|fury|outrage|chaos|carnage|terrifying|heartbreaking|stunned|slams?|slammed|blasts?|blasted|rages?|breaks? (?:his|her|their) silence|revealed", MEDIUM),
    cue("schock~|horror~|irre|wahnsinn|drama|eklat|wut|zoff|krach|packt aus|rechnet ab|bricht (?:sein|ihr) schweigen|enthüllt", MEDIUM),
    raw(/🤯|🚨|😱|‼️|⚠️|💥/gu, 0.35),
    raw(/[!?]{2,}/g, 0.35),
  ],
  conspiracy_framing: [
    cue("(?:won'?t|don'?t|doesn'?t|never) (?:tell|want) you|don'?t want you to (?:know|see)|wants? you to know|what they'?re hiding|(?:they|the media|the government|the elites?|the press|big pharma|big tech)(?:'re| are| is) hiding|cover-?up", 0.7),
    cue("lying to you|lied to you|hidden truth|the real reason|open your eyes|do your own research|follow the money|false flag|deep state|plandemic|great reset|new world order", 0.7),
    cue("wollen nicht,? dass (?:du|ihr|sie)|verschweig~|vertusch~|lügenpresse|wird (?:uns|euch) verheimlicht|mainstream ?medien|gleichgeschaltet~", 0.7),
    // A headline form too ("The truth about Aldi's £3.99 champagne"): one alone stays under the display line.
    // ("aufwachen" stood in the cue above: it is what everybody does in the morning; "wacht auf" is an urgency cue.)
    cue("the truth about|die wahrheit über", MEDIUM),
    // Secrecy needs a claim of coordination or suppression to carry much weight on its own.
    cue([
      "(?:secretly|behind closed doors) (?:agreed|colluded|coordinated) to " +
        "(?:suppress|silence|(?:bury|hide|cover up) (?:an? |any |the |all |every )?(?:evidence|proof|reports?|records?|mentions?|news|truth))",
      `(?:heimlich|hinter verschlossenen türen) (?:abgesprochen|vereinbart|beschlossen|darauf geeinigt),? ${WORD_GAP}zu (?:verschweigen|verheimlichen|unterdrücken|vertuschen)`,
      `(?:hidden|secret|covert|shadowy) (?:network|group|cabal) ${WORD_GAP}(?:suppress~|silenc~|cover~ up|keeps? ${GAP} out of (?:every |the |all )?(?:news|journals?|headlines|papers|feeds|public eye))`,
      `geheim~ (?:netzwerk|gruppe|zirkel) ${WORD_GAP}(?:verheimlich~|unterdrück~|vertusch~|hält ${GAP} unter verschluss)`,
    ].join("|"), STRONG),
    cue("mainstream media|msm|censor~|zensur~|suppress~|silenced|they don'?t want|nobody is talking about|niemand spricht darüber", MEDIUM),
    cue("hiding|hidden|secret~|agenda|geheim~", WEAK),
  ],
  factual_claim: [
    raw(/\d+(?:[.,]\d+)?\s?(?:%|percent|prozent)/giu, STRONG),
    cue("\\d[\\d.,]*\\s?(?:people|times|million~|billion~|thousand|cases|deaths|menschen|fälle|tote|millionen|milliarden|mal)", STRONG),
    cue("studies show|study shows|scientists (?:say|confirm)|experts (?:say|agree)|it'?s (?:a )?(?:proven|fact)|proven fact|statistics show|studien (?:zeigen|belegen)|wissenschaftler (?:sagen|bestätigen)|fakt ist|bewiesen|nachweislich", STRONG),
    // A share or a multiple written as words is a statistic too ("Sieben von zehn …", "one in five …").
    cue("(?:one|two|three|four|five|six|seven|eight|nine) (?:in|out of) (?:ten|\\d+)|(?:ein|eine[rs]?|zwei|drei|vier|fünf|sechs|sieben|acht|neun) von (?:zehn|\\d+)|jede[rs]? (?:zweite|dritte|vierte)(?! (?:woche|tag|monat|jahr|mal|stunde|nacht|wochenende))", STRONG),
    cue("(?:doubles?|triples?|halves) the (?:number|amount|rate|risk|chance|cost|price|share)s?|(?:verdoppelt|verdreifacht|halbiert) (?:die|den|das) (?:zahl|anzahl|menge|rate|risiko|kosten|preis|anteil)", STRONG),
    cue("half of|die hälfte", MEDIUM),
    cue("(?:is|are|went|has gone|have gone) up|(?:doubled|tripled|doubles?|triples?|skyrocket~|plummet~|verdoppelt|verdreifacht|verdoppelt sich|explodier~)", MEDIUM),
    cue("everyone knows|jeder weiß|always|never|nobody|no one|100 ?%", 0.2),
  ],
  personal_attack: [
    cue("(?:he|she|you|this (?:guy|man|woman|clown)|@\\w+) (?:is|are) (?:just |such |really )?(?:an? )?(?:total |complete |absolute |fucking )?(?:idiot|moron|clown|liar|loser|fraud|crook|traitor|coward|joke|disgrace|psychopath|puppet)", 0.85),
    cue("(?:du|er|sie|der|die) (?:ist|bist) (?:ein|eine) (?:idiot|lügner~|versager~|verräter~|clown|witzfigur|marionette|heuchler~)", 0.85),
    cue("idiot~|moron~|clown~|liar~|loser~|fraud|crook~|traitor~|coward~|pathetic|braindead|brain-?dead|lügner~|versager~|verräter~|heuchler~|witzfigur", 0.5),
    cue("shut up|halt(?:'s)? maul|halt die klappe|sleepy|crooked", MEDIUM),
    // Said of things and of oneself all day ("dumb mistake", "Dumm gelaufen", "crazy week"). The frame "X is a …" above stays.
    cue("stupid|dumb|dumm~|crazy", WEAK),
  ],
  dehumanizing_language: [
    cue(`${GROUP} (?:are|is|sind|ist) (?:just |nothing but |all |nur |nichts als )?(?:animals?|vermin|parasites?|cockroach~|rats|scum|filth|trash|garbage|savages?|a (?:plague|virus|disease|cancer|infestation)|tiere|ungeziefer|parasiten|ratten|abschaum|dreck|pack|eine (?:plage|seuche))`, 0.9),
    cue("subhuman~|untermensch~|sub-human|infest~|vermin|cockroach~|ungeziefer|abschaum|gesindel|viehzeug", 0.55),
    cue("parasit~|scum|savages?|breed like|swarm~ of (?:migrants|people)|flood of (?:migrants|refugees)|flut von|invasoren", MEDIUM),
  ],
  engagement_bait: [
    cue("like and (?:rt|share|retweet|follow)|rt if|retweet if|share if|like if|comment (?:below|\"?\\w+\"? (?:and|to))|tag (?:a friend|someone)|follow (?:for|me for)|drop a (?:comment|like|follow|emoji|reply)|drop a \\p{Extended_Pictographic}|double tap|smash (?:that|the) like", 0.7),
    cue("liken und teilen|teilen wenn|markiere (?:jemanden|einen freund)|folg(?:e|t) (?:mir )?für|kommentier~ (?:mit|unten)|schreib(?:t)? (?:es )?in die kommentare", 0.7),
    cue("drück~ (?:auf )?(?:like|gefällt mir)|lasst (?:ein|einen|ein paar) (?:like|likes|kommentar|kommentare) da", 0.7),
    // Only as a call at the start of a clause: "Der Fluss teilt das Land" is not a request to share.
    cue(`${CLAUSE_START}teilt (?:das|den beitrag|diesen beitrag|dieses video|diesen post)`, 0.7),
    // Name a platform action or ask for an engagement count to distinguish bait from ordinary questions.
    cue([
      "tag (?:at least )?(?:a few|several|two|three|four|five|\\d+) friends",
      "(?:hit|tap|press) (?:the )?share(?: button)?",
      `leave ${GAP} in the comments`,
      "markier(?:e|t)? (?:mindestens )?(?:ein paar|mehrere|zwei|drei|vier|fünf|\\d+) freund~",
      "(?:drück|tipp)(?:e|t)? (?:auf )?teilen",
      `hinterlass(?:e|t)? ${GAP} in den kommentaren`,
    ].join("|"), STRONG),
    cue("agree\\?|who else|am i the only one|thoughts\\?|bin ich der einzige|wer noch|wait for it|watch (?:till|until) the end|bis zum ende", MEDIUM),
    raw(/🧵|👇{1,}/gu, 0.35),
    cue("fyp|foryou|foryoupage|viral|fürdich", WEAK),
  ],
  commercial_persuasion: [
    cue("link in (?:my )?bio|use (?:my )?code|promo ?code|discount~|\\d+ ?% off|buy now|shop now|order now|limited (?:time )?offer|free shipping|rabatt~|gutscheincode|jetzt (?:kaufen|bestellen|sichern)|sonderangebot~", 0.7),
    // No bare "anzeige": it is also a police report and a display board. The label "Anzeige" is read by ai/ads.ts.
    // "sponsored" and "affiliate" only in their label forms: a "sponsored walk" is a charity event, an "affiliate" a branch.
    cue("sponsored (?:by|post|content)|#sponsored|#ad|#anzeige|#werbung|affiliate links?|#affiliate|partnered with|in partnership with|dm me (?:to|for)|sign up (?:now|today)|join my (?:course|program|newsletter)|passive income|get rich|financial freedom", STRONG),
    // Sales and enrolment calls supply the commercial intent that a price tag alone lacks.
    cue([
      "order yours|(?:shop|store|voucher) in (?:my|our) (?:bio|profile)",
      "(?:buy|order) (?:my|our) (?:[\\p{L}-]+ ){0,2}(?:books?|workbooks?|guides?|kits?|templates?)",
      "sign up for (?:my|our) (?:[\\p{L}-]+ ){0,2}(?:courses?|workshops?|programs?)",
    ].join("|"), STRONG),
    cue([
      "(?:bestell(?:e|t|en sie)?|sicher(?:e)? dir) (?:dein|euer|ihr) exemplar",
      "(?:shop|gutschein|kauflink) (?:in (?:mein~|unser~) bio|im profil)",
      "meld(?:e|et) (?:dich|euch) (?:jetzt )?für (?:mein~|unser~) (?:[\\p{L}-]+ ){0,2}(?:kurs~|onlinekurs~|seminar~|workshop~) an",
    ].join("|"), STRONG),
    ...TIE_CUES,
    cue("giveaway|gewinnspiel|crypto|invest~|side hustle", WEAK),
  ],
  // Contra round 2: the phrases, the count hook, the contrast frame and the em dash moved to ai/slop.ts (form rules with
  // their own decision: one stock phrase alone is never shown). The engine takes this signal's score from `slopLocalScore`.
  possible_ai_slop: [],
};
