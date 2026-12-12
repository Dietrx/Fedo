/**
 * The AI-picture badge (ui/media-banner.ts): three tiers, drawn as boxes in the layer, nothing written into the post.
 * The layer here is a recording fake (put / has / drop); its real placement is tested in ui/test/layer.test.ts.
 * Run: node --import tsx --test ui/test/badge.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import type { MediaSaid, MediaVerdict } from "@contracts";
import { installDom, shadowHtml } from "./dom-env";
import type { BoxSpec, Layer } from "../layer";
import { t, type Lang } from "../i18n";
import { bannerVerdicts, clearPills, mediaLabel, mediaNote, mediaReason, mediaSource, mediaState, newPillSet, pillDetail, renderMediaPills, strongestFirst, type PillOpts } from "../media-banner";

const g = globalThis as Record<string, unknown>;
const debug: unknown[][] = [];
console.debug = (...a: unknown[]) => { debug.push(a); };

type Put = { key: string; node: HTMLElement; spec: BoxSpec };
function fakeLayer() {
  const host = document.createElement("fedo-layer") as unknown as HTMLElement;
  document.documentElement.appendChild(host);
  const boxes = new Map<string, Put>();
  const puts: Put[] = [], drops: string[] = [];
  const layer: Layer = {
    host,
    put(key, node, spec) { puts.push({ key, node, spec }); boxes.set(key, { key, node, spec }); if (node.parentElement !== host) host.appendChild(node); },
    has: (key) => boxes.has(key),
    drop(key) { drops.push(key); boxes.get(key)?.node.remove(); boxes.delete(key); },
    dropOwner() {}, setOnScreen() {}, sync() {}, flush() {}, lastReads: 0, destroy() {},
  };
  /** what the real layer does when the page replaced the picture element: the box is gone, nobody was told */
  const forget = (key: string) => { boxes.get(key)?.node.remove(); boxes.delete(key); };
  return { layer, puts, drops, boxes, forget };
}

