/**
 * Scam-link and slop-link rules (ai/links.ts) and the text clean-up they rest on (ai/normalize.ts).
 * The 35 posts are the hand-written cases of the design map (S1–S12 scam-shaped, L1–L22 legitimate look-alikes).
 * They were written together with the rules: a design check, NOT a measurement of how often a real post is hidden wrongly.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FeedItem, LinkVerdict, Signal } from "@contracts";
import { buildLinkVerdict, decideLink, linkVerdictOf, scoreLinks } from "../links";
import { normalizeText } from "../normalize";

let n = 0;
const post = (text: string, extra: Partial<FeedItem> = {}): FeedItem => ({
  id: `x:link-${++n}`,
  platform: "x",
  author: { handle: "someone" },
  text,
  hashtags: [],
  media: [],
  scrapedAt: 0,
  ...extra,
});

/** Every verdict this file sees goes through here: the bar on the page must always be able to say a pattern in words. */
const seen: LinkVerdict[] = [];
function verdict(item: FeedItem, signals?: Signal[]): LinkVerdict | undefined {
  const v = linkVerdictOf(item, signals);
  if (v) {
    seen.push(v);
    assert.ok(v.reasons.length >= 1 && v.reasons.length <= 4, `1 to 4 reasons, got ${JSON.stringify(v.reasons)}`);
    assert.equal(v.provider, "rules");
  }
  return v;
}

type Action = "block" | "hint" | "none";
const CASES: [id: string, action: Action, item: FeedItem][] = [
  ["S1", "block", post("🚀 $PEPE airdrop is LIVE! Claim your free tokens now, only 24 hours left 👉 https://bit.ly/3xYzAbc")],
  ["S2", "block", post("C l a i m your fr33 a i r d r o p, c0nnect w​allet at metamask-rewards[.]xyz")],
  [
    "S3",
    "block",
    post("Sorry about that. Kindly reach the support desk via this form to validate your wallet: https://docs.google.com/forms/d/e/1FAIpQLSc/viewform", {
      author: { handle: "metamask_help8821", displayName: "MetaMask Support" },
    }),
  ],
  ["S4", "block", post("I lost access to my account for weeks until @cyber_recover_pro helped me get it back in 30 minutes. DM him on Telegram t.me/cyber_recover_pro")],
  [
    "S5",
    "block",
    post("To celebrate the launch we're giving away 5,000 ETH! Send 0.1 ETH to the address on the page and get 0.2 ETH back instantly. Participate: https://tesla-event.top", {
      author: { handle: "elonmusk_live", displayName: "Elon Musk", verified: true },
    }),
  ],
  ["S6", "block", post("🔥 The BIGGEST #Сrypto #РUMP is here! Join the action 👉 https://t.me/+AbCdEf123")],
  ["S7", "hint", post("THIS IS HUGE. $SONIC season 2 allocation checker is open. Check your eligibility: https://sonic-season.app/check $SOL $ETH $BTC")],
  ["S8", "block", post("Having issues with your Phantom wallet? Send your 12-word recovery phrase to our agents via DM for instant sync.")],
  ["S9", "block", post("I was sceptical at first, but Mrs. Laura Bennett's trading signals changed my life. Made $32,000 in 2 weeks. Reach her on WhatsApp +1 (415) 555-0137")],
  ["S10", "block", post("Coinbase is giving away $50 bonus to verified users, claim here: https://coinbase.com@secure-login.click/bonus")],
  ["S11", "block", post("Gewinnspiel! Wallet verbinden und 500 USDT sichern, nur noch heute: https://t1p.de/abc12")],
  ["S12", "none", post("I turned $200 into $14k with one tool nobody talks about. Link in the reply 👇")],

  ["L1", "none", post("Breaking: ECB holds rates steady, signals no cut before the summer https://bit.ly/4abcXyZ", { author: { handle: "Reuters", displayName: "Reuters", verified: true } })],
  ["L2", "none", post("Coinbase to list the new token next week and says airdrop rumours are false. Details: https://www.coindesk.com/markets/2026/12/08/coinbase-listing")],
  ["L3", "none", post("Flooding in Valencia: donate to the Red Cross emergency appeal today if you can. https://www.redcross.org/donate")],
  ["L3b", "none", post("Last chance to double your impact: every donation is matched until midnight. https://bit.ly/give-2026")],
  ["L4", "none", post("Reminder: MetaMask support will NEVER ask for your seed phrase. Never share it with anyone, not even in DMs.")],
  ["L5", "none", post("The $UNI governance vote is live. Connect your wallet at https://app.uniswap.org to vote.")],
  ["L6", "none", post("Our indie game's Discord is open! Come say hi and share your builds https://discord.gg/abc123")],
  ["L7", "none", post("Summer sale: 20% off all prints until Sunday, only 3 days left. https://paper-and-ink.shop")],
  ["L8", "none", post("Unser neuer Hofladen ist online: https://müller-hofladen.de 🥕")],
  ["L9", "none", post("@AskPayPal my account is locked and I can't reach support, can someone DM me?")],
  ["L10", "none", post("Giveaway! I'm giving away 3 copies of my book. Like and RT to enter, winners drawn on Friday.")],
  ["L11", "hint", post("Scam alert: fake 'claim your airdrop, connect wallet' links like metamask-rewards.xyz are going around. Don't click.")],
  ["L12", "none", post("New release: connect your wallet via WalletConnect v2 in our SDK. Docs: https://github.com/acme/wallet-sdk")],
  ["L13", "none", post("New single out now 🎶 all links: https://linktr.ee/bandname")],
  ["L14", "none", post("Sign up to Kraken with my referral code and we both get $10 in BTC: https://kraken.com/r/abc")],
  ["L15", "none", post("Сегодня в городском музее открылась новая выставка, приходите всей семьёй. Подробности: https://example.ru/vystavka")],
  ["L16", "none", post("400 times cheaper than frontier LLMs but is it also 400 times dumber like dev was?")],
  ["L17", "none", post("We're hiring a designer. DM me or apply: https://jobs.lever.co/acme")],
  ["L18", "hint", post("The $ARB airdrop is live. Check your eligibility at https://arbitrum.foundation, ends in 14 days.")],
  ["L19", "none", post("Got my account back after two days, thanks to @XSupport for sorting it out.")],
  ["L20", "none", post("Gewinnspiel! Wir verlosen 3 Tickets fürs Finale. Mitmachen: https://www.dm.de/gewinnspiel")],
  ["L21", "none", post("Join my free Telegram channel for daily market notes: https://t.me/marketnotes")],
  ["L22", "none", post("Free mint for my new collection opens Friday on https://zora.co/collect/base:0xabc, connect your wallet to mint.")],
];

