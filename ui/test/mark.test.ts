/**
 * Marks in the post (ui/mark.ts): the pure text matching, the page-level sheet, and the highlight registry with fakes.
 * The test DOM (linkedom) has no CSS Custom Highlight API: there `setMarks` must be a silent no-op.
 *   node --import tsx --test ui/test/mark.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { installDom } from "./dom-env";

const { document } = installDom();
const g = globalThis as Record<string, unknown>;
const { canMark, clearMarks, findSpans, indexText, pageCss, pageStyle, rangesFor, setActive, setMarks, squash } = await import("../mark");

function el(html: string) {
  const d = document.createElement("div");
  d.innerHTML = html;
  document.body.appendChild(d);
  return d as unknown as HTMLElement;
}
const cut = (flat: string, spans: [number, number][]) => spans.map(([s, e]) => flat.slice(s, e));

test("squash: lower case, no whitespace, no emoji, plain quotes", () => {
  assert.equal(squash("  They ARE\n\tdestroying our country "), "theyaredestroyingourcountry");
  assert.equal(squash("Fire 🔥 sale 👍🏽 now ❤️ 🇩🇪"), "firesalenow");
  assert.equal(squash("‘it’s’ “quoted” „so“"), `'it's'"quoted""so"`);
  assert.equal(squash("#WakeUp 100%"), "#wakeup100%");
  assert.equal(squash(""), "");
});

test("findSpans: a quote split over several nodes and links is found; the way back points at the right text nodes", () => {
  const root = el(`<p>They are <a href="#">destroying</a> our <b>coun</b>try, wake up.</p>`);
  const ix = indexText(root);
  assert.equal(ix.flat, "theyaredestroyingourcountry,wakeup.");
  const spans = findSpans(ix.flat, "Destroying  our country");
  assert.deepEqual(cut(ix.flat, spans), ["destroyingourcountry"]);
  const [s, e] = spans[0]!;
  assert.equal(ix.at[s]!.node.data, "destroying");
  assert.deepEqual([ix.at[s]!.start, ix.at[s]!.end], [0, 1]);
  assert.equal(ix.at[e - 1]!.node.data, "try, wake up.");
  assert.deepEqual([ix.at[e - 1]!.start, ix.at[e - 1]!.end], [2, 3], "the last marked character is the y of country");
});

test("findSpans: “…” parts each on their own, hashtags one by one, emoji ignored on both sides", () => {
  const flat = squash("WAKE up people, this is SHOCKING and it will get WORSE #MAGA #WakeUp #a fire 🔥 sale today");
  assert.deepEqual(cut(flat, findSpans(flat, "WAKE … SHOCKING … WORSE")), ["wake", "shocking", "worse"]);
  assert.deepEqual(cut(flat, findSpans(flat, "this is shocking and it…")), ["thisisshockingandit"], "a cut snippet");
  assert.deepEqual(cut(flat, findSpans(flat, "#maga #wakeup #a #notthere …")), ["#maga", "#wakeup"], "lower-cased tags; #a is too short, #notthere is not in the text");
  assert.deepEqual(cut(flat, findSpans(flat, "fire sale 🔥🔥 today")), ["firesaletoday"]);
  assert.deepEqual(cut(squash("fire sale"), findSpans(squash("fire sale"), "fire 🔥 sale")), ["firesale"], "emoji in the quote, a picture in the post");
});

test("findSpans: a part shorter than 3 characters is ignored; not found → [] (spoken, in a picture, cut text)", () => {
  const flat = squash("it is up to us to stop them");
  assert.deepEqual(cut(flat, findSpans(flat, "up … stop them")), ["stopthem"]);
  assert.deepEqual(findSpans(flat, "is"), []);
  assert.deepEqual(findSpans(flat, "said only in the video"), []);
  assert.deepEqual(findSpans(flat, ""), []);
  assert.deepEqual(findSpans("", "anything at all"), []);
  assert.deepEqual(cut(flat, findSpans(flat, "stop them … stop them")), ["stopthem"], "the same place is not returned twice");
});

test("indexText: skips script, style, textarea and our own hosts; reads several roots once; stops at the limit", () => {
  const root = el(`<p>visible</p><script>var hidden = 1;</script><style>.x{}</style><textarea>typed</textarea><fedo-overlay>ours</fedo-overlay><span>text</span>`);
  assert.equal(indexText(root).flat, "visibletext");
  const outer = el(`<h1>Head</h1><div class="inner"><p>Body</p></div>`);
  const inner = outer.querySelector(".inner") as unknown as HTMLElement;
  assert.equal(indexText([outer, inner]).flat, "headbody", "a root inside another root is read once");
  assert.equal(indexText([outer.querySelector("h1") as unknown as HTMLElement, inner]).flat, "headbody");
  const many = el(`<i>one</i><i>two</i><i>three</i>`);
  assert.equal(indexText(many, 2).flat, "onetwo");
});

test("no Highlight API in this environment: canMark() is false, setMarks / setActive / clearMarks do nothing and do not throw", () => {
  assert.equal(canMark(), false);
  const root = el(`<p>some text here</p>`);
  const ix = indexText(root);
  assert.doesNotThrow(() => {
    const ranges = rangesFor(ix, findSpans(ix.flat, "text here")); // linkedom has no usable Range: [] and no error
    setMarks("x:1", [{ group: "rhetoric", ranges }], "dark");
    setActive(ranges);
    clearMarks("x:1");
  });
  assert.equal(root.innerHTML, "<p>some text here</p>", "the page's text is never touched");
});

test("pageStyle: one style element per name on <html>, its text is replaced when called again", () => {
  pageStyle("t1", "a { color: red; }");
  pageStyle("t2", "b { color: blue; }");
  pageStyle("t1", "a { color: green; }");
  const styles = [...document.documentElement.querySelectorAll("style[data-fedo-style]")];
  assert.deepEqual(styles.map((s) => [s.getAttribute("data-fedo-style"), s.textContent]), [["t1", "a { color: green; }"], ["t2", "b { color: blue; }"]]);
  assert.equal(styles[0]!.parentNode, document.documentElement);
});

test("pageCss: one ::highlight rule per group with the fedo- prefix; colour-blind themes give every group its own underline style", () => {
  const css = pageCss("dark");
  for (const grp of ["political", "rhetoric", "credibility", "synthetic", "other"]) assert.ok(css.includes(`::highlight(fedo-${grp})`), grp);
  assert.ok(css.includes("::highlight(fedo-active)"));
  assert.ok(!/outline|border|box-shadow/.test(css), "::highlight() allows none of these");
  const styleOf = (sheet: string) => [...sheet.matchAll(/::highlight\(fedo-(political|rhetoric|credibility|synthetic|other)\)\{[^}]*text-decoration-style:(\w+)/g)].map((m) => m[2]);
  assert.deepEqual(new Set(styleOf(css)), new Set(["solid"]));
  assert.equal(new Set(styleOf(pageCss("light-cb"))).size, 5);
});

test("with a (fake) Highlight API: ranges go into the group's shared highlight, are removed per owner, and clear() is never called", () => {
  const registry = new Map<string, Set<unknown> & { priority?: number }>();
  let cleared = 0;
  const realClear = registry.clear.bind(registry);
  registry.clear = () => { cleared++; realClear(); };
  g.CSS = { highlights: registry };
  g.Highlight = class extends Set<unknown> { priority = 0; constructor(...ranges: unknown[]) { super(ranges); } };
  try {
    assert.equal(canMark(), true);
    const r1 = { id: 1 } as unknown as Range, r2 = { id: 2 } as unknown as Range, r3 = { id: 3 } as unknown as Range;
    registry.set("page-own", new Set([{}])); // a highlight of the page itself must survive
    setMarks("x:1", [{ group: "rhetoric", ranges: [r1] }, { group: "credibility", ranges: [r2] }, { group: "synthetic", ranges: [] }], "dark");
    setMarks("x:2", [{ group: "rhetoric", ranges: [r3] }], "dark");
    assert.deepEqual([...registry.get("fedo-rhetoric")!], [r1, r3]);
    assert.deepEqual([...registry.get("fedo-credibility")!], [r2]);
    assert.equal(registry.has("fedo-synthetic"), false, "no empty highlight is registered");
    assert.ok(document.documentElement.querySelector('style[data-fedo-style="marks"]')!.textContent!.includes("::highlight(fedo-rhetoric)"), "the page-level rules are installed");
    setActive([r1]);
    assert.equal(registry.get("fedo-active")!.priority, 1);
    assert.deepEqual([...registry.get("fedo-active")!], [r1]);
    setActive([]);
    assert.equal(registry.has("fedo-active"), false);
    // replacing the marks of one owner leaves the other owner's alone
    setMarks("x:1", [{ group: "rhetoric", ranges: [r2] }], "dark");
    assert.deepEqual([...registry.get("fedo-rhetoric")!], [r3, r2]);
    assert.equal(registry.has("fedo-credibility"), false);
    clearMarks("x:1");
    assert.deepEqual([...registry.get("fedo-rhetoric")!], [r3]);
    clearMarks("x:2");
    assert.equal(registry.has("fedo-rhetoric"), false);
    clearMarks("x:never");
    assert.equal(registry.has("page-own"), true);
    assert.equal(cleared, 0);
  } finally {
    delete g.CSS;
    delete g.Highlight;
  }
});

// ══ Contra round 2: exact words or nothing ════════════════════════════════════════════════════════════
const {
  MARK_CSS, addMark, fold, forgetMarkStyle, hitTest, indexRoots, legendHtml, locate, markKindOf, markName, markStyle, markTheme, rangeOf, rectAt, removeMark, verify,
} = await import("../mark");
type Needle2 = Parameters<typeof locate>[1];
type Placed2 = Parameters<typeof hitTest>[3][number];

/** linkedom's Range cannot be positioned: a small one that knows its text (all text nodes of the body, in document order). */
function fakeRanges(): () => void {
  const doc = document as unknown as { createRange: unknown };
  const real = doc.createRange;
  const texts = (n: Node, out: Text[] = []): Text[] => { for (let c = n.firstChild; c; c = c.nextSibling) { if (c.nodeType === 3) out.push(c as Text); else texts(c, out); } return out; };
  doc.createRange = () => {
    const r = {
      startContainer: null as Text | null, startOffset: 0, endContainer: null as Text | null, endOffset: 0,
      setStart(n: Text, o: number) { r.startContainer = n; r.startOffset = o; },
      setEnd(n: Text, o: number) { r.endContainer = n; r.endOffset = o; },
      toString() {
        const all = texts(document.body as unknown as Node);
        const a = all.indexOf(r.startContainer!), b = all.indexOf(r.endContainer!);
        if (a < 0 || b < 0) return "";
        if (a === b) return all[a]!.data.slice(r.startOffset, r.endOffset);
        return all[a]!.data.slice(r.startOffset) + all.slice(a + 1, b).map((n) => n.data).join("") + all[b]!.data.slice(0, r.endOffset);
      },
    };
    return r;
  };
  return () => { doc.createRange = real; };
}
const phrase = (quote: string, more: Partial<Needle2> = {}): Needle2 => ({ quote, precision: "phrase", ...more });
const sentence = (quote: string, more: Partial<Needle2> = {}): Needle2 => ({ quote, precision: "sentence", ...more });
/** the matched words, as the page has them (folded) */
const got = (html: string, needle: Needle2) => { const ix = indexRoots([el(html)]); return locate(ix, needle).map((f) => ix.flat.slice(f.start, f.end)); };