const rect = (left: number, top: number, w: number, h: number) => () => ({ left, top, width: w, height: h, right: left + w, bottom: top + h, x: left, y: top });
const stub = (el: Element | null, r: ReturnType<typeof rect>) => { (el as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = r; };

/** A post shaped like X's: the photo sits in a link, an avatar comes first. `pics` = [width, height] per picture; picture i is marked for media entry i. */
function page(id = "x:1", pics: [number, number][] = [[500, 280]], mark = true) {
  installDom(`<!doctype html><html><body><div role="link" id="wrap"><article id="post">
    <img class="avatar"><div class="text">Look at this</div>
    ${pics.map((_, i) => `<a href="/u/status/1/photo/${i + 1}"><div class="ph"><img id="i${i}"${mark ? ` data-fedo-media="${id}#${i}"` : ""}></div></a>`).join("")}
  </article></div></body></html>`);
  g.requestAnimationFrame = (cb: () => void) => { cb(); return 0; };
  const post = document.getElementById("post") as unknown as HTMLElement;
  stub(post, rect(0, 0, 600, 400));
  stub(post.querySelector(".avatar"), rect(8, 8, 40, 40));
  pics.forEach(([w, h], i) => {
    stub(post.querySelector(`#i${i}`), rect(60 + i * 260, 60, w, h));
    stub(post.querySelector(`#i${i}`)!.parentElement, rect(60 + i * 260, 60, w, h));
  });
  return { post, img: (i = 0) => post.querySelector(`#i${i}`) as unknown as HTMLElement, ...fakeLayer() };
}

const base = { mediaIndex: 0, type: "image" as const };
const fact = (i = 0): MediaVerdict => ({ ...base, mediaIndex: i, aiScore: 1, label: "likely_ai", provider: "platform-label" });
const said = (by: MediaSaid["by"], quote = "#aiart", i = 0): MediaVerdict => ({ ...base, mediaIndex: i, aiScore: 0, label: "unknown", provider: "vision", said: { by, quote } });
const estimate = (extra: Partial<MediaVerdict> = {}): MediaVerdict => ({ ...base, aiScore: 0.7, label: "possible_ai", provider: "vision", reason: "six fingers on the left hand", ...extra });

const opts = (layer: Layer | undefined, extra: Partial<PillOpts> = {}): PillOpts => ({ theme: "dark", lang: "en", itemId: "x:1", layer, ...extra });
const text = (node: Element) => shadowHtml(node).replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const badge = (node: Element) => (node as HTMLElement).shadowRoot!.querySelector(".mt")!.textContent;
const card = (node: Element) => [...(node as HTMLElement).shadowRoot!.querySelectorAll(".mpop p")].map((p) => p.textContent);
const click = (el: Element) => { const ev = new (window as unknown as { Event: typeof Event }).Event("click", { bubbles: true, cancelable: true }); el.dispatchEvent(ev); return ev; };

test("1 · fact, said by the author and a two-look estimate each get ONE box of kind badge on the marked picture; the post is untouched", () => {
  for (const [v, extra, want] of [
    [fact(), {}, "AI · label"],
    [said("author"), {}, "AI · stated"],
    [estimate({ looks: 2, second: "vision" }), { estimateBadge: true }, "AI? · estimate"],
  ] as [MediaVerdict, Partial<PillOpts>, string][]) {
    const p = page();
    const before = p.post.outerHTML, wrapBefore = document.getElementById("wrap")!.outerHTML;
    renderMediaPills(newPillSet(), p.post, [v], opts(p.layer, extra));
    assert.equal(p.puts.length, 1, want);
    const put = p.puts[0]!;
    assert.equal(put.key, "badge:x:1#0");
    assert.equal(put.spec.kind, "badge");
    assert.equal(put.spec.target, p.img());
    assert.equal(put.spec.owner, "x:1");
    assert.equal(put.spec.post, p.post);
    assert.equal(put.node.tagName, "FEDO-MEDIA");
    assert.equal(put.node.getAttribute("data-layer"), "badge");
    assert.equal(badge(put.node), want);
    assert.equal(p.post.outerHTML, before, "the post's HTML is byte-identical");
    assert.equal(document.getElementById("wrap")!.outerHTML, wrapBefore, "and so is everything around it");
    assert.equal(p.img().parentElement!.getAttribute("style"), null, "no style on the picture's parent");
    assert.equal(p.post.querySelector("fedo-media"), null);
    assert.equal(put.node.parentElement, p.layer.host, "the badge lives in the layer");
  }
});

test("2 · an estimate gets a badge only with the reader's switch AND two looks AND off news pages", () => {
  const none = (v: MediaVerdict, extra: Partial<PillOpts>, why: string) => {
    const p = page(extra.itemId ?? "x:1");
    renderMediaPills(newPillSet(), p.post, [v], opts(p.layer, extra));
    assert.equal(p.puts.length, 0, why);
    assert.deepEqual(bannerVerdicts([v], { estimateBadge: extra.estimateBadge, itemId: extra.itemId ?? "x:1" }), [], why);
  };
  none(estimate(), { estimateBadge: true }, "looks missing");
  none(estimate({ looks: 1 }), { estimateBadge: true }, "one look");
  none(estimate({ looks: 2 }), { estimateBadge: false }, "switch off");
  none(estimate({ looks: 2 }), {}, "switch missing");
  none(estimate({ looks: 2 }), { estimateBadge: true, itemId: "web:a1" }, "a news page");
  // the one-argument call of older code: fact and said only
  assert.deepEqual(bannerVerdicts([estimate({ looks: 2 }), fact(1), said("author", "#aiart", 2)]).map((v) => v.mediaIndex), [1, 2]);
});

test("3 · which verdicts get a badge, and the badge words per speaker", () => {
  const shown = (v: MediaVerdict, extra: Partial<PillOpts> = {}) => {
    const id = extra.itemId ?? "x:1";
    const p = page(id);
    renderMediaPills(newPillSet(), p.post, [v], opts(p.layer, extra));
    return p.puts.length ? badge(p.puts[0]!.node) : undefined;
  };
  assert.equal(shown({ ...base, aiScore: 0.1, label: "no_signs", provider: "vision" }, { estimateBadge: true }), undefined, "no signs found");
  assert.equal(shown({ ...base, aiScore: 0, label: "unknown", provider: "vision" }, { estimateBadge: true }), undefined, "unknown without said");
  assert.equal(shown({ ...base, aiScore: 0, label: "unknown", provider: "vision", said: { by: "author", quote: "  " } }), undefined, "an empty quote says nothing");
  assert.equal(shown(said("author")), "AI · stated", "said + label unknown");
  assert.equal(shown(said("community-note", "This image was made with an AI tool.")), "AI · per note");
  assert.equal(shown(said("visible-mark", "Grok")), undefined, "a mark a model read: not without the switch");
  assert.equal(shown(said("visible-mark", "Grok"), { estimateBadge: true }), "AI · mark");
  assert.equal(shown(said("caption", "AI-generated illustration"), { itemId: "web:a1" }), "AI · per caption");
  assert.equal(shown(said("page-label", "Made with AI")), "AI · label seen");
  assert.equal(shown(said("someone-new" as MediaSaid["by"])), "AI · stated", "an unknown speaker behaves like the author");
  // one badge per media index: the strongest tier
  const both = bannerVerdicts([estimate({ looks: 2 }), said("author"), fact()], { estimateBadge: true, itemId: "x:1" });
  assert.deepEqual(both.map((v) => mediaState(v)), ["fact"]);
  assert.deepEqual([estimate({ looks: 2 }), fact(), said("author")].sort(strongestFirst).map((v) => mediaState(v)), ["fact", "said", "estimate"]);
});

test("4 · no layer: nothing is drawn anywhere, the post is untouched, one debug line", () => {
  const p = page();
  const before = document.documentElement.innerHTML;
  const n = debug.filter((d) => d[0] === "[fedo:ui] badges: no layer").length;
  renderMediaPills(newPillSet(), p.post, [fact()], opts(undefined));
  renderMediaPills(newPillSet(), p.post, [fact()], opts(undefined));
  assert.equal(document.documentElement.innerHTML, before);
  assert.equal(document.querySelector("fedo-media"), null);
  assert.ok(debug.filter((d) => d[0] === "[fedo:ui] badges: no layer").length - n <= 1, "said at most once");
});

test("5 · no matching picture: no badge, and no fallback row in the post", () => {
  const p = page("x:1", [[80, 40]]); // too small to be the post's media (and nothing else in the post is large enough)
  const before = p.post.outerHTML;
  const set = newPillSet();
  renderMediaPills(set, p.post, [fact()], opts(p.layer));
  assert.equal(p.puts.length, 0);
  assert.equal(p.post.outerHTML, before);
  assert.equal(p.post.firstElementChild!.tagName, "IMG", "nothing was prepended");
  // the picture is laid out a moment later: one of the next calls (the overlay's ticker) finds it
  stub(p.img(), rect(60, 60, 500, 280));
  renderMediaPills(set, p.post, [fact()], opts(p.layer));
  assert.equal(p.puts.length, 1);
  assert.equal(p.puts[0]!.spec.target, p.img());

  // a verdict for a picture that never appears is looked for a few times, then left alone
  const q = page("x:1", [[80, 40]]);
  let reads = 0;
  stub(q.img(), () => { reads++; return rect(60, 60, 80, 40)(); });
  const s2 = newPillSet();
  for (let i = 0; i < 20; i++) renderMediaPills(s2, q.post, [fact()], opts(q.layer));
  assert.equal(q.puts.length, 0);
  assert.ok(reads > 0 && reads <= 12, `the search stops (${reads} reads in 20 calls)`);
});

test("6 · the card of a said verdict: who says it with the quote, the note for that speaker; quotes stay text", () => {
  const rows: [MediaSaid["by"], string, string, string[]][] = [
    ["author", "The post itself says: “#aiart”", "the post itself", ["A statement by someone, not checked by Contra."]],
    ["community-note", "A Community Note says: “#aiart”", "Community Note", ["A statement by someone, not checked by Contra."]],
    ["caption", "The caption of this picture says: “#aiart”", "picture caption", ["A statement by someone, not checked by Contra."]],
    ["page-label", "This post shows the label: “#aiart”", "label shown at the post", ["Contra read these words on the page. It is not confirmed that they are the platform's own label."]],
    ["visible-mark", "A mark in the picture reads: “#aiart”", "mark in the picture", ["A statement by someone, not checked by Contra.", "An AI model read this mark in the picture. Marks can be pasted on or removed."]],
  ];
  for (const [by, first, source, notes] of rows) {
    const v = said(by);
    assert.deepEqual(pillDetail(v, "en"), [first, ...notes], by);
    assert.equal(mediaSource(v, "en"), source, by);
    assert.equal(mediaLabel(v, "en"), "Stated as AI-made");
    assert.equal(mediaReason(v, "en"), "“#aiart”");
    assert.equal(mediaNote(mediaState(v), "en"), "A statement by someone, not checked by Contra.");
    const p = page();
    renderMediaPills(newPillSet(), p.post, [v], opts(p.layer, { estimateBadge: true }));
    assert.deepEqual(card(p.puts[0]!.node), [first, ...notes], `${by}: the card in the page`);
  }
  // a quote is someone else's text: it is escaped, cut at 160 characters, and its line breaks are flattened
  const p = page();
  const evil = `<img src=x onerror="alert(1)"> made\nwith AI ${"x".repeat(300)}`;
  renderMediaPills(newPillSet(), p.post, [said("author", evil)], opts(p.layer));
  const root = p.puts[0]!.node.shadowRoot!;
  assert.equal(root.querySelector(".mpop img"), null, "no element was made from the quote");
  assert.equal(root.querySelectorAll(".mpop p").length, 2);
  const line = card(p.puts[0]!.node)[0]!;
  assert.ok(line.startsWith("The post itself says: “<img src=x onerror=\"alert(1)\"> made with AI xxx"));
  assert.ok(line.endsWith("…”"));
  assert.equal(mediaReason(said("author", evil), "en")!.length, 162, "160 characters and the two quotation marks");
});

test("7 · a platform label on a post with several media is worded as a flag of the post", () => {
  assert.equal(pillDetail(fact(), "en", 3)[0], "The platform labels this post as containing AI-made media.");
  assert.equal(pillDetail(fact(), "en", 1)[0], "Labelled as AI by the platform");
  assert.equal(pillDetail(fact(), "en")[0], "Labelled as AI by the platform");
  assert.deepEqual(pillDetail(fact(), "en", 3).slice(1), ["Source: platform label", "The platform's label also covers content that was edited with AI."]);
  // content credentials belong to ONE file: never worded as the platform's flag of the post
  assert.equal(pillDetail({ ...fact(), provider: "c2pa" }, "en", 3)[0], "Labelled as AI by the platform");
  const p = page("x:1", [[250, 140], [250, 140], [250, 140]]);
  renderMediaPills(newPillSet(), p.post, [fact(0), fact(1), fact(2)], opts(p.layer, { mediaCount: 3 }));
  assert.deepEqual(p.puts.map((x) => x.spec.target.id), ["i0", "i1", "i2"]);
  for (const x of p.puts) assert.equal(card(x.node)[0], "The platform labels this post as containing AI-made media.");
});

test("8 · an estimate says how many checks saw signs, and never shows a number", () => {
  const two = estimate({ looks: 2 });
  assert.equal(mediaLabel({ ...two, second: "vision" }, "en"), t("en", "media.estimate2same"));
  assert.equal(mediaLabel({ ...two, second: "detector" }, "en"), t("en", "media.estimate2"));
  assert.equal(mediaLabel(two, "en"), t("en", "media.estimate2same"), "second unknown: the weaker wording");
  assert.equal(mediaLabel(estimate(), "en"), t("en", "media.oneLook"), "looks missing: one look");
  assert.equal(mediaLabel(estimate({ looks: 1 }), "en"), t("en", "media.oneLook"));
  assert.equal(mediaSource({ ...two, second: "detector" }, "en"), "AI model, detector");
  assert.equal(mediaSource({ ...two, second: "vision" }, "en"), "AI model");
  assert.deepEqual(pillDetail({ ...two, second: "vision" }, "en"), [
    "Two looks by AI models from the same provider saw possible signs of AI · an estimate",
    "Reason: six fingers on the left hand",
    "Source: AI model",
    "An AI model's estimate, not proof. It can be wrong on real photos.",
  ]);
  for (const lang of ["en", "de"] as Lang[]) for (const v of [
    estimate({ looks: 2, second: "vision", aiScore: 0.87, reason: "87% likely AI" }),
    estimate({ looks: 2, second: "detector", aiScore: 0.93, reason: "confidence 0.93" }),
    estimate({ looks: 2, aiScore: 0.99, reason: "wahrscheinlich KI" }),
  ]) {
    const p = page();
    renderMediaPills(newPillSet(), p.post, [v], opts(p.layer, { estimateBadge: true, lang }));
    const node = p.puts[0]!.node;
    const all = `${text(node)} ${node.shadowRoot!.querySelector(".mpill")!.getAttribute("aria-label")} ${node.shadowRoot!.querySelector(".mpill")!.getAttribute("title")}`;
    assert.doesNotMatch(all, /[0-9%]/, all);
    assert.doesNotMatch(all, /likely|wahrscheinlich|confiden/i, all);
    assert.match(all, lang === "de" ? /Schätzung/ : /estimate/);
  }
});

test("9 · clicks stay with the badge and are never cancelled; × dismisses for good; clearPills goes through the remembered layer", () => {
  const p = page("x:1", [[250, 140], [250, 140]]);
  const set = newPillSet();
  const seen: string[] = [];
  document.addEventListener("click", () => seen.push("document"));
  document.getElementById("wrap")!.addEventListener("click", () => seen.push("wrapper"));
  p.post.addEventListener("click", () => seen.push("post"));
  renderMediaPills(set, p.post, [fact(0), said("author", "#aiart", 1)], opts(p.layer));
  assert.deepEqual(p.puts.map((x) => x.key), ["badge:x:1#0", "badge:x:1#1"]);
  const [a, b] = p.puts.map((x) => x.node) as [HTMLElement, HTMLElement];
  for (const type of ["click", "mousedown", "pointerdown", "touchstart"]) {
    const ev = new (window as unknown as { Event: typeof Event }).Event(type, { bubbles: true, cancelable: true });
    a.dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, false, `${type} is not cancelled`);
  }
  assert.deepEqual(seen, [], "no page listener saw an event from the badge");
  // (the fake page does bubble: a click on the layer host itself reaches the document, a click in the post reaches all three)
  click(p.layer.host);
  click(p.img(0));
  assert.deepEqual(seen.splice(0), ["document", "post", "wrapper", "document"]);

  // the badge toggles its card; only one card is open per page; Escape closes
  const pill = (n: HTMLElement) => n.shadowRoot!.querySelector(".mpill") as unknown as HTMLElement;
  const pop = (n: HTMLElement) => n.shadowRoot!.querySelector(".mpop") as unknown as HTMLElement;
  assert.equal(pop(a).hasAttribute("hidden"), true);
  assert.equal(click(pill(a)).defaultPrevented, false);
  assert.equal(pop(a).hasAttribute("hidden"), false);
  assert.equal(pill(a).getAttribute("aria-expanded"), "true");
  assert.equal(p.puts.at(-1)!.spec.z, 3, "an open card is raised above its neighbours");
  click(pill(b));
  assert.deepEqual([pop(a).hasAttribute("hidden"), pop(b).hasAttribute("hidden")], [true, false], "opening one closes the other");
  assert.equal(pill(a).getAttribute("aria-expanded"), "false");
  const esc = new (window as unknown as { Event: typeof Event }).Event("keydown", { bubbles: true, cancelable: true });
  (esc as unknown as { key: string }).key = "Escape";
  pill(b).dispatchEvent(esc);
  assert.equal(pop(b).hasAttribute("hidden"), true, "Escape closes the card");
  assert.deepEqual(seen, []);
  assert.equal(pill(a).getAttribute("title"), "Labelled as AI by the platform");
  assert.equal(pill(a).getAttribute("aria-label"), "Labelled as AI by the platform. Show details");

  // × takes the badge out of the layer and it stays away; page focus is not moved
  let focused = 0;
  (p.post as unknown as { focus: () => void }).focus = () => { focused++; };
  const putsBefore = p.puts.length;
  click(a.shadowRoot!.querySelector(".mx")!);
  assert.deepEqual(p.drops, ["badge:x:1#0"]);
  assert.equal(p.layer.has("badge:x:1#0"), false);
  assert.equal(focused, 0);
  renderMediaPills(set, p.post, [fact(0), said("author", "#aiart", 1)], opts(p.layer));
  assert.equal(p.puts.slice(putsBefore).some((x) => x.key === "badge:x:1#0"), false, "dismissed stays dismissed");
  assert.equal(p.layer.has("badge:x:1#1"), true);

  // clearPills needs no layer parameter
  p.drops.length = 0;
  clearPills(set);
  assert.deepEqual(p.drops, ["badge:x:1#1"]);
  assert.deepEqual([set.keys, set.sig], [[], ""]);
  assert.deepEqual(seen, []);
});

