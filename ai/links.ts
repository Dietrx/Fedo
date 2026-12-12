/**
 * Possible scam links and AI-slop links: local, deterministic rules. No lookups, nothing is opened or resolved.
 *
 * Pure on purpose: no `fetch`, no `chrome`, no `document`, and the ONLY imports are `./normalize` and types. The page
 * script imports this file directly (extension/src/content.ts), so the verdict is there before the post is seen.
 *
 * What it reads: the author's own text, the title, text read from pictures (`imageText`, when the vision wrapper added
 * it), the links the scraper reported, and the account's display name and handle for two rules that are scored but
 * never shown. NOT read: the quoted post, alt texts.
 *
 * Wording rule for everything built on this: "possible", the PATTERN in words, never a verdict on an account, never a
 * percentage. The points are an unmeasured rule score. The lists below are small editorial judgements and go stale.
 *
 * Steps: 1 normalise (ai/normalize.ts) · 2 collect links · 3 score (link points come from the single worst link,
 * text rules fire once each, two guards lower the score) · 4 decide.
 */
import type { FeedItem, LinkReason, LinkVerdict, Signal } from "@contracts";
import { normalizeText } from "./normalize";

/** For tests and debugging. `rules` = ids of every rule and guard that fired. */
export interface LinkScore {
  points: number;
  rules: string[];
  verdict?: LinkVerdict;
}

export interface FiredRule {
  id: string;
  points: number;
}

// ── tables (points copied from the design map; do not tune them without cases) ───────────────────────────────

const POINTS = {
  // link rules: only the worst link counts
  lookalike_domain: 5, userinfo_trick: 5, ip_address: 3, shortened_link: 2, risky_tld: 2, punycode: 2, invite_link: 2,
  redirect: 2, free_hosting: 1, stuffed_host: 1, external_link: 1,
  // an address written so that it is not a link (from the normaliser)
  defanged_link: 3,
  // text and account rules
  seed_phrase: 7, send_to_receive: 5, recovery_contact: 5, wallet_connect: 4, obfuscated_words: 4, reward: 3,
  invest_pitch: 3, earnings_claim: 3, off_platform_contact: 3, support_lookalike_name: 3, dm_ask: 2, urgency: 2,
  invisible_characters: 2, brand_named_link_elsewhere: 2, link_elsewhere: 1, cashtag_stuffing: 1, handle_digits: 1,
  affiliate_link: 1, comment_to_get: 1,
  // guards
  known_destination: -4, warning_wording: -4,
} as const;
type RuleId = keyof typeof POINTS;

/** The post asks the reader for something a scam needs. */
const ASKS = new Set<string>(["seed_phrase", "wallet_connect", "send_to_receive", "reward", "invest_pitch", "earnings_claim", "recovery_contact"]);
/** Link rules that say "this address avoids being recognised". `external_link` is not one: every link has it. */
const EVASIVE_LINK = new Set<string>(["lookalike_domain", "userinfo_trick", "ip_address", "shortened_link", "risky_tld", "punycode", "invite_link", "redirect", "free_hosting", "stuffed_host"]);
const EVASIVE_OTHER = new Set<string>(["defanged_link", "obfuscated_words", "seed_phrase", "off_platform_contact"]);
const FIVE_POINT_LINK = new Set<string>(["lookalike_domain", "userinfo_trick"]);

/**
 * Rules the reader is told about. The others count points only: an ending, an IP address or an account name would read
 * as a verdict on a whole domain ending or on an account.
 */
const REPORTABLE = new Set<string>([
  "wallet_connect", "seed_phrase", "send_to_receive", "reward", "invest_pitch", "earnings_claim", "recovery_contact", "dm_ask",
  "invite_link", "off_platform_contact", "shortened_link", "lookalike_domain", "userinfo_trick", "obfuscated_words", "defanged_link",
  "link_elsewhere", "affiliate_link", "comment_to_get",
] satisfies LinkReason[]);
const MAX_REASONS = 4;
const BLOCK_FROM = 9;
const HINT_FROM = 6;
/**
 * Contra round 2: 0.6 (was 0.85). The local `possible_ai_slop` score is now 0.6 or more exactly when the slop rules
 * LABEL the post (ai/slop.ts `slopLocalScore`). ai/enrich.ts hands this file that RULE score in every mode, never the
 * fused score: a model's estimate may produce the chip, but it never decides a cover that says "a pattern match".
 * Who covers: the ui, by the reader's slop setting (`slopModeOf` in ui/prefs.ts). "off" = nothing; "label" = a chip only;
 * "collapse" (the DEFAULT, by the owner's wish that posts pushing slop links are blocked out directly) = a chip on every
 * slop post and a cover ONLY on a post whose link verdict is this slop block (a labelled post AND a real link AND one of
 * the four patterns below). Lowering this line widens that cover compared with round 1; the rules were run on no real post yet.
 */
const SLOP_FROM = 0.6;
const BAIT_FROM = 0.5;