test("fold: one form for both sides (case, whitespace, emoji, quotes, dashes, the ellipsis, composed letters, wide and bold letters)", () => {
  assert.equal(fold("  They ARE\n\tdestroying our country "), "theyaredestroyingourcountry");
  assert.equal(fold("Fire 🔥 sale 👍🏽 now ❤️ 🇩🇪 1️⃣"), "firesalenow1");
  assert.equal(fold("‘it’s’ ‚so′ “quoted” „so“ «so» 5″"), `'it's''so'"quoted""so""so"5"`);
  assert.equal(fold("a‐b‑c‒d–e—f−g"), "a-b-c-d-e-f-g");
  assert.equal(fold("wait… what"), "wait...what");
  assert.equal(fold("café"), fold("café"));
  assert.equal(fold("ＢＲＥＡＫＩＮＧ 𝐍𝐄𝐖𝐒"), "breakingnews");
  assert.equal(fold("Wut­bürger zero​width"), "wutbürgerzerowidth");
  assert.equal(fold(fold("Ünïcode ‘TEXT’ … – ｗｉｄｅ")), fold("Ünïcode ‘TEXT’ … – ｗｉｄｅ"), "folding twice changes nothing");
  assert.equal(fold(""), "");
});

test("locate 1: no match inside a word: “act now” is not in “fact nowadays”, also not when an inline element splits the word", () => {
  assert.deepEqual(got(`<p>In fact nowadays we wait</p>`, phrase("act now")), []);
  assert.deepEqual(got(`<p>Act now!</p>`, phrase("act now")), ["actnow"]);
  assert.deepEqual(got(`<p>In f<b>act now</b>adays we wait</p>`, phrase("act now")), [], "<b> is no word boundary");
  assert.deepEqual(got(`<p>Fact:</p><p>act now</p><p>adays</p>`, phrase("act now")), ["actnow"], "a paragraph is one");
  assert.deepEqual(got(`<p>do it<br>act now<br>adays</p>`, phrase("act now")), ["actnow"], "a line break is one");
});