test("10 · the cheap path: an identical call does no work; a badge the layer lost is put again on the element marked NOW", () => {
  const p = page("x:1", [[250, 140], [250, 140]]);
  const set = newPillSet();
  let reads = 0;
  for (const i of [0, 1]) { const r = p.img(i).getBoundingClientRect.bind(p.img(i)); stub(p.img(i), () => { reads++; return r() as ReturnType<ReturnType<typeof rect>>; }); }
  const vs = [fact(0), fact(1)];
  renderMediaPills(set, p.post, vs, opts(p.layer));
  assert.equal(p.puts.length, 2);
  const readsAfterFirst = reads;
  renderMediaPills(set, p.post, vs, opts(p.layer));
  renderMediaPills(set, p.post, vs.map((v) => ({ ...v })), opts(p.layer));
  assert.equal(p.puts.length, 2, "no put");
  assert.equal(reads, readsAfterFirst, "and no layout read");

  // X replaced the <img> of picture 1: the layer dropped its box; the new element carries the mark
  const old = p.img(1);
  const fresh = document.createElement("img") as unknown as HTMLElement;
  fresh.id = "i1b";
  fresh.setAttribute("data-fedo-media", "x:1#1");
  stub(fresh, rect(320, 60, 250, 140));
  old.replaceWith(fresh);
  p.forget("badge:x:1#1");
  const kept = p.boxes.get("badge:x:1#0")!.node;
  renderMediaPills(set, p.post, vs, opts(p.layer));
  assert.equal(p.puts.length, 3, "one put, for the lost badge only");
  assert.equal(p.puts[2]!.key, "badge:x:1#1");
  assert.equal(p.puts[2]!.spec.target, fresh);
  assert.equal(p.boxes.get("badge:x:1#0")!.node, kept, "the other badge was not rebuilt");
  assert.deepEqual(p.drops, []);

  // another layer (the page got a new one): everything moves there
  const other = fakeLayer();
  renderMediaPills(set, p.post, vs, opts(other.layer));
  assert.deepEqual(p.drops.sort(), ["badge:x:1#0", "badge:x:1#1"]);
  assert.equal(other.puts.length, 2);

  // changed verdicts → rebuilt; no verdict left → gone
  renderMediaPills(set, p.post, [fact(0)], opts(other.layer));
  assert.deepEqual([...other.boxes.keys()], ["badge:x:1#0"]);
  renderMediaPills(set, p.post, [], opts(other.layer));
  assert.equal(other.boxes.size, 0);
});