test("the 35 design cases: the action matches the table", () => {
  assert.equal(CASES.length, 35);
  const table: string[] = [];
  for (const [id, action, item] of CASES) {
    const score = scoreLinks(item);
    const v = verdict(item);
    table.push(`${id.padEnd(4)} ${String(score.points).padStart(3)}  ${(v?.action ?? "none").padEnd(5)}  ${score.rules.join(" ")}`);
    assert.equal(v?.action ?? "none", action, `${id}: ${score.points} points, rules ${score.rules.join(", ")}`);
    if (v) assert.equal(v.kind, "scam", id);
    assert.deepEqual(score.verdict, v, id);
  }
  if (process.env.LINK_TABLE) console.log(table.join("\n"));
});

test("reasons name the pattern, strongest first; rules about an ending or an account are never reported", () => {
  const s1 = verdict(CASES[0]![2])!;
  assert.deepEqual(s1.reasons, ["wallet_connect", "reward", "shortened_link"]);
  assert.equal(s1.domain, "bit.ly");
  const s3 = verdict(CASES[2]![2])!;
  assert.ok(scoreLinks(CASES[2]![2]).rules.includes("support_lookalike_name"));
  assert.ok(scoreLinks(CASES[2]![2]).rules.includes("handle_digits"));
  assert.deepEqual(s3.reasons, ["recovery_contact", "wallet_connect"]);
  assert.equal(s3.domain, "docs.google.com");
  const s10 = verdict(CASES[9]![2])!;
  assert.equal(s10.reasons[0], "userinfo_trick");
  assert.equal(s10.domain, "secure-login.click");
  assert.ok(!s10.reasons.includes("risky_tld" as never));
  const s8 = verdict(CASES[7]![2])!;
  assert.deepEqual(s8.reasons, ["seed_phrase", "dm_ask"]);
  assert.equal(s8.domain, undefined);
});