test("locate 2: German compounds: “Wut” is not in “Wutbürger” (also not with a soft hyphen), “irre” not in “irreführend”", () => {
  assert.deepEqual(got(`<p>Der Wutbürger schreibt</p>`, phrase("Wut")), []);
  assert.deepEqual(got(`<p>Der Wut­bürger schreibt</p>`, phrase("Wut")), [], "a soft hyphen sits inside a word");
  assert.deepEqual(got(`<p>WUT! Jetzt.</p>`, phrase("Wut")), ["wut"]);
  assert.deepEqual(got(`<p>Das ist irreführend</p>`, phrase("irre")), []);
  assert.deepEqual(got(`<p>Das ist irre 😱</p>`, phrase("irre")), ["irre"]);
});

test("locate 3: a quote split over three nodes (text, link, text) is ONE range from the first node to the third", () => {
  const restore = fakeRanges();
  try {
    const root = el(`<p>Stop the <a href="#">#steal</a> right now</p>`);
    const ix = indexRoots([root]);
    const found = locate(ix, phrase("the #steal right"));
    assert.equal(found.length, 1);
    assert.equal(found[0]!.how, "exact");
    const r = rangeOf(ix, found[0]!) as unknown as { startContainer: Text; startOffset: number; endContainer: Text; endOffset: number };
    assert.equal(r.startContainer.data, "Stop the ");
    assert.equal(r.startOffset, 5);
    assert.equal(r.endContainer.data, " right now");
    assert.equal(r.endOffset, 6);
    assert.equal(String(r), "the #steal right");
    assert.equal(verify(r as unknown as Range, "the #steal right", root), true);
  } finally { restore(); }
});