test("10b · without a mark the pictures are taken in DOM order (avatar skipped); two verdicts on one element: the stronger tier only", () => {
  const p = page("x:1", [[250, 140], [250, 140]], false);
  renderMediaPills(newPillSet(), p.post, [said("author", "#aiart", 1)], opts(p.layer));
  assert.equal(p.puts[0]!.spec.target, p.img(1));

  // both media entries are marked on the SAME element (a video and its poster)
  const q = page("x:1", [[500, 280]]);
  const twin = q.img(0);
  twin.setAttribute("data-fedo-media", "x:1#0");
  const second = document.createElement("div") as unknown as HTMLElement; // a second mark that resolves to the same picture
  second.setAttribute("data-fedo-media", "x:1#1");
  document.body.appendChild(second);
  (document as unknown as { querySelector: (s: string) => unknown }).querySelector = ((orig) => (s: string) => (s.includes("x:1#1") ? twin : orig(s)))(document.querySelector.bind(document));
  renderMediaPills(newPillSet(), q.post, [said("author", "#aiart", 0), fact(1)], opts(q.layer));
  assert.equal(q.puts.length, 1);
  assert.equal(badge(q.puts[0]!.node), "AI · label");
});

test("10c · reads first, then writes: calls within one frame cost one search; a post cleared before its frame gets nothing", () => {
  const p = page("x:1", [[250, 140]]);
  const frames: (() => void)[] = [];
  g.requestAnimationFrame = (cb: () => void) => { frames.push(cb); return 0; };
  let reads = 0;
  stub(p.img(0), () => { reads++; return rect(60, 60, 250, 140)(); });
  const set = newPillSet();
  for (let i = 0; i < 4; i++) renderMediaPills(set, p.post, [fact()], opts(p.layer));
  assert.deepEqual([p.puts.length, reads, frames.length], [0, 0, 1], "nothing is read or written before the frame");
  frames.splice(0).forEach((f) => f());
  assert.deepEqual([p.puts.length, reads], [1, 1]);

  const other = newPillSet();
  renderMediaPills(other, p.post, [said("author")], opts(p.layer, { itemId: "x:2" }));
  clearPills(other);
  frames.splice(0).forEach((f) => f());
  assert.equal(p.puts.length, 1, "cleared before its frame: no badge appears afterwards");
  assert.equal(p.layer.has("badge:x:2#0"), false);
});