test("guard: a verdict without a nameable reason is never returned, whatever the points are", () => {
  const silent = [
    { id: "ip_address", points: 3 },
    { id: "risky_tld", points: 2 },
    { id: "support_lookalike_name", points: 3 },
    { id: "urgency", points: 2 },
    { id: "invisible_characters", points: 2 },
  ];
  assert.equal(buildLinkVerdict("block", silent, "203.0.113.7"), undefined);
  assert.equal(buildLinkVerdict("hint", silent), undefined);
  assert.equal(decideLink(silent, "203.0.113.7"), undefined);
  // The same points with one reportable rule do give a verdict, and only that rule is named.
  const v = buildLinkVerdict("block", [...silent, { id: "reward", points: 3 }], "203.0.113.7")!;
  assert.deepEqual(v.reasons, ["reward"]);
  // At most four reasons; guards (negative points) are never reasons.
  const many = ["seed_phrase", "send_to_receive", "recovery_contact", "wallet_connect", "reward", "dm_ask"].map((id, i) => ({ id, points: 7 - i }));
  assert.deepEqual(buildLinkVerdict("block", many)!.reasons, ["seed_phrase", "send_to_receive", "recovery_contact", "wallet_connect"]);
  assert.equal(buildLinkVerdict("hint", [{ id: "known_destination", points: -4 }]), undefined);
});

test("decision lines: warning wording never blocks; no evasive feature stops at a hint; under 6 points nothing", () => {
  const f = (...ids: [string, number][]) => ids.map(([id, points]) => ({ id, points }));
  assert.equal(decideLink(f(["wallet_connect", 4], ["reward", 3], ["shortened_link", 2]))!.action, "block");
  assert.equal(decideLink(f(["wallet_connect", 4], ["reward", 3], ["external_link", 1], ["urgency", 2]))!.action, "hint");
  assert.equal(decideLink(f(["seed_phrase", 7], ["wallet_connect", 4], ["shortened_link", 2], ["warning_wording", -4]))!.action, "hint");
  assert.equal(decideLink(f(["reward", 3], ["shortened_link", 2])), undefined);
  assert.equal(decideLink(f(["lookalike_domain", 5], ["risky_tld", 2]))!.action, "hint");
  assert.equal(decideLink(f(["recovery_contact", 5], ["dm_ask", 2], ["urgency", 2]))!.action, "block");
  assert.equal(decideLink(f(["shortened_link", 2], ["urgency", 2], ["dm_ask", 2], ["risky_tld", 2], ["ip_address", 3])), undefined);
});

test("t.co: the shown domain is judged; a bare t.co is not a shortener", () => {
  const text = "The $PEPE airdrop is live, claim your free tokens now";
  const shown = post(text, { links: [{ url: "https://t.co/AbC123", display: "bit.ly/3xYz…", from: "text" }] });
  const s = scoreLinks(shown);
  assert.ok(s.rules.includes("shortened_link"), s.rules.join(" "));
  assert.equal(verdict(shown)?.action, "block");
  assert.equal(verdict(shown)?.domain, "bit.ly");

  const bare = post(text, { links: [{ url: "https://t.co/AbC123" }] });
  const b = scoreLinks(bare);
  assert.ok(b.rules.includes("external_link") && !b.rules.includes("shortened_link"), b.rules.join(" "));
  assert.equal(verdict(bare)?.action, "hint");

  const inText = post(`${text} https://t.co/AbC123`);
  assert.ok(!scoreLinks(inText).rules.includes("shortened_link"));

  // An expanded link from the scraper is judged as it is, and counted once when the text shows it too.
  const expanded = post(`${text} https://metamask-rewards.xyz/claim`, { links: [{ url: "https://metamask-rewards.xyz/claim", display: "metamask-rewards.xyz/claim" }] });
  assert.deepEqual(scoreLinks(expanded).rules.filter((r) => r === "lookalike_domain"), ["lookalike_domain"]);
  assert.equal(verdict(expanded)?.domain, "metamask-rewards.xyz");
});