/**
 * `loose`: the name is distinctive enough to count anywhere inside a host label ("metamaskwallet"). Others need a whole label part ("apple" is in "pineapple").
 * `own` is a short list and always incomplete: a brand's regional and short domains are added as they are met. The same
 * name on ANOTHER ending stays a look-alike on purpose ("metamask.app", "paypal.xyz" are classic phishing forms).
 */
const BRANDS: Record<string, { own: string[]; loose?: boolean; words?: string }> = {
  metamask: { own: ["metamask.io"], loose: true },
  phantom: { own: ["phantom.com", "phantom.app"] },
  trustwallet: { own: ["trustwallet.com"], loose: true, words: "trust ?wallet" },
  ledger: { own: ["ledger.com"] },
  trezor: { own: ["trezor.io"], loose: true },
  coinbase: { own: ["coinbase.com"], loose: true },
  binance: { own: ["binance.com", "binance.us"], loose: true },
  kraken: { own: ["kraken.com"] },
  uniswap: { own: ["uniswap.org"], loose: true },
  opensea: { own: ["opensea.io"], loose: true },
  paypal: { own: ["paypal.com", "paypal.me", "paypal.de", "paypal.co.uk"], loose: true },
  tesla: { own: ["tesla.com"] },
  apple: { own: ["apple.com", "apple.co", "apple.news", "icloud.com"] },
  microsoft: { own: ["microsoft.com", "microsoftonline.com", "live.com", "office.com"], loose: true },
  // Not `loose`: the Sparkassen are a federation of hundreds of own domains ("kreissparkasse-koeln.de"), see `federated`.
  sparkasse: { own: ["sparkasse.de"] },
  dhl: { own: ["dhl.com", "dhl.de", "dhl.co.uk"] },
};
const BRAND_DOMAINS = new Set(Object.values(BRANDS).flatMap((b) => b.own));

const SHORTENERS = new Set([
  "bit.ly", "tinyurl.com", "t.ly", "is.gd", "v.gd", "cutt.ly", "rebrand.ly", "rb.gy", "shorturl.at", "ow.ly", "buff.ly", "tiny.cc", "s.id",
  "goo.su", "clck.ru", "bit.do", "shorte.st", "adf.ly", "ouo.io", "urlz.fr", "dub.sh", "t1p.de", "lnk.bio", "qr.ae",
]);
const INVITE = new Set(["t.me", "telegram.me", "telegram.dog", "wa.me", "chat.whatsapp.com", "api.whatsapp.com", "discord.gg", "signal.group", "line.me"]);
const FREE_HOSTING = [
  "pages.dev", "vercel.app", "netlify.app", "web.app", "firebaseapp.com", "github.io", "r2.dev", "workers.dev", "webflow.io", "blogspot.com",
  "carrd.co", "linktr.ee", "telegra.ph", "weebly.com", "wixsite.com", "docs.google.com", "forms.gle", "sites.google.com",
];
/** top, xyz, shop: named in sources that were read. The rest comes from search summaries or is an own pick (UNVERIFIED). */
const RISKY_TLD = new Set([
  "top", "xyz", "shop", "xin", "bond", "help", "win", "cfd", "click", "sbs", "icu", "cyou", "lol", "vip", "buzz", "rest", "monster", "quest",
  "zip", "mov", "tk", "ml", "ga", "cf", "gq", "live", "online", "site", "fun", "link", "claims",
]);
/** Major news and reference sites, plus github.com, `.gov` and the listed brands' own domains. */
const KNOWN = new Set([
  "thesun.co.uk", "dailymail.co.uk", "telegraph.co.uk", "independent.co.uk", "thetimes.com", "sky.com", "politico.com", "politico.eu",
  "axios.com", "cnbc.com", "nbcnews.com", "cbsnews.com", "usatoday.com", "latimes.com", "theatlantic.com", "time.com", "cbc.ca",
  "abc.net.au", "lemonde.fr", "elpais.com", "france24.com", "euronews.com", "bild.de", "welt.de", "n-tv.de", "t-online.de", "zdf.de",
  "handelsblatt.com", "heise.de", "nzz.ch", "srf.ch", "orf.at", "derstandard.at", "nature.com", "science.org",
  "reuters.com", "apnews.com", "bbc.com", "bbc.co.uk", "nytimes.com", "washingtonpost.com", "theguardian.com", "wsj.com", "ft.com",
  "bloomberg.com", "cnn.com", "npr.org", "economist.com", "aljazeera.com", "dw.com", "spiegel.de", "zeit.de", "faz.net", "sueddeutsche.de",
  "tagesschau.de", "coindesk.com", "wikipedia.org", "redcross.org", "who.int", "europa.eu", "github.com",
]);
/** Help pages of a company whose main domain also hosts anybody's forms and sites (so the domain itself is not on KNOWN). */
const KNOWN_HOSTS = new Set(["support.google.com", "accounts.google.com", "myaccount.google.com"]);
const TWO_LEVEL = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "co.nz", "co.jp", "co.kr", "co.in", "co.za", "co.id", "com.br", "com.mx",
  "com.ar", "com.tr", "com.cn", "com.hk", "com.sg", "com.tw",
]);
/** Endings a bare "name.tld" in running text may have. Short words that are also endings (it, at, is, to, me, in) are left out; listed hosts below cover them. */
const BARE_TLD = new Set([
  "com", "net", "org", "io", "co", "app", "dev", "info", "biz", "ai", "finance", "exchange", "network", "foundation", "cash", "money", "club",
  "store", "tech", "de", "uk", "fr", "es", "nl", "ch", "eu", "ru", "cn", "jp", "au", "ca", "br", "pl", "se", "tr", "ua",
  ...[...RISKY_TLD].filter((t) => t !== "zip" && t !== "mov"), // "photo.zip" and "clip.mov" are file names
]);
const LISTED_HOSTS = new Set([...SHORTENERS, ...INVITE, ...FREE_HOSTING, "amzn.to", "go.linkby.com", "t.co", "youtu.be"]);