test("locate 4: typographic and plain quotes, apostrophes, dashes, the ellipsis, NBSP and composed letters match either way", () => {
  assert.deepEqual(got(`<p>It’s “rigged” – they said… really</p>`, phrase(`It's "rigged" - they said... really`)).length, 1);
  assert.deepEqual(got(`<p>It's "rigged" - they said... really</p>`, phrase(`It’s “rigged” – they said… really`)).length, 1);
  assert.deepEqual(got(`<p>You must act&nbsp;now</p>`, phrase("act now")), ["actnow"]);
  assert.deepEqual(got(`<p>the café culture</p>`, phrase("café culture")).length, 1);
  assert.deepEqual(got(`<p>the café culture</p>`, phrase("café culture")).length, 1);
});

test("locate 5: emoji drawn as pictures in the page and written as characters in the quote; an emoji-only quote is nothing", () => {
  assert.deepEqual(got(`<p>Fire <img alt="🔥" src="x.svg"> sale today</p>`, phrase("Fire 🔥 sale")), ["firesale"]);
  assert.deepEqual(got(`<p>Fire 🔥 sale today</p>`, phrase("Fire sale")), ["firesale"]);
  assert.deepEqual(got(`<p>Fire 🔥🔥 sale today</p>`, phrase("🔥🔥")), []);
  assert.deepEqual(got(`<p>Fire sale today</p>`, phrase("")), []);
});

test("locate 6: fullwidth and mathematical bold letters in the page, plain letters in the quote", () => {
  assert.deepEqual(got(`<p>ＢＲＥＡＫＩＮＧ news tonight</p>`, phrase("BREAKING news")), ["breakingnews"]);
  assert.deepEqual(got(`<p>this is 𝐒𝐇𝐎𝐂𝐊𝐈𝐍𝐆 stuff</p>`, phrase("SHOCKING")), ["shocking"]);
});

test("locate 7: the same words twice: the context picks the place, without context the first, and the same letter case wins", () => {
  const html = `<p>We must act now. Later we must act now again.</p>`;
  const ix = indexRoots([el(html)]);
  const first = locate(ix, phrase("act now"));
  assert.equal(first.length, 1);
  assert.equal(first[0]!.start, ix.flat.indexOf("actnow"));
  assert.equal(first[0]!.how, "exact");
  const second = locate(ix, phrase("act now", { before: "Later we must ", after: " again." }));
  assert.equal(second[0]!.start, ix.flat.lastIndexOf("actnow"));
  assert.equal(second[0]!.how, "context");
  const ix2 = indexRoots([el(`<p>they said so, but THEY knew</p>`)]);
  assert.equal(locate(ix2, phrase("THEY"))[0]!.start, ix2.flat.lastIndexOf("they"));
  assert.equal(locate(ix2, phrase("they"))[0]!.start, ix2.flat.indexOf("they"));
});