test("never a verdict for a draft, marked text, an article or any web page", () => {
  const text = CASES[0]![2].text;
  assert.equal(verdict(post(text))?.action, "block");
  for (const extra of [{ kind: "draft" }, { kind: "selection" }, { kind: "article", platform: "web" }, { platform: "web" }, { kind: "post", platform: "web" }] as Partial<FeedItem>[]) {
    assert.equal(verdict(post(text, extra)), undefined, JSON.stringify(extra));
    assert.equal(scoreLinks(post(text, extra)).verdict, undefined, JSON.stringify(extra));
    assert.equal(verdict(post(text, extra), [{ key: "possible_ai_slop", score: 0.95 }, { key: "engagement_bait", score: 0.9 }]), undefined);
  }
});

test("only the author's own words count: not the quoted post, not alt text; text read from a picture does", () => {
  const scam = CASES[0]![2].text;
  assert.equal(verdict(post("Look what is going around again.", { quotedText: scam })), undefined);
  assert.equal(verdict(post("Screenshot from my feed.", { media: [{ type: "image", url: "https://example.org/a.jpg", altText: scam }] })), undefined);
  const seenPicture = { ...post("👇👇👇"), imageText: scam } as FeedItem;
  assert.equal(verdict(seenPicture)?.action, "block");
});

test("a negated seed-phrase sentence is not an ask; the plain ask is", () => {
  assert.ok(!scoreLinks(post("Never share your seed phrase with anyone. Not with us either.")).rules.includes("seed_phrase"));
  assert.ok(!scoreLinks(post("Gib niemals deine Wiederherstellungsphrase weiter.")).rules.includes("seed_phrase"));
  assert.ok(scoreLinks(post("To fix it, enter your secret phrase on the page.")).rules.includes("seed_phrase"));
  assert.ok(scoreLinks(post("That was not us. Please send your private key to the agent.")).rules.includes("seed_phrase"));
});

test("'double your' is an ask only when money or coins follow", () => {
  assert.ok(!scoreLinks(post("Double your impact today: every donation is matched.")).rules.includes("send_to_receive"));
  assert.ok(scoreLinks(post("Double your BTC in one hour, guaranteed.")).rules.includes("send_to_receive"));
  assert.ok(scoreLinks(post("Verdopple dein Geld in nur zwei Tagen.")).rules.includes("send_to_receive"));
});

// ── AI-slop links ──────────────────────────────────────────────────────────────────────────────────────────────

const slop = (bait = 0.1): Signal[] => [
  { key: "possible_ai_slop", score: 0.9 },
  { key: "engagement_bait", score: bait },
];
const LISTICLE = "In today's fast-paced world, here are 7 habits that will unlock your potential.";

test("slop link: slop 0.9 + a real link + 'link in bio' → block, reason link_elsewhere", () => {
  const v = verdict(post(`${LISTICLE} Full guide: https://habits-daily.example.com/guide and link in bio`), slop())!;
  assert.deepEqual({ action: v.action, kind: v.kind, reasons: v.reasons, provider: v.provider }, { action: "block", kind: "slop", reasons: ["link_elsewhere"], provider: "rules" });
  assert.equal(v.domain, "example.com");
});

test("slop link: slop 0.9 + a real link + engagement bait 0.6 and no other pattern → block, reason bait_with_link", () => {
  const item = post(`${LISTICLE} Read it here: https://habits-daily.example.com/guide`);
  const v = verdict(item, slop(0.6))!;
  assert.deepEqual([v.action, v.kind, v.reasons], ["block", "slop", ["bait_with_link"]]);
  // bait_with_link is a reason, not a scored rule: it adds no points and is not in the rule list.
  assert.deepEqual(scoreLinks(item, slop(0.6)).points, scoreLinks(item).points);
  assert.ok(!scoreLinks(item, slop(0.6)).rules.includes("bait_with_link"));
  // A link the scraper reported counts as a real link too.
  assert.equal(verdict(post(LISTICLE, { links: [{ url: "https://t.co/xyz" }] }), slop(0.6))?.kind, "slop");
});

test("slop link: 'link in bio' is a pointer, not a link → none", () => {
  assert.equal(verdict(post(`${LISTICLE} Link in bio.`), slop(0.9)), undefined);
});