// ── patterns (matched on the normalised, lower-cased text with the addresses taken out) ──────────────────────

const B = "(?<![\\p{L}\\p{N}])";
const E = "(?![\\p{L}\\p{N}])";
const words = (source: string) => new RegExp(`${B}(?:${source})${E}`, "u");
/** up to `n` characters of the same sentence (a decimal point does not end it) */
const gap = (n: number) => `(?:(?!\\. )[^!?]){0,${n}}?`;
const APOS = "['’]?";
/** The currency sign first ("$32,000", "€ 500"). */
const MONEY_SIGN_FIRST = "[$€£] ?\\d[\\d.,]*k?";
/** Either way round: German writes the number first ("3.000 €", "500€", "200 Euro"). */
const MONEY = `(?:${MONEY_SIGN_FIRST}|\\d[\\d.,]*k? ?(?:[€$£]|(?:euro|eur|usd|dollar)(?![\\p{L}])))`;
const COIN_UNIT = "(?:btc|eth|sol|usdt|usdc|bnb|xrp|doge|bitcoin|ethereum|solana|coins?|tokens?)";
/** What a "send … get … back" lure asks for: money or coins, as an amount. */
const AMOUNT = `(?:${MONEY}|\\d[\\d.,]*k? ?${COIN_UNIT}${E})`;
const ASSET = "(?:accounts?|wallets?|funds|money|crypto|coins|bitcoin|konto|geld)";
/** Bounded: an open-ended run made every digit of a long number table the start of a new scan (seconds on 20,000 characters). */
const PHONE = "\\+?\\d[\\d ().\\-]{7,20}\\d";
const BRAND_WORDS = Object.entries(BRANDS).map(([name, b]) => b.words ?? name).join("|");

const SEED = new RegExp(
  `${B}(?:(?:seed|recovery|secret|backup) ?-?phrases?|(?:12|24|twelve|twenty-?four)[- ]words?(?: [a-z]+)? phrases?|private keys?|mnemonic|` +
    `wiederherstellungsphrase|geheimphrase|privat(?:e[rnm]?)? schlüssel)${E}`,
  "gu",
);
const NEGATED = words(`never|not|don${APOS}t|won${APOS}t|nie|niemals|nicht|kein(?:e[rnms]?)?`);
/**
 * The post ASKS for the phrase: an imperative or a request in the same clause. Whole words, so a report in the past
 * tense ("victims entered their seed phrase on a fake site") and a guide ("how to store your seed phrase") are no ask.
 */
const SEED_REQUEST = words(
  "enter|type|share|send|provide|submit|confirm|validate|verify|import|paste|input|give|gib|gebt|geben sie|eingeben|eingib|teile|teilt|sende|sendet|schick|schicke|schickt",
);
/** Somebody else's phrase is being talked about ("stole their seed phrases"). German "ihre" is also the polite "your": not listed. */
const THIRD_PERSON = /(?<![\p{L}\p{N}])(?:their|his|her|victims?['’]?s?|users?['’]s?|deren|seine[rnm]?|dessen)\s+(?:[\p{L}\p{N}-]+\s+){0,2}$/u;

const SEND_TO_RECEIVE = [
  // "double your impact" is a charity line: money or coins have to follow.
  new RegExp(`${B}double your (?:money|btc|eth|bitcoin|crypto|coins?|deposit|investment|usdt|sol|tokens?|funds|${MONEY})`, "u"),
  words(`send(?:s|ing)? (?:you )?back (?:double|twice|2x)`),
  words(`verdoppl[\\p{L}]* (?:dein|euer|ihr)[\\p{L}]* (?:geld|einsatz|btc|bitcoin|coins?|einzahlung|krypto)`),
];
/**
 * "Send … and get … back". A trade-in ("send us your old phone and get £200 back") and a cashback offer ("send the
 * receipt and get €30 back") are worded the same, so what is SENT has to be money or coins: an amount right after the
 * verb, or a post that talks about coins.
 */