test("11 · a narrow picture gets the short estimate text; colour-blind themes use shapes", () => {
  const narrow = page("x:1", [[120, 90]]);
  renderMediaPills(newPillSet(), narrow.post, [estimate({ looks: 2 })], opts(narrow.layer, { estimateBadge: true }));
  assert.equal(badge(narrow.puts[0]!.node), "AI?");
  assert.match(narrow.puts[0]!.node.shadowRoot!.querySelector(".mpill")!.getAttribute("title")!, /an estimate/, "the full phrase is still there");

  const shapes = (theme: PillOpts["theme"]) => [fact(), said("author"), estimate({ looks: 2 })].map((v) => {
    const p = page();
    renderMediaPills(newPillSet(), p.post, [v], opts(p.layer, { estimateBadge: true, theme }));
    const node = p.puts[0]!.node;
    assert.equal(node.getAttribute("data-theme"), theme);
    return [node.shadowRoot!.querySelector(".mp")!.getAttribute("data-kind"), node.shadowRoot!.querySelector(".mk")!.textContent];
  });
  assert.deepEqual(shapes("light-cb"), [["fact", "■"], ["said", "◆"], ["estimate", "□"]]);
  assert.deepEqual(shapes("dark"), [["fact", ""], ["said", ""], ["estimate", ""]]);
});