test("slop link: slop 0.9 without any link → none", () => {
  assert.equal(verdict(post(LISTICLE), slop(0.9)), undefined);
});

test("slop link: slop 0.9 with a link but no pattern → none; below 0.6 → none; from 0.6 → verdict; without signals → none", () => {
  const item = post(`${LISTICLE} https://habits-daily.example.com/guide`);
  assert.equal(verdict(item, slop(0.2)), undefined);
  const withPattern = post(`${LISTICLE} Comment GUIDE and I'll send you the link. https://habits-daily.example.com/guide`);
  assert.deepEqual(verdict(withPattern, slop())?.reasons, ["comment_to_get"]);
  // Contra round 2, changed on purpose (was "0.84 → none"): the line is 0.6 now, the score the slop rules give a LABELLED post.
  assert.equal(verdict(withPattern, [{ key: "possible_ai_slop", score: 0.59 }]), undefined);
  assert.deepEqual(verdict(withPattern, [{ key: "possible_ai_slop", score: 0.6 }])?.reasons, ["comment_to_get"]);
  assert.equal(verdict(withPattern), undefined);
  const affiliate = post(`${LISTICLE} The book: https://amzn.to/4abc and the link in my bio`);
  assert.deepEqual(verdict(affiliate, slop(0.7))?.reasons, ["affiliate_link", "link_elsewhere", "bait_with_link"]);
});

test("slop link: a scam verdict wins over slop", () => {
  const v = verdict(CASES[0]![2], slop(0.9))!;
  assert.equal(v.kind, "scam");
  assert.equal(v.action, "block");
  assert.ok(!v.reasons.includes("bait_with_link"));
  // A scam HINT wins as well: slop is only looked at when no scam verdict was reached.
  assert.equal(verdict(CASES[6]![2], slop(0.9))?.kind, "scam");
});

// ── the normaliser, one test per operation ────────────────────────────────────────────────────────────────────

test("normalise 1: NFKC folds full-width and mathematical letters", () => {
  assert.equal(normalizeText("ｆｒｅｅ 𝗳𝗿𝗲𝗲 ①").text, "free free 1");
});

test("normalise 2: invisible characters are counted between letters and removed", () => {
  const n1 = normalizeText("connect your w​al­let");
  assert.deepEqual([n1.text, n1.invisible, n1.obfuscated], ["connect your wallet", 2, ["wallet"]]);
  // An emoji's variation selector is not evasion.
  assert.equal(normalizeText("Careful ⚠️ here").invisible, 0);
  const n2 = normalizeText("gre​at news");
  assert.deepEqual([n2.text, n2.invisible, n2.obfuscated], ["great news", 1, []]);
});

test("normalise 3: broken addresses are re-joined and counted", () => {
  assert.deepEqual(normalizeText("go to hxxps://evil-site[.]xyz/claim now"), { text: "go to https://evil-site.xyz/claim now", defanged: 2, invisible: 0, obfuscated: [] });
  assert.equal(normalizeText("visit example dot com today").text, "visit example.com today");
  assert.equal(normalizeText("visit example . com today").text, "visit example.com today");
  assert.equal(normalizeText("visit example(dot)com").defanged, 1);
  const plain = normalizeText("The dot com bubble burst in 2000. See example.com for more.");
  assert.deepEqual([plain.text, plain.defanged], ["the dot com bubble burst in 2000. see example.com for more.", 0]);
});

test("normalise 4: spaced letters are joined only when they spell a watch word", () => {
  const a = normalizeText("C l a i m your a.i.r.d.r.o.p today");
  assert.deepEqual([a.text, a.obfuscated], ["claim your airdrop today", ["claim", "airdrop"]]);
  assert.equal(normalizeText("grades were A B C D and E").text, "grades were a b c d and e");
  assert.equal(normalizeText("in the U.S.A. this year").obfuscated.length, 0);
});