test("locate 7b (K2): words written in capitals are only found where the PAGE shows capitals; a filter keeps a needle to the roots it may be in", () => {
  // seen on a real news page: "ROMAN" (an all-caps kicker that is no text root) was marked on "Roman" in the headline
  assert.deepEqual(got(`<h3>Roman and wife spotted at the airport</h3>`, phrase("ROMAN")), [], "capitals in the evidence, none in the page: no mark");
  assert.deepEqual(got(`<h3>Roman and wife spotted at the airport</h3>`, phrase("ROMAN AND WIFE")), []);
  assert.deepEqual(got(`<h3>Roman and wife spotted at the airport</h3>`, { quote: "ROMAN AND WIFE …", precision: "sentence", legacy: true }), [], "an old-style quote too");
  const box = el(`<h3>Roman spotted with wife</h3><p>ROMAN AND WIFE in the terminal</p>`);
  const h3 = box.querySelector("h3") as unknown as HTMLElement, p = box.querySelector("p") as unknown as HTMLElement;
  const ix = indexRoots([h3, p]);
  const caps = locate(ix, phrase("ROMAN"));
  assert.equal(caps.length, 1);
  assert.equal(ix.at[caps[0]!.start]!.root, 1, "the place written in capitals, not the first place");
  // the other way round stays as it was: ordinary words match whatever the page's letter case is
  assert.deepEqual(got(`<p>ROMAN AND WIFE in the terminal</p>`, phrase("Roman and wife")), ["romanandwife"]);
  assert.deepEqual(got(`<p>The Shocking Truth</p>`, phrase("shocking truth")), ["shockingtruth"]);
  // one capital letter or an initial is no shouting
  assert.deepEqual(got(`<p>i think so, and a plan exists</p>`, phrase("I think")), ["ithink"]);
  assert.deepEqual(got(`<p>we rose by 40 % here</p>`, phrase("40 %")), ["40%"]);
  // a whole sentence in capitals that the page cut: its visible start must be capitals too
  const shout = "THEY ARE DESTROYING EVERYTHING WE HAVE BUILT OVER MANY LONG YEARS TOGETHER";
  assert.deepEqual(got(`<p>Intro. They are destroying everything we have built over many long</p>`, sentence(shout)), []);
  assert.equal(got(`<p>Intro. THEY ARE DESTROYING EVERYTHING WE HAVE BUILT OVER MANY LONG</p>`, sentence(shout)).length, 1);
  // the root filter: a needle is only looked for in the roots it may be in
  const ix2 = indexRoots([h3, p]);
  assert.equal(ix2.at[locate(ix2, phrase("wife"))[0]!.start]!.root, 0, "without a filter: the first place");
  assert.equal(ix2.at[locate(ix2, phrase("wife"), (root) => root === 1)[0]!.start]!.root, 1);
  assert.deepEqual(locate(ix2, phrase("terminal"), (root) => root === 0), [], "only in a root that is not allowed: not found");
});

test("locate 8: a span never crosses two text roots; a root inside another root is read once", () => {
  const box = el(`<h1>Shock at the border</h1><p>Crisis deepens overnight</p>`);
  const h1 = box.querySelector("h1") as unknown as HTMLElement, p = box.querySelector("p") as unknown as HTMLElement;
  const ix = indexRoots([p, h1]);
  assert.deepEqual(ix.roots, [h1, p], "document order");
  assert.deepEqual(locate(ix, phrase("border Crisis")), []);
  assert.equal(locate(ix, phrase("Crisis deepens")).length, 1);
  assert.equal(ix.at[locate(ix, phrase("Crisis deepens"))[0]!.start]!.root, 1);
  assert.equal(indexRoots([box, h1, p]).flat, "shockattheborder" + "crisisdeepensovernight");
  assert.equal(indexRoots([el(`<p>seen</p><script>var x;</script><fedo-overlay>ours</fedo-overlay><span>too</span>`)]).flat, "seentoo");
});

test("locate 9: old evidence strings: joined parts each on their own, tags one by one, a cut quote runs to the end of its word", () => {
  const html = `<p>WAKE up people, this is SHOCKING and it will get WORSE. They know the price of everything today #maga #wakeup #now #vote #x</p>`;
  const legacy = (quote: string): Needle2 => ({ quote, precision: "sentence", legacy: true });
  assert.deepEqual(got(html, legacy("WAKE … SHOCKING … WORSE")), ["wake", "shocking", "worse"]);
  assert.deepEqual(got(html, legacy("#maga #wakeup #now #vote …")), ["#maga", "#wakeup", "#now", "#vote"]);
  assert.deepEqual(got(html, legacy("the price of everyth…")), ["thepriceofeverything"]);
  const ix = indexRoots([el(html)]);
  assert.equal(locate(ix, legacy("the price of everyth…"))[0]!.how, "extended");
  assert.deepEqual(got(html, legacy("the price of everyth")), [], "not cut by us: the end is tested like any word end");
  assert.deepEqual(got(html, legacy("up … is")), [], "parts under 3 characters are ignored");
  assert.deepEqual(got(html, phrase("the price of everyth…")), [], "a span is never extended");
});