test("12 · German", () => {
  const p = page("x:1", [[250, 140], [250, 140], [250, 140]]);
  renderMediaPills(newPillSet(), p.post, [fact(0), said("community-note", "Dieses Bild wurde mit KI erstellt.", 1), estimate({ looks: 2, second: "detector", mediaIndex: 2 })],
    opts(p.layer, { lang: "de", estimateBadge: true, mediaCount: 3 }));
  assert.deepEqual(p.puts.map((x) => badge(x.node)), ["KI · Kennzeichnung", "KI · laut Hinweis", "KI? · Schätzung"]);
  assert.deepEqual(card(p.puts[1]!.node), ["Ein Community-Hinweis sagt: „Dieses Bild wurde mit KI erstellt.“", "Eine Angabe, von Contra nicht geprüft."]);
  assert.equal(card(p.puts[0]!.node)[0], "Die Plattform kennzeichnet diesen Post als Post mit KI-erzeugten Medien.");
  assert.deepEqual(card(p.puts[2]!.node), [
    "Zwei Prüfungen sahen mögliche KI-Anzeichen · eine Schätzung",
    "Grund: six fingers on the left hand",
    "Herkunft: KI-Modell, Detektor",
    "Schätzung eines KI-Modells, kein Beweis. Bei echten Fotos kann sie falsch liegen.",
  ]);
  assert.equal(p.puts[1]!.node.shadowRoot!.querySelector(".mx")!.getAttribute("aria-label"), "Diesen Hinweis ausblenden");
});

test("13 · the badge brings its own colours: an opaque background and a text colour from the theme, nothing from the page", () => {
  const p = page();
  renderMediaPills(newPillSet(), p.post, [fact()], opts(p.layer));
  const css = p.puts[0]!.node.shadowRoot!.querySelector("style")!.textContent!;
  assert.match(css, /:host\s*\{\s*all: initial; display: block; pointer-events: auto; \}/);
  assert.match(css, /\.mrow\s*\{[^}]*background: var\(--surface\); color: var\(--ink\)/);
  assert.match(css, /\.mpop\s*\{[^}]*background: var\(--surface\); color: var\(--ink\)/);
  assert.match(css, /:host\(\[data-theme="dark"\]\)\{[^}]*--surface:#141416/);
  assert.doesNotMatch(css, /position:\s*fixed/, "nothing in the layer may be position: fixed");
});