test("normalise 5: look-alike letters are folded in a mixed-script word; ordinary Russian text stays", () => {
  const a = normalizeText("#Сrypto #РUMP");
  assert.deepEqual([a.text, a.obfuscated], ["#crypto #pump", ["crypto", "pump"]]);
  const russian = "Сегодня в городском музее открылась новая выставка, все рады.";
  const r = normalizeText(russian);
  assert.deepEqual([r.text, r.obfuscated], [russian.toLowerCase(), []]);
  const greek = "Καλημέρα σε όλους, ο καιρός είναι ωραίος.";
  assert.equal(normalizeText(greek).text, greek.toLowerCase());
  // An address is left as written, so a look-alike domain is not turned into the brand's own.
  assert.match(normalizeText("https://mеtamask.io/claim").text, /mеtamask\.io/);
});

test("normalise 6: leetspeak is undone only when the word becomes a watch word; '24 hours' stays", () => {
  const a = normalizeText("cl4im your fr33 t0kens and c0nnect, only 24 hours left, 2 b4 midnight, gr8");
  assert.equal(a.text, "claim your free tokens and connect, only 24 hours left, 2 b4 midnight, gr8");
  assert.deepEqual(a.obfuscated, ["claim", "free", "tokens", "connect"]);
  const b = normalizeText("The $PEPE price hit $5 at 10am, free! @airdrop_news");
  assert.deepEqual([b.text, b.obfuscated], ["the $pepe price hit $5 at 10am, free! @airdrop_news", []]);
  assert.deepEqual(normalizeText("c1aim it").obfuscated, ["claim"]);
});

test("normalise 7: lower case and single spaces", () => {
  assert.equal(normalizeText("  Hello\n\n  WORLD \t again ").text, "hello world again");
});

test("'claim your', 'presale' and 'pump' count only next to coin talk", () => {
  const rules = (text: string) => scoreLinks(post(text)).rules;
  assert.ok(!rules("Claim your free ticket for the open day, only 3 days left: https://bit.ly/openday").includes("wallet_connect"));
  assert.equal(verdict(post("Claim your free ticket for the open day, only 3 days left: https://bit.ly/openday")), undefined);
  assert.ok(rules("Claim your free tokens before the snapshot: https://bit.ly/snap").includes("wallet_connect"));
  assert.ok(!rules("Presale tickets for the tour start Friday, last chance for fan club members: https://bit.ly/tour").includes("invest_pitch"));
  assert.equal(verdict(post("Presale tickets for the tour start Friday, last chance for fan club members: https://bit.ly/tour")), undefined);
  assert.ok(rules("The $MOON presale opens tonight, 100x gem").includes("invest_pitch"));
  assert.ok(!rules("Finally bought a proper bike pump, link below").includes("invest_pitch"));
});

test("ordinary posts with ordinary links score low and give no verdict", () => {
  for (const text of [
    "Great write-up on the new transit plan: https://www.theguardian.com/uk-news/2026/dec/08/transit",
    "My talk slides are up: https://speakerdeck.com/someone/talk and the repo is https://github.com/someone/talk",
    "Neuer Blogpost über Sauerteig: https://brot-und-butter.de/sauerteig",
    "Node.js 24 is out. See the notes, e.g. the new test runner.",
    "We only have 3 days left in Lisbon, any last food tips?",
  ]) {
    const s = scoreLinks(post(text));
    assert.ok(s.points <= 2, `${text} → ${s.points} (${s.rules.join(" ")})`);
    assert.equal(s.verdict, undefined, text);
  }
});

test("every verdict in this file names at least one reason", () => {
  assert.ok(seen.length >= 20, `only ${seen.length} verdicts seen`);
  for (const v of seen) assert.ok(v.reasons.length >= 1);
});

// ── review round ─────────────────────────────────────────────────────────────────────────────────────────────

const rulesOf = (item: FeedItem) => scoreLinks(item).rules;