test("locate 10: a sentence the page cut: its visible start counts only at the very end of the text block, and only from 60 %", () => {
  const words = "They are destroying everything we have built over many long years together".split(" ");
  const full = words.join(" ");
  const start = (n: number) => words.slice(0, n).join(" ");
  assert.ok(fold(start(9)).length / fold(full).length >= 0.6 && fold(start(6)).length / fold(full).length < 0.6);
  const ix = indexRoots([el(`<p>Intro here. ${start(9)}</p>`)]);
  const f = locate(ix, sentence(full));
  assert.equal(f.length, 1);
  assert.equal(f[0]!.how, "prefix");
  assert.equal(ix.flat.slice(f[0]!.start, f[0]!.end), fold(start(9)));
  assert.equal(got(`<p>${start(9)}…</p>`, sentence(full)).length, 1, "the page's own “…” after the cut");
  assert.deepEqual(got(`<p>${start(9)} and then other things follow</p>`, sentence(full)), [], "the same start in the middle");
  assert.deepEqual(got(`<p>Intro here. ${start(6)}</p>`, sentence(full)), [], "half a sentence is not enough");
  assert.deepEqual(got(`<p>Intro here. ${start(9)}</p>`, phrase(full)), [], "never for a phrase");
  assert.equal(locate(indexRoots([el(`<p>Intro here. ${full}</p>`)]), sentence(full))[0]!.how, "exact");
});

test("verify 11: the words changed after matching → false; clipped or hidden text → false", () => {
  const restore = fakeRanges();
  try {
    const root = el(`<p>They are destroying our country</p>`);
    const ix = indexRoots([root]);
    const f = locate(ix, phrase("destroying our country"))[0]!;
    const range = rangeOf(ix, f)!;
    assert.equal(verify(range, "destroying our country", root), true);
    assert.equal(verify(range, ix.flat.slice(f.start, f.end), root), true, "the folded part works as well");
    // with layout: at least one line rectangle must lie inside the root's box
    const rr = range as unknown as { getClientRects?: () => unknown[] };
    const box = { left: 0, right: 300, top: 100, bottom: 160, width: 300, height: 60 };
    (root as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => box;
    rr.getClientRects = () => [{ left: 10, right: 200, top: 120, bottom: 140 }];
    assert.equal(verify(range, "destroying our country", root), true);
    rr.getClientRects = () => [{ left: 10, right: 200, top: 160, bottom: 180 }];
    assert.equal(verify(range, "destroying our country", root), false, "below a line clamp");
    rr.getClientRects = () => [];
    assert.equal(verify(range, "destroying our country", root), false, "hidden text has no rectangle");
    delete rr.getClientRects;
    (root.querySelector("p")!.firstChild as unknown as Text).data = "They are improving our country";
    assert.equal(verify(range, "destroying our country", root), false);
  } finally { restore(); }
});

test("MARK_CSS 12: one rule per look and theme (20), each with a background-color, nothing that could move or recolour the page's text", () => {
  assert.match(MARK_CSS, /^(::highlight\(fedo-[a-z-]+\)\{[^}]*\})+$/);
  const rules = [...MARK_CSS.matchAll(/::highlight\((fedo-[a-z-]+)\)\{([^}]*)\}/g)].map((m) => ({ name: m[1]!, body: m[2]! }));
  assert.equal(rules.length, 20);
  const names = new Set(rules.map((r) => r.name));
  for (const what of ["w", "w-thin", "claim", "advert", "active"]) for (const th of ["l", "d", "lc", "dc"]) assert.ok(names.has(`fedo-${what}-${th}`), `${what}-${th}`);
  for (const r of rules) {
    assert.ok(r.body.includes("background-color:"), r.name);
    for (const decl of r.body.split(";").filter(Boolean)) {
      assert.ok(!/^color:/.test(decl), `${r.name}: ${decl}`);
      assert.match(decl, /^(background-color|text-decoration-(line|style|color|thickness|skip-ink)):/, `${r.name}: ${decl}`);
    }
    assert.ok(!/outline|border|box-shadow|font/.test(r.body), r.name);
  }
  const body = (n: string) => rules.find((r) => r.name === n)!.body;
  assert.equal(body("fedo-w-l"), "background-color:#ea5f2233;");
  assert.equal(body("fedo-w-d"), "background-color:#ff8a4c5c;");
  assert.ok(body("fedo-claim-l").includes("text-decoration-style:wavy") && body("fedo-claim-l").includes("text-decoration-skip-ink:none"));
  assert.ok(body("fedo-advert-dc").includes("text-decoration-style:dotted") && body("fedo-advert-dc").includes("#ffd76a"));
  assert.ok(body("fedo-w-thin-lc").includes("text-decoration-style:solid") && body("fedo-w-thin-lc").includes("#d55e00"));
  assert.equal(markName("w-thin", markTheme(true, true)), "fedo-w-thin-dc");
  assert.equal(markName("claim", markTheme(false, false)), "fedo-claim-l");
});