const SEND_BACK = [
  words(`send${E}${gap(60)}${B}(?:get|receive)${E}${gap(40)}${B}back`),
  words(`(?:schick|send)[\\p{L}]*${E}${gap(50)}${B}und (?:erhalte|erhaltet|bekomm[\\p{L}]*)${E}${gap(40)}${B}zurück`),
];
const SEND_AMOUNT_BACK = [
  new RegExp(`${B}send${E}(?: [\\p{L}]+){0,2} ${AMOUNT}${gap(60)}${B}(?:get|receive)${E}${gap(40)}${B}back${E}`, "u"),
  new RegExp(`${B}(?:schick|send)[\\p{L}]*${E}(?: [\\p{L}]+){0,2} ${AMOUNT}${gap(50)}${B}und (?:erhalte|erhaltet|bekomm[\\p{L}]*)${E}${gap(40)}${B}zurück${E}`, "u"),
];
const RECOVERY = [
  words(`(?:recover(?:ed|ing|s)?|restor(?:e|ed|ing|es)|unlock(?:ed|ing|s)?|retriev(?:e|ed|ing))${E}${gap(50)}${B}${ASSET}`),
  words(`${ASSET}${E}${gap(50)}${B}(?:recovered|restored|unlocked|retrieved|wiederhergestellt|zurückgeholt|zurückbekommen|entsperrt)`),
  words("support desk|help ?desk|recovery (?:expert|agent|specialist|service|team)|ethical hacker"),
];
const GOT_BACK = words(`(?:got|get|getting) (?:it|them|everything|my ${ASSET}) back`);
const ASSET_WORD = words(ASSET);
const CONTACT = new RegExp(`@[a-z0-9_]{2,}|${B}(?:telegram|whatsapp|signal|form|formular)${E}`, "u");

/**
 * "Claim your …", "presale" and "pump" are everyday words too ("claim your free ticket", "presale tickets", "bike pump").
 * They count only in a post that also talks about coins: narrower than the design map, so that a concert presale with a
 * shortened link is not told it "promises trading profits".
 */
const COIN_TALK = new RegExp(
  `${B}(?:tokens?|coins?|crypto|krypto|airdrops?|nfts?|wallets?|btc|eth|sol|usdt|usdc|bitcoin|ethereum|solana|defi|web3|blockchain|memecoins?|staking)${E}|${B}\\$[a-z]{2,10}${E}`,
  "u",
);
const WALLET_CONNECT = [
  words(`(?:connect|verify|validate|sync|synchroni[sz]e|authenticate|link)(?: (?:your|ur|the|my|a))? wallets?`),
  words("wallets? (?:verbinden|verknüpfen|verifizieren|bestätigen)|verbinde (?:dein|deine|ihr|ihre) wallet"),
  words("airdrop is (?:now )?live|check (?:your |ur )?(?:eligibility|allocation)|free mint"),
];
const CLAIM = [words("claim (?:your|ur|free|now)"), new RegExp(`${B}claim [$€£]`, "u")];
const REWARD = [
  words("airdrops?|free (?:btc|eth|bitcoin|crypto|tokens?|coins?|nfts?|usdt|sol)"),
  words(`${MONEY} bonus|\\d[\\d.,]* ?(?:usdt|usdc|usd|eur|euro) bonus|first \\d[\\d.,]* (?:users|people|followers|wallets|holders)`),
  words("gratis[- ]?(?:btc|bitcoin|tokens?|coins?|krypto)"),
];
/**
 * Every brand, band and bakery runs a giveaway or a raffle. These words count only in a post that also talks about coins
 * or names a money amount.
 */