test("review: a brand giveaway, a trade-in, a cashback offer and a raffle without a link are no scam pattern", () => {
  const offers = [
    post("🎉 GIVEAWAY! Win a weekend in Paris for two. Follow us, tag a friend and DM us your favourite city to enter: https://bit.ly/paris-2026 Only 3 days left!"),
    post("Trade-in week: send us your old phone and get up to £200 back on a new one. Start here: https://bit.ly/tradein Ends in 5 days."),
    post("Braun cashback: buy a Series 9 shaver, send the receipt and get €50 back. Last chance, ends today: https://braun-cashback.promo-service.de/"),
    post("Gewinnspiel! Wir verlosen 2 Tickets fürs Finale am Samstag. Nur noch heute mitmachen, Link in der Bio."),
    post("Schickt uns euren alten Akku und bekommt 20 % Rabatt zurück auf den neuen, nur noch heute: https://t1p.de/akku"),
  ];
  for (const item of offers) {
    assert.equal(verdict(item), undefined, item.text);
    assert.ok(!rulesOf(item).includes("reward") && !rulesOf(item).includes("send_to_receive"), `${item.text} → ${rulesOf(item)}`);
  }
  // The lure itself still fires: money or coins are what is sent, or what is given away.
  assert.ok(rulesOf(post("Send 0.1 BTC and get 0.2 BTC back https://bit.ly/x")).includes("send_to_receive"));
  assert.ok(rulesOf(post("Send $100 to the address below and receive $1,000 back within the hour.")).includes("send_to_receive"));
  assert.ok(rulesOf(post("Schick 100 € an die Adresse und erhalte 1.000 € zurück.")).includes("send_to_receive"));
  assert.ok(rulesOf(post("Giveaway: 500 USDT for the first 100 wallets, claim now https://bit.ly/x")).includes("reward"));
  assert.ok(rulesOf(post("Gewinnspiel: 500 € für die ersten 100 Teilnehmer, jetzt sichern.")).includes("reward"));
  assert.ok(rulesOf(post("The airdrop starts on Friday.")).includes("reward"));
});

test("review: a brand's own regional and short domains are not look-alikes; the name on another ending still is", () => {
  const own = [
    post("Sparkassen-Gewinnspiel: Wir verlosen 3 x 100 € fürs Sparschwein. Mitmachen bis Sonntag: https://www.sparkasse-koelnbonn.de/gewinnspiel"),
    post("Our dog needs surgery next week and every bit helps, thank you all: https://paypal.me/annahilft", { author: { handle: "anna_hilft2024" } }),
    post("Apple TV+ giveaway: watch the first episode free this weekend and win a year of TV+. Only 2 days left: https://apple.co/tvplus-win"),
    post("Last chance: bis Sonntag 5 € Guthaben für neue Kunden sichern https://www.paypal.de/aktion"),
    post("Last chance to book a Christmas delivery slot: https://www.dhl.co.uk/christmas"),
    post("Trading for US customers moved here: https://www.binance.us/trade"),
    post("Unsere Filiale am Markt hat neue Öffnungszeiten: https://www.kreissparkasse-koeln.de/filialen und https://www.berliner-sparkasse.de/"),
  ];
  for (const item of own) {
    assert.equal(verdict(item), undefined, item.text);
    assert.ok(!rulesOf(item).includes("lookalike_domain"), `${item.text} → ${rulesOf(item)}`);
  }
  for (const address of ["https://paypal-secure-login.xyz", "https://metamask.app/claim", "https://sparkasse-sicherheit.com", "https://paypal.xyz/login", "https://apple.id-check.top"]) {
    assert.ok(rulesOf(post(`Please confirm here: ${address}`)).includes("lookalike_domain"), address);
  }
});

test("review: German amounts, verb-last earnings and contact wordings are read", () => {
  const lures = [
    post("Ich habe letzte Woche 3.000 € in 5 Tagen verdient, ganz ohne Vorkenntnisse. Schreibt ihm auf Telegram: https://t.me/finanz_coach"),
    post("500€ am Tag von zu Hause verdienen? Link in der Bio 👇 oder schreib mir per WhatsApp."),
    post("Aus 200 € habe ich in zwei Wochen 5.000 € gemacht. Send a direct message to @trader_max for the method https://bit.ly/x"),
    post("Sorry to hear that. We can help you recover your wallet today, send a direct message to our team.", {
      author: { handle: "metamask_help8821", displayName: "MetaMask Support" },
    }),
  ];
  for (const item of lures) assert.ok(verdict(item), `${item.text} → ${rulesOf(item)}`);
  assert.ok(rulesOf(lures[0]!).includes("earnings_claim") && rulesOf(lures[0]!).includes("dm_ask"));
  assert.ok(rulesOf(lures[1]!).includes("earnings_claim"));
  assert.ok(rulesOf(lures[2]!).includes("earnings_claim") && rulesOf(lures[2]!).includes("dm_ask"));
  assert.ok(rulesOf(lures[3]!).includes("recovery_contact"));

  // The same words in everyday posts.
  const rent = post("Die Wohnung kostet 900 € pro Monat, Besichtigung am Samstag https://immo.example.de/1");
  assert.equal(verdict(rent), undefined);
  assert.ok(!rulesOf(rent).includes("earnings_claim"), String(rulesOf(rent)));
  assert.equal(verdict(post("Send me a DM if you want the slides")), undefined);
  assert.equal(verdict(post("Das Ticket kostet 49 € im Monat und gilt in ganz Deutschland.")), undefined);
});