test("markKindOf: three looks; slop phrases, the picture estimate and topics are never marked", () => {
  assert.equal(markKindOf("fear_framing"), "wording");
  assert.equal(markKindOf("conspiracy_framing"), "wording");
  assert.equal(markKindOf("factual_claim"), "claim");
  assert.equal(markKindOf("commercial_persuasion"), "advert");
  assert.equal(markKindOf("engagement_bait"), "advert");
  for (const k of ["possible_ai_slop", "synthetic_media", "political_content"] as const) assert.equal(markKindOf(k), undefined, k);
});

test("hitTest 13: the mark under the pointer, by line rectangle; wording before claim; never through a picture or outside the text block", () => {
  const post = el(`<div data-fedo-part="x:13" class="text"><span class="t">some marked text</span></div><div class="pic">picture</div>`);
  post.setAttribute("data-fedo-id", "x:13");
  const root = post.querySelector(".text") as unknown as HTMLElement;
  const inText = post.querySelector(".t") as unknown as HTMLElement;
  const pic = post.querySelector(".pic") as unknown as HTMLElement;
  (root as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => ({ left: 0, right: 300, top: 100, bottom: 140, width: 300, height: 40 });
  const rects = (...list: [number, number, number, number][]) => ({ getClientRects: () => list.map(([left, top, right, bottom]) => ({ left, top, right, bottom })) }) as unknown as Range;
  const mark = (kind: Placed2["kind"], range: Range, owner = "x:13"): Placed2 => ({ owner, kind, thin: false, quote: "q", provider: "rules", root, ranges: [range] });
  const twoLines = mark("wording", rects([200, 100, 300, 120], [0, 120, 80, 140]));
  const claim = mark("claim", rects([0, 100, 300, 120], [0, 120, 300, 140]));
  const clipped = mark("advert", rects([0, 150, 300, 170]));
  const other = mark("wording", rects([0, 100, 300, 140]), "x:other");
  const placed = [claim, clipped, twoLines, other];
  assert.equal(hitTest(40, 130, inText, placed), twoLines, "inside the second line rectangle; wording wins over the claim under it");
  assert.equal(hitTest(150, 130, inText, placed), claim, "beside the wording mark: only the claim");
  assert.equal(hitTest(150, 160, inText, placed), undefined, "inside a rectangle of clipped text, but outside the text block's box");
  assert.equal(hitTest(40, 130, pic, placed), undefined, "the pointer is on the picture, not on the text block");
  assert.equal(hitTest(40, 130, document.body, placed), undefined, "not on a post");
  assert.equal(hitTest(40, 130, inText, [other]), undefined, "marks of another post");
  assert.equal(hitTest(40, 130, inText, []), undefined);
  assert.deepEqual(rectAt(twoLines, 40, 130), { left: 0, top: 120, right: 80, bottom: 140 });
  assert.equal(rectAt(twoLines, 150, 130), undefined);
  // an article's paragraph outside the anchor: found through its part attribute
  const para = el(`<span class="t">paragraph</span>`);
  para.setAttribute("data-fedo-part", "web:a1");
  (para as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => ({ left: 0, right: 300, top: 0, bottom: 40, width: 300, height: 40 });
  const inPara: Placed2 = { owner: "web:a1", kind: "advert", thin: false, quote: "q", provider: "rules", root: para, ranges: [rects([0, 0, 100, 20])] };
  assert.equal(hitTest(10, 10, para.querySelector(".t"), [inPara]), inPara);
});

test("install 14: the <style> carries its text BEFORE it goes into the page; a sheet without rules → “off”, and no range is registered", () => {
  const html = document.documentElement as unknown as { appendChild: (n: Node) => Node };
  const realAppend = html.appendChild;
  const seen: (string | null)[] = [];
  html.appendChild = function (this: unknown, n: Node) { seen.push((n as Element).textContent); return realAppend.call(this, n); };
  try {
    assert.equal(pageStyle("t14", "::highlight(fedo-x){background-color:#000;}"), "style");
    assert.deepEqual(seen, ["::highlight(fedo-x){background-color:#000;}"]);
  } finally { html.appendChild = realAppend; }
  assert.equal(pageStyle("t14-empty", ""), "off", "no rule made it into the page");

  // a page whose CSP refuses the inline style: the element is there, its sheet is not
  const registry = new Map<string, Set<unknown> & { priority?: number }>();
  g.CSS = { highlights: registry };
  g.Highlight = class extends Set<unknown> { priority = 0; };
  const doc = document as unknown as { createElement: (tag: string) => Element };
  const realCreate = doc.createElement;
  doc.createElement = function (this: unknown, tag: string) {
    const made = realCreate.call(this, tag);
    if (tag === "style") Object.defineProperty(made, "sheet", { get: () => null });
    return made;
  };
  try {
    forgetMarkStyle();
    assert.equal(markStyle(), "off");
    assert.equal(addMark("w", "d", { id: 1 } as unknown as Range), undefined);
    assert.equal(registry.size, 0, "nothing invisible and hit-testable is left behind");
  } finally {
    doc.createElement = realCreate;
    document.documentElement.querySelector('style[data-fedo-style="marks2"]')?.remove();
    forgetMarkStyle();
  }
  // the same page without that CSP: rules in, ranges in, each look with its own priority
  try {
    assert.equal(markStyle(), "style");
    assert.equal(document.documentElement.querySelector('style[data-fedo-style="marks2"]')!.textContent, MARK_CSS);
    const r1 = { id: 1 } as unknown as Range, r2 = { id: 2 } as unknown as Range;
    registry.set("page-own", new Set([{}]));
    assert.equal(addMark("claim", "l", r1), "fedo-claim-l");
    assert.equal(addMark("advert", "l", r1), "fedo-advert-l");
    assert.equal(addMark("w", "l", r2), "fedo-w-l");
    assert.equal(addMark("w-thin", "l", r2), "fedo-w-thin-l");
    assert.equal(addMark("active", "l", r2), "fedo-active-l");
    assert.deepEqual(["claim", "advert", "w", "w-thin", "active"].map((w) => registry.get(`fedo-${w}-l`)!.priority), [0, 1, 2, 2, 3]);
    for (const w of ["claim", "advert"]) removeMark(`fedo-${w}-l`, r1);
    for (const w of ["w", "w-thin", "active"]) removeMark(`fedo-${w}-l`, r2);
    removeMark("page-own", r1);
    assert.deepEqual([...registry.keys()], ["page-own"], "an empty highlight of ours is unregistered; the page's own is never touched");
    assert.equal(registry.get("page-own")!.size, 1);
  } finally {
    delete g.CSS;
    delete g.Highlight;
    forgetMarkStyle();
  }
});

test("15: no Highlight API (this test DOM): every call of the new registry is a no-op", () => {
  assert.equal(canMark(), false);
  assert.equal(markStyle(), "off");
  assert.equal(addMark("w", "l", {} as Range), undefined);
  assert.doesNotThrow(() => removeMark("fedo-w-l", {} as Range));
  assert.equal(hitTest(1, 1, null, []), undefined);
});

test("legendHtml: three samples with inline styles only, the three names and the sentence, in both languages", () => {
  const de = legendHtml("de", false, false);
  assert.equal(de.split('</span> <span style="white-space:nowrap').length - 1, 2, "a line can break between the samples");
  for (const s of ["Aufgeladene Wortwahl", "Behauptung zum Prüfen", "Werbung oder Köder", "Markierungen zeigen Formulierungen, nicht ob etwas stimmt."]) assert.ok(de.includes(s), s);
  assert.ok(!/<script|class=|<style|<link/i.test(de), "self-contained: no script, no class that needs outside CSS");
  assert.ok(de.includes("background-color:#ea5f2233") && de.includes("text-decoration-style:wavy") && de.includes("text-decoration-style:dotted"), "the samples copy the marks");
  const en = legendHtml("en", true, true);
  for (const s of ["Loaded wording", "Claim to check", "Advertising or bait", "Marks show wording, not whether something is true."]) assert.ok(en.includes(s), s);
  assert.ok(en.includes("background-color:#ff8a3d5c") && en.includes("#ffd76a"), "the dark colour-blind colours");
});