const REWARD_GENERIC = [words("giveaways?|giving away|give away|gewinnspiel[\\p{L}]*|verlosung(?:en)?")];
const MONEY_IN_TEXT = new RegExp(`${B}${MONEY}`, "u");
const INVEST = [
  words("trading signals?|1000?x|\\d{2,4}x (?:gains?|returns?|profits?|gem)|copy[- ]?trading"),
  words("guaranteed (?:profits?|returns?|income|gains?)|vip (?:group|channel|signals?|gruppe)|garantiert[\\p{L}]* (?:rendite|gewinn[\\p{L}]*)|krypto-?signale"),
];
const INVEST_WITH_COINS = [words("pump(?:s|ing)?|pre-?sale")];
const EARNINGS = [
  words(
    `(?:made|make|making|earn|earned|earning|verdient|verdiene|verdienen)${E}.{0,24}?${MONEY}${E}.{0,30}?${B}(?:in|within|a|per|every|pro|am)` +
      ` (?:(?:just |only |nur )?\\d+ )?(?:days?|weeks?|months?|hours?|tag[\\p{L}]*|woche[\\p{L}]*|monat[\\p{L}]*|stunde[\\p{L}]*)`,
  ),
  // The sign-first form only: "900 € pro Monat" is also a rent. The number-first form needs an earning verb (next entry).
  new RegExp(`${MONEY_SIGN_FIRST} (?:a|per|every|pro|am) (?:day|week|month|tag|woche|monat)${E}`, "u"),
  // German puts the verb last: "3.000 € pro Woche von zu Hause verdienen".
  new RegExp(`${B}${MONEY} (?:pro|am|im|in|in der|innerhalb von|jeden|jede) (?:(?:nur )?\\d+ )?(?:tag|woche|monat|stunde)[\\p{L}]*${E}${gap(50)}${B}verdien[\\p{L}]*`, "u"),
  new RegExp(`${B}turn(?:ed|s|ing)? ${MONEY} into ${MONEY}`, "u"),
  new RegExp(`${B}aus ${MONEY}${E}${gap(50)}${MONEY}${E}${gap(12)}${B}(?:gemacht|geworden)${E}`, "u"),
];
const OFF_PLATFORM = [
  new RegExp(`${B}(?:whatsapp|telegram|signal)${E}.{0,30}?${PHONE}`, "u"),
  new RegExp(`${PHONE}.{0,30}?${B}(?:whatsapp|telegram|signal)${E}`, "u"),
];
const DM_ASK = [
  words("dm (?:me|him|her|us|them)|via dms?|per dm|inbox me|message me on|send (?:me|us|him|her) a (?:dm|message)"),
  words("send (?:a |us a |me a )?(?:dm|direct message)|direct message (?:to )?(?:us|me|our)"),
  words("schreib[\\p{L}]* (?:mir|uns|ihm|ihr) (?:eine |ne )?(?:dm|pn|nachricht)"),
  words("schreib[\\p{L}]* (?:ihm|ihr|uns|mir) (?:auf|bei|per) (?:telegram|whatsapp|signal)"),
];
const URGENCY = [
  words("only \\d+ (?:hours?|hrs?|days?|minutes?|mins?|spots?|seats?) left|ends? (?:today|tonight|soon|at midnight|in \\d+ (?:hours?|days?|minutes?))"),
  words("last chance|hurry|nur noch heute|nur noch \\d+ (?:stunden|tage|minuten|plätze)|letzte chance"),
];
const LINK_ELSEWHERE = [
  words("link in (?:the |my |our )?(?:bio|repl(?:y|ies)|comments?|profile|first comment|thread|description)"),
  words("link in (?:der|meiner|unserer) bio|link im (?:profil|kommentar|ersten kommentar|thread)|link in den kommentaren|links? below"),
  new RegExp(`${B}links? ?👇`, "u"),
];
const COMMENT_TO_GET = [
  words(`(?:comment|reply)${E}${gap(40)}${B}and (?:i${APOS}ll|i will|we${APOS}ll|we will) (?:send|dm|message|share)`),
  words(`kommentier[\\p{L}]*${E}${gap(40)}${B}und ich (?:schick|send)[\\p{L}]*`),
];
/**
 * NOT a bare `ref=` or `tag=`: share buttons add them to every address ("youtube.com/playlist?list=…&ref=share").
 * `tag=` counts on an Amazon address only.
 */
const AFFILIATE = /amzn\.to\/|[?&]aff(?:iliate)?_?id=|go\.linkby\.com/u;
const AMAZON_TAG = /^(?:[a-z0-9-]+\.)*amazon\.[a-z.]{2,6}$/u;
const isAffiliate = (url: URL) => AFFILIATE.test(url.href) || (AMAZON_TAG.test(hostOf(url)) && /[?&]tag=/u.test(url.search));
const CASHTAG = new RegExp(`${B}\\$[a-z]{2,10}${E}`, "gu");
const WARNING = words(
  `scam alert|beware|don${APOS}t click|do not click|phishing|is a scam|are scams?|it${APOS}s a scam|will never ask|vorsicht|warnung|betrug|nicht (?:an)?klicken`,
);
const NOT_A_WARNING = words("not a scam|no scam|kein betrug|kein scam");
const BRAND_IN_TEXT = words(BRAND_WORDS);
const SUPPORT_NAME = words(`(?:${BRAND_WORDS})[ _-]*(?:support|help|helps|care|desk|official)`);
const HANDLE_DIGITS = /^[a-z_]+\d{4,}$/u;

const any = (patterns: RegExp[], text: string) => patterns.some((re) => re.test(text));

// ── step 2: links ─────────────────────────────────────────────────────────────────────────────────────────────

interface Link {
  url: URL;
  host: string;
  /** an unexpanded t.co address with nothing to show for where it leads: every link on X is one, so it is not a shortener */
  bareTco: boolean;
}