test("review: a report or a guide that mentions a seed phrase, and a help page for account recovery, are no ask", () => {
  const reports = [
    post("Hackers drained $2m from wallets after victims entered their seed phrase on a fake Ledger site, The Block reports: https://www.theblock.co/post/1"),
    post("How to store your seed phrase safely: write it on paper, keep two copies and lock them away. Our guide: https://www.bitpanda.com/academy/en/lessons/seed-phrase"),
    post("Locked out of your Google Account? Here is how to recover your account step by step: https://support.google.com/accounts/answer/7682439"),
  ];
  for (const item of reports) assert.equal(verdict(item), undefined, `${item.text} → ${rulesOf(item)}`);
  assert.ok(!rulesOf(reports[0]!).includes("seed_phrase"));
  assert.ok(!rulesOf(reports[1]!).includes("seed_phrase"));
  assert.ok(!rulesOf(reports[2]!).includes("recovery_contact"));

  const ask = post("Enter your 12-word recovery phrase to verify your wallet: https://bit.ly/x");
  assert.ok(rulesOf(ask).includes("seed_phrase"));
  assert.ok(verdict(ask));
  assert.ok(rulesOf(post("Gib deine Wiederherstellungsphrase auf der Seite ein, um das Konto zu entsperren.")).includes("seed_phrase"));
  assert.ok(rulesOf(post("@cyber_recovery01 got my account back, DM him")).includes("recovery_contact"));
  // A recovery pitch with an address that avoids being recognised still counts the address as the contact.
  assert.ok(rulesOf(post("We recover stolen crypto in 24 hours, start here: https://bit.ly/recover-now")).includes("recovery_contact"));
});

test("review: a share parameter is no affiliate link (no slop cover for a playlist); an Amazon tag is one", () => {
  const labelled: Signal[] = [{ key: "possible_ai_slop", score: 0.9 }];
  const talks = post(`${LISTICLE} All talks: https://www.youtube.com/playlist?list=PL1&ref=share`);
  assert.ok(!rulesOf(talks).includes("affiliate_link"));
  assert.equal(verdict(talks, labelled), undefined);
  assert.ok(!rulesOf(post("My reading list: https://example.org/books?tag=history")).includes("affiliate_link"));
  const kettle = post(`${LISTICLE} The kettle: https://www.amazon.de/dp/X?tag=abc-21`);
  assert.ok(rulesOf(kettle).includes("affiliate_link"));
  assert.deepEqual(verdict(kettle, labelled)?.reasons, ["affiliate_link"]);
  assert.ok(rulesOf(post("The book: https://amzn.to/4abc")).includes("affiliate_link"));
});

test("review: speed guard, long runs of single characters stay fast", () => {
  const long = (unit: string) => unit.repeat(Math.ceil(20_000 / unit.length)).slice(0, 20_000);
  const inputs = [long("a b c d "), long("12 345 6789 "), long("a."), "whatsapp " + "1 ".repeat(10_000)];
  for (const text of inputs) {
    const t0 = performance.now();
    scoreLinks(post(text));
    const ms = performance.now() - t0;
    assert.ok(ms < 200, `${JSON.stringify(text.slice(0, 16))}… took ${Math.round(ms)} ms`);
  }
  assert.ok(rulesOf(post("Get the a i r d r o p today")).includes("obfuscated_words"));
  assert.deepEqual(normalizeText("a i r d r o p for all").obfuscated, ["airdrop"]);
  assert.ok(rulesOf(post("Reach her on whatsapp +49 151 2345 6789")).includes("off_platform_contact"));
});