const SCHEME_URL = /https?:\/\/[^\s<>"“”„]+/gu;
const BARE = /(?<![\p{L}\p{N}@._\-/])(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}(?:\/[^\s<>"“”„]*)?/gu;

function parse(address: string): URL | undefined {
  const clean = address.trim().replace(/[.,;:!?)\]}'"…»]+$/u, "");
  if (!clean) return undefined;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(clean) ? clean : `https://${clean}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes(".") ? url : undefined;
  } catch {
    return undefined;
  }
}

const hostOf = (url: URL) => url.hostname.toLowerCase().replace(/^www\./, "");
const tldOf = (host: string) => host.slice(host.lastIndexOf(".") + 1);

/** Last two labels, or three for a short list of two-level endings. No full public-suffix list: a known limit. */
function registrable(host: string): string {
  const labels = host.split(".");
  const two = labels.slice(-2).join(".");
  return TWO_LEVEL.has(two) && labels.length >= 3 ? labels.slice(-3).join(".") : two;
}

const onList = (host: string, list: Iterable<string>) => [...list].find((entry) => host === entry || host.endsWith(`.${entry}`));

function collectLinks(item: FeedItem, text: string): { links: Link[]; plain: string } {
  const links: Link[] = [];
  const seen = new Set<string>();
  const add = (url: URL | undefined, bareTco = false) => {
    if (!url) return;
    const host = hostOf(url);
    const key = host + url.pathname.replace(/\/$/, "").toLowerCase() + url.search.toLowerCase() + (url.username ? `@${url.username}` : "");
    if (seen.has(key)) return;
    seen.add(key);
    links.push({ url, host, bareTco: bareTco || host === "t.co" });
  };

  for (const ref of item.links ?? []) {
    const url = parse(ref.url);
    if (url && hostOf(url) === "t.co") {
      // X hands out t.co addresses. When the post shows where one leads ("bit.ly/3xYz"), that domain is judged.
      const shown = ref.display ? parse(ref.display) : undefined;
      if (shown && hostOf(shown) !== "t.co") add(shown);
      else add(url, true);
    } else add(url);
  }

  let plain = text.replace(SCHEME_URL, (match) => {
    add(parse(match));
    return " ";
  });
  plain = plain.replace(BARE, (match) => {
    const url = parse(match);
    if (!url) return match;
    const host = hostOf(url);
    if (!BARE_TLD.has(tldOf(host)) && !onList(host, LISTED_HOSTS)) return match;
    add(url);
    return " ";
  });
  return { links, plain: plain.replace(/\s+/g, " ").trim() };
}

// ── step 3: score ─────────────────────────────────────────────────────────────────────────────────────────────

interface ScoredLink {
  fired: FiredRule[];
  points: number;
  domain: string;
  known: boolean;
}

function brandInHost(host: string): string | undefined {
  const labels = host.split(".");
  const parts = labels.flatMap((l) => l.split("-"));
  for (const [name, brand] of Object.entries(BRANDS)) {
    if (brand.loose ? labels.some((l) => l.includes(name)) : parts.includes(name)) return name;
  }
  return undefined;
}

/**
 * A brand that IS many domains. The Sparkassen: "sparkasse-koelnbonn.de", "berliner-sparkasse.de" belong to the regional
 * banks and cannot be listed. Only on ".de"; "sparkasse-sicherheit.com" stays a look-alike.
 */
function federated(brand: string, reg: string): boolean {
  if (brand !== "sparkasse" || !reg.endsWith(".de")) return false;
  const label = reg.slice(0, -3);
  return label.startsWith("sparkasse-") || label.endsWith("-sparkasse");
}

/** A news or reference site, a government site or a listed help page: "this link is a source". Never an address with a user part. */
function isKnown(url: URL): boolean {
  const host = hostOf(url);
  if (url.username || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) return false;
  const labels = host.split(".");
  const tld = tldOf(host);
  return KNOWN.has(registrable(host)) || KNOWN_HOSTS.has(host) || tld === "gov" || (labels.at(-2) === "gov" && tld.length === 2);
}

/** For ai/kind.ts: does this address lead to a news or reference site (the short list above)? Nothing is opened. */
export function isKnownSource(address: string): boolean {
  const url = parse(address);
  return Boolean(url) && isKnown(url!);
}

function scoreLink(link: Link): ScoredLink {
  const { url, host } = link;
  const reg = registrable(host);
  const fired: FiredRule[] = [];
  const fire = (id: RuleId) => void fired.push({ id, points: POINTS[id] });
  const done = (domain: string, known = false): ScoredLink => ({ fired, points: fired.reduce((n, f) => n + f.points, 0), domain, known });

  if (link.bareTco) {
    fire("external_link");
    return done(host);
  }
  const labels = host.split(".");
  const isIp = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.startsWith("[");
  const userinfo = url.username.includes(".");
  const ownBrand = BRAND_DOMAINS.has(reg);
  const tld = tldOf(host);
  const known = !userinfo && !isIp && (ownBrand || isKnown(url));
  if (known) return done(reg, true);

  const listed = onList(host, SHORTENERS) ?? onList(host, INVITE) ?? onList(host, FREE_HOSTING);
  if (userinfo) fire("userinfo_trick");
  const brand = brandInHost(host);
  if (brand && !ownBrand && !federated(brand, reg)) fire("lookalike_domain");
  if (isIp) fire("ip_address");
  if (onList(host, SHORTENERS)) fire("shortened_link");
  if (!isIp && RISKY_TLD.has(tld)) fire("risky_tld");
  if (labels.some((l) => l.startsWith("xn--"))) fire("punycode");
  if (onList(host, INVITE) || (reg === "discord.com" && url.pathname.startsWith("/invite"))) fire("invite_link");
  if (/[?&](?:url|u|redirect|next|target|dest)=https?(?::|%3a)/i.test(url.search)) fire("redirect");
  if (onList(host, FREE_HOSTING)) fire("free_hosting");
  // Hyphens inside a punycode label are part of the encoding, not of the name.
  const hyphens = labels.filter((l) => !l.startsWith("xn--")).join(".").split("-").length - 1;
  if (!isIp && (hyphens >= 3 || labels.length >= 5)) fire("stuffed_host");
  if (!fired.length) fire("external_link");
  return done(isIp ? host : (listed ?? reg));
}

/**
 * Does the post ASK for a seed phrase? A wording for it, in a clause that is not negated ("never share your seed
 * phrase"), that holds a request ("enter", "send", "gib … ein") and that is not about somebody else's phrase ("stole
 * their seed phrases"). A news report or a guide that only mentions the phrase is no ask.
 */
function asksForSeed(text: string): boolean {
  const boundary = /\. |[!?;]/gu;
  for (const m of text.matchAll(SEED)) {
    const before = text.slice(0, m.index);
    const lead = before.slice(Math.max(before.lastIndexOf(". "), before.lastIndexOf("!"), before.lastIndexOf("?"), before.lastIndexOf(";")) + 1);
    if (NEGATED.test(lead) || THIRD_PERSON.test(lead)) continue;
    const rest = text.slice(m.index + m[0].length);
    boundary.lastIndex = 0;
    const end = boundary.exec(rest);
    const clause = lead + m[0] + (end ? rest.slice(0, end.index) : rest);
    if (SEED_REQUEST.test(clause)) return true;
  }
  return false;
}

/** Display name and handle as the two account rules read them. */
function accountRules(item: FeedItem): RuleId[] {
  const out: RuleId[] = [];
  const handle = (item.author.handle ?? "").replace(/^@/, "").toLowerCase();
  const name = (item.author.displayName ?? "").normalize("NFKC").toLowerCase();
  const brand = name && SUPPORT_NAME.test(name) ? Object.keys(BRANDS).find((b) => words(BRANDS[b]!.words ?? b).test(name)) : undefined;
  if (brand && ![brand, `${brand}support`, `${brand}help`, `${brand}helps`, `${brand}care`, `ask${brand}`].includes(handle)) out.push("support_lookalike_name");
  if (HANDLE_DIGITS.test(handle)) out.push("handle_digits");
  return out;
}

interface Scored {
  fired: FiredRule[];
  domain?: string;
  /** an address was found in the post (step 2) or reported by the scraper */
  hasLink: boolean;
}

function scoreItem(item: FeedItem): Scored {
  const body = [item.title, item.text, (item as { imageText?: string }).imageText].filter((t): t is string => Boolean(t && t.trim())).join("\n");
  const norm = normalizeText(body);
  const { links, plain } = collectLinks(item, norm.text);

  const fired: FiredRule[] = [];
  const fire = (id: RuleId) => void fired.push({ id, points: POINTS[id] });

  // Link points: the single worst link.
  const scoredLinks = links.map(scoreLink);
  const worst = scoredLinks.reduce<ScoredLink | undefined>((a, b) => (!a || b.points > a.points ? b : a), undefined);
  if (worst) fired.push(...worst.fired);
  if (norm.defanged) fire("defanged_link");

  // Text rules: each fires once.
  if (asksForSeed(plain)) fire("seed_phrase");
  const coinTalk = COIN_TALK.test(plain);
  if (any(SEND_TO_RECEIVE, plain) || any(SEND_AMOUNT_BACK, plain) || (coinTalk && any(SEND_BACK, plain))) fire("send_to_receive");
  const dm = any(DM_ASK, plain);
  const account = accountRules(item);
  const recovery = any(RECOVERY, plain) || (GOT_BACK.test(plain) && ASSET_WORD.test(plain));
  // Who to turn to: a DM, a handle or a messenger, an account that carries a brand's support name, or a link that avoids
  // being recognised. A plain link is not one: a help page and a news report about account recovery have a link too.
  const evasiveLink = Boolean(worst?.fired.some((f) => EVASIVE_LINK.has(f.id)));
  if (recovery && (evasiveLink || dm || CONTACT.test(plain) || account.includes("support_lookalike_name"))) fire("recovery_contact");
  if (any(WALLET_CONNECT, plain) || (coinTalk && any(CLAIM, plain))) fire("wallet_connect");
  if (norm.obfuscated.length) fire("obfuscated_words");
  if (any(REWARD, plain) || ((coinTalk || MONEY_IN_TEXT.test(plain)) && any(REWARD_GENERIC, plain))) fire("reward");
  if (any(INVEST, plain) || (coinTalk && any(INVEST_WITH_COINS, plain))) fire("invest_pitch");
  if (any(EARNINGS, plain)) fire("earnings_claim");
  if (any(OFF_PLATFORM, plain)) fire("off_platform_contact");
  if (account.includes("support_lookalike_name")) fire("support_lookalike_name");
  if (dm) fire("dm_ask");
  if (any(URGENCY, plain)) fire("urgency");
  // Invisible characters that disguised a watch word already count as obfuscated words.
  if (norm.invisible && !norm.obfuscated.length) fire("invisible_characters");
  const asked = fired.some((f) => ASKS.has(f.id));
  if (asked && BRAND_IN_TEXT.test(plain) && scoredLinks.some((l) => !l.known)) fire("brand_named_link_elsewhere");
  if (any(LINK_ELSEWHERE, plain)) fire("link_elsewhere");
  if ((plain.match(CASHTAG)?.length ?? 0) >= 3) fire("cashtag_stuffing");
  if (account.includes("handle_digits")) fire("handle_digits");
  if (links.some((l) => isAffiliate(l.url))) fire("affiliate_link");
  if (any(COMMENT_TO_GET, plain)) fire("comment_to_get");

  // Guards.
  if (scoredLinks.length && scoredLinks.every((l) => l.known)) fire("known_destination");
  if (WARNING.test(plain) && !NOT_A_WARNING.test(plain)) fire("warning_wording");

  return { fired, domain: worst?.domain ?? scoredLinks[0]?.domain, hasLink: links.length > 0 || Boolean(item.links?.length) };
}

// ── step 4: decide ────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The verdict for a list of fired rules, or none. INVARIANT: a verdict always names at least one reason, because the
 * bar on the page has to say the pattern in words. `reasons` is built first; when it is empty there is NO verdict,
 * whatever the points are. With today's tables that cannot happen for a scam verdict (every ask and both 5-point link
 * rules are reportable); the guard is here so a later rule change cannot produce a bar without words.
 */
export function buildLinkVerdict(action: LinkVerdict["action"], fired: FiredRule[], domain?: string): LinkVerdict | undefined {
  const reasons = fired
    .filter((f) => f.points > 0 && REPORTABLE.has(f.id))
    .map((f, order) => ({ ...f, order }))
    .sort((a, b) => b.points - a.points || a.order - b.order)
    .slice(0, MAX_REASONS)
    .map((f) => f.id as LinkReason);
  if (!reasons.length) return undefined;
  return { action, kind: "scam", reasons, ...(domain ? { domain } : {}), provider: "rules" };
}

/**
 * block: no warning wording, at least one ask, at least one evasive feature, 9 points or more.
 * hint:  6 points or more and (an ask, or a link rule worth 5 points).
 * The evasive feature is the important condition: a token claim on a clean domain of its own is word for word what real
 * projects post, so it stops at a hint.
 */
export function decideLink(fired: FiredRule[], domain?: string): LinkVerdict | undefined {
  const ids = new Set(fired.map((f) => f.id));
  const points = fired.reduce((n, f) => n + f.points, 0);
  const ask = fired.some((f) => ASKS.has(f.id));
  const evasive = fired.some((f) => EVASIVE_LINK.has(f.id) || EVASIVE_OTHER.has(f.id)) || (ids.has("dm_ask") && ids.has("recovery_contact"));
  if (!ids.has("warning_wording") && ask && evasive && points >= BLOCK_FROM) return buildLinkVerdict("block", fired, domain);
  if (points >= HINT_FROM && (ask || fired.some((f) => FIVE_POINT_LINK.has(f.id)))) return buildLinkVerdict("hint", fired, domain);
  return undefined;
}

/** For ai/kind.ts: did a rule fire that a scam needs (an ask) or that hides where a link leads? Such a post is no "news report". */
export const asksOrEvades = (rules: string[]): boolean => rules.some((id) => ASKS.has(id) || EVASIVE_LINK.has(id) || EVASIVE_OTHER.has(id));

/** A news page is full of links, and the reader's own draft or marked text is never judged. */
const neverJudged = (item: FeedItem) => item.kind === "draft" || item.kind === "selection" || item.kind === "article" || item.platform === "web";

/**
 * AI-slop link: a post that reads mass-produced (`possible_ai_slop` at `SLOP_FROM` or more), carries a REAL link, and shows one
 * of four patterns. A pointer such as "link in bio" is not a link. `bait_with_link` is a reason, not a scored rule.
 */
function slopVerdict(scored: Scored, signals: Signal[]): LinkVerdict | undefined {
  const score = (key: Signal["key"]) => signals.find((s) => s.key === key)?.score ?? 0;
  if (score("possible_ai_slop") < SLOP_FROM || !scored.hasLink) return undefined;
  const ids = new Set(scored.fired.map((f) => f.id));
  const reasons: LinkReason[] = (["affiliate_link", "comment_to_get", "link_elsewhere"] as const).filter((id) => ids.has(id));
  if (score("engagement_bait") >= BAIT_FROM) reasons.push("bait_with_link");
  if (!reasons.length) return undefined;
  return { action: "block", kind: "slop", reasons, ...(scored.domain ? { domain: scored.domain } : {}), provider: "rules" };
}

/** Points, fired rules and the verdict. Pass `signals` to also look for an AI-slop link (only when no scam verdict was reached). */
export function scoreLinks(item: FeedItem, signals?: Signal[]): LinkScore {
  const scored = scoreItem(item);
  const points = scored.fired.reduce((n, f) => n + f.points, 0);
  const rules = scored.fired.map((f) => f.id);
  if (neverJudged(item)) return { points, rules };
  const verdict = decideLink(scored.fired, scored.domain) ?? (signals ? slopVerdict(scored, signals) : undefined);
  return verdict ? { points, rules, verdict } : { points, rules };
}

export function linkVerdictOf(item: FeedItem, signals?: Signal[]): LinkVerdict | undefined {
  return neverJudged(item) ? undefined : scoreLinks(item, signals).verdict;
}
