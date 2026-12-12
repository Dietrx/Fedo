/**
 * The marks controller (ui/marks.ts): which marks a result gives, how many a post may carry, when they are registered, and that
 * the page is never changed. Fake Highlight API, fake Range (linkedom's cannot be positioned), recorded MutationObserver.
 *   node --import tsx --test ui/test/marks.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisResult, Signal, TextSpan } from "@contracts";
import { DEFAULT_FEATURES } from "@contracts";
import { installDom } from "./dom-env";

const { document } = installDom();
const g = globalThis as Record<string, unknown>;

// ── fakes ────────────────────────────────────────────────────────────────────────────────────────────
type FakeHighlight = Set<unknown> & { priority: number };
const registry = new Map<string, FakeHighlight>();
let cleared = 0;
{
  const realClear = registry.clear.bind(registry);
  registry.clear = () => { cleared++; realClear(); };
}
g.CSS = { highlights: registry };
g.Highlight = class extends Set<unknown> { priority = 0; };

const textsOf = (n: Node, out: Text[] = []): Text[] => { for (let c = n.firstChild; c; c = c.nextSibling) { if (c.nodeType === 3) out.push(c as Text); else textsOf(c, out); } return out; };
/** a Range that knows its text: all text nodes of the body, in document order */
(document as unknown as { createRange: unknown }).createRange = () => {
  const r = {
    startContainer: null as Text | null, startOffset: 0, endContainer: null as Text | null, endOffset: 0,
    setStart(n: Text, o: number) { r.startContainer = n; r.startOffset = o; },
    setEnd(n: Text, o: number) { r.endContainer = n; r.endOffset = o; },
    toString() {
      const all = textsOf(document.body as unknown as Node);
      const a = all.indexOf(r.startContainer!), b = all.indexOf(r.endContainer!);
      if (a < 0 || b < 0) return "";
      if (a === b) return all[a]!.data.slice(r.startOffset, r.endOffset);
      return all[a]!.data.slice(r.startOffset) + all.slice(a + 1, b).map((n) => n.data).join("") + all[b]!.data.slice(0, r.endOffset);
    },
  };
  return r;
};

interface FakeMo { cb: () => void; target?: Element; on: boolean }
const observers: FakeMo[] = [];
g.MutationObserver = class {
  private me: FakeMo;
  constructor(cb: () => void) { this.me = { cb, on: false }; observers.push(this.me); }
  observe(target: Element) { this.me.target = target; this.me.on = true; }
  disconnect() { this.me.on = false; }
};

const { SENTENCE_ALWAYS, SENTENCE_SHARE, capMarks, createMarker, legendHtml, planMarks } = await import("../marks");
const { fold, markStats } = await import("../mark");
type Opts = Parameters<typeof createMarker>[0];
type State = Parameters<ReturnType<typeof createMarker>["update"]>[1];
type Cap = Parameters<typeof capMarks>[0][number];

// ── helpers ──────────────────────────────────────────────────────────────────────────────────────────
let n = 0;
const LONG = "They are destroying our country, wake up people before it is too late for all of us here.";
function post(text: string, part = true) {
  const id = `x:${++n}`;
  const a = document.createElement("article");
  a.setAttribute("data-fedo-id", id);
  a.innerHTML = `<div class="name">Some Name @handle · 2h</div><div class="text"${part ? ` data-fedo-part="${id}"` : ""}>${text}</div><div class="bar">12 replies</div>`;
  document.body.appendChild(a);
  return { id, a: a as unknown as HTMLElement, text: a.querySelector(".text") as unknown as HTMLElement };
}
const res = (id: string, more: Partial<AnalysisResult> = {}): AnalysisResult => ({ itemId: id, signals: [], source: "local", latencyMs: 1, ...more });
const span = (quote: string, more: Partial<TextSpan> = {}): TextSpan => ({ quote, field: "text", precision: "phrase", provider: "rules", ...more });
const sig = (key: Signal["key"], score: number, more: Partial<Signal> = {}): Signal => ({ key, score, ...more });
const marker = (over: Partial<Opts> = {}) => createMarker({
  lang: () => "en", minScore: () => 0.5, mode: () => "always", colorBlind: () => false, features: () => DEFAULT_FEATURES, cloud: () => false, ...over,
});
const st = (anchor: HTMLElement, result: AnalysisResult | undefined, more: Partial<State> = {}): State => ({ anchor, result, onScreen: true, open: false, blocked: false, ...more });
/** what is registered under our names: name → the marked words (sorted: the order inside a highlight means nothing) */
const ours = () => Object.fromEntries([...registry].filter(([k]) => k.startsWith("fedo-")).map(([k, h]) => [k, [...h].map(String).sort()]));
const fear = (id: string) => res(id, { signals: [sig("fear_framing", 0.8, { evidence: "destroying our country, wake…", spans: [span("destroying our country")] })] });

// ── which marks a result gives ───────────────────────────────────────────────────────────────────────
test("planMarks: spans, else one old-style needle; the claim sentence; advertising evidence; the weak signal; never slop or the picture estimate", () => {
  const r = res("p:1", {
    source: "jev",
    signals: [
      sig("fear_framing", 0.9, { evidence: "cut quote…", spans: [span("destroying our country", { before: "They are ", after: ", wake" }), span("too late", { provider: "model", precision: "sentence" })] }),
      sig("anger_framing", 0.7, { evidence: "an old quote without spans…" }),
      sig("possible_ai_slop", 0.95, { evidence: "in today's fast-paced world", spans: [span("in today's fast-paced world")] }),
      sig("synthetic_media", 0.9, { evidence: "picture" }),
      sig("political_content", 0.9, { evidence: "election" }),
      sig("urgency_language", 0.3, { spans: [span("act now")] }),
      sig("factual_claim", 0.6, { spans: [span("studies show"), span("Crime rose by 40 % last year.", { precision: "sentence" })] }),
      sig("commercial_persuasion", 0.6, { spans: [span("said in the clip", { field: "spoken" }), span("on the banner", { field: "image" }), span("in the quoted post", { field: "quoted" })] }),
    ],
    claims: [{ id: "p:1#1", text: "Crime rose by 40 % last year.", score: 0.7 }, { id: "p:1#2", text: "A weaker claim.", score: 0.4 }],
    ad: { kind: "hidden", pattern: "personal_recommendation", evidence: "Use my code GLOW20", provider: "rules" },
    weakSignal: sig("sensationalism", 0.4, { evidence: "shocking" }),
  });
  const plan = planMarks(r, { minScore: () => 0.5 });
  const brief = plan.map((p) => [p.kind, p.key ?? (p.claimSentence ? "claim sentence" : "ad"), p.needle.quote, p.needle.precision, p.needle.legacy ? "legacy" : p.provider, p.skip ?? (p.weak ? "weak" : "")]);
  assert.deepEqual(brief, [
    ["wording", "fear_framing", "destroying our country", "phrase", "rules", ""],
    ["wording", "fear_framing", "too late", "sentence", "model", ""],
    ["wording", "anger_framing", "an old quote without spans…", "sentence", "legacy", ""],
    ["claim", "factual_claim", "studies show", "phrase", "rules", ""],
    ["advert", "commercial_persuasion", "said in the clip", "phrase", "rules", "spoken"],
    ["advert", "commercial_persuasion", "on the banner", "phrase", "rules", "inPicture"],
    ["advert", "commercial_persuasion", "in the quoted post", "phrase", "rules", "notShown"],
    ["claim", "claim sentence", "Crime rose by 40 % last year.", "sentence", "rules", ""],
    ["advert", "ad", "Use my code GLOW20", "phrase", "rules", ""],
    ["wording", "sensationalism", "shocking", "sentence", "legacy", "weak"],
  ]);
  assert.deepEqual(plan[0]!.needle, { quote: "destroying our country", before: "They are ", after: ", wake", precision: "phrase" });
  assert.equal(plan.find((p) => p.key === "anger_framing")!.provider, "model", "an old quote of a cloud result is a model's");
  assert.equal(planMarks({ ...r, source: "local" }, { minScore: () => 0.5 }).find((p) => p.key === "anger_framing")!.provider, "rules");
  // a model's advertising finding carries a cut sentence: old-style, never a filled mark; platform labels are not in the text at all
  const model = planMarks(res("p:2", { ad: { kind: "hidden", evidence: "I love this serum, use my…", provider: "model" } }), { minScore: () => 0.5 });
  assert.deepEqual(model.map((p) => [p.kind, p.needle.legacy, p.needle.precision, p.provider]), [["advert", true, "sentence", "model"]]);
  assert.deepEqual(planMarks(res("p:3", { ad: { kind: "labelled", by: "platform", evidence: "Ad" } }), { minScore: () => 0.5 }), []);
  assert.equal(planMarks(res("p:4", { ad: { kind: "labelled", by: "author", evidence: "#ad" } }), { minScore: () => 0.5 }).length, 1);
  assert.deepEqual(planMarks(res("p:5", { ad: { kind: "open", evidence: "Buy now" } }), { minScore: () => 0.5 }), []);
  assert.deepEqual(planMarks(res("p:6"), { minScore: () => 0.5 }), []);
});

// ── 1 ────────────────────────────────────────────────────────────────────────────────────────────────
test("1 always-on: a phrase span of a technique at the threshold is marked without a click; off screen → removed; back → set again without a second walk", () => {
  const m = marker();
  const { id, a, text } = post(LONG);
  const before = a.outerHTML;
  assert.equal(m.can(), true);
  m.update(id, st(a, fear(id)));
  assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country"] });
  assert.equal(registry.get("fedo-w-d")!.priority, 2);
  const walks = markStats.walks;
  m.update(id, st(a, fear(id), { onScreen: false }));
  assert.deepEqual(ours(), {}, "off screen: the ranges are taken out");
  m.update(id, st(a, fear(id)));
  assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country"] });
  for (let i = 0; i < 5; i++) m.update(id, st(a, fear(id)));
  assert.equal(registry.get("fedo-w-d")!.size, 1, "re-renders register nothing twice");
  assert.equal(markStats.walks, walks, "no second walk of the page text");
  assert.equal(m.missing(id, "fear_framing"), undefined);
  // a technique below the threshold is not marked
  const { id: id2, a: a2 } = post(LONG);
  m.update(id2, st(a2, res(id2, { signals: [sig("fear_framing", 0.4, { spans: [span("destroying our country")] })] })));
  assert.equal(registry.get("fedo-w-d")!.size, 1);
  // ... and a post with nothing to look for (clean, or only an old quote) is not even read
  const { id: id3, a: a3 } = post(LONG);
  m.update(id3, st(a3, res(id3, { signals: [sig("fear_framing", 0.8, { evidence: "destroying our country" })], weakSignal: sig("anger_framing", 0.4, { evidence: "wake up" }) })));
  assert.equal(markStats.walks, walks, "no walk for posts that cannot get an always-on mark");
  // the text changed while the post was away: matched again, never rebuilt from stale places
  m.update(id, st(a, fear(id), { onScreen: false }));
  (text.firstChild as unknown as Text).data = "Now they are destroying our country, wake up people before it is too late for all of us here.";
  m.update(id, st(a, fear(id)));
  assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country"] });
  assert.equal(markStats.walks, walks + 1);
  (text.firstChild as unknown as Text).data = LONG;
  m.clear();
  assert.equal(a.outerHTML, before, "the post is byte-identical: no node, no attribute, no style of ours");
  assert.equal(document.querySelectorAll("article fedo-tip, article style").length, 0);
});

// ── 2 ────────────────────────────────────────────────────────────────────────────────────────────────
test("2 no marked text block: nothing in always-on mode (never the whole post); while the result is open the post is searched as in round 1", () => {
  const m = marker();
  const { id, a } = post(LONG, false);
  m.update(id, st(a, fear(id)));
  assert.deepEqual(ours(), {});
  m.update(id, st(a, fear(id), { open: true }));
  assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country"] });
  m.update(id, st(a, fear(id)));
  assert.deepEqual(ours(), {}, "closed again: the whole-post search does not turn into an always-on mark");
  // the scraper marks the text block later (a re-mounted row): found when the post comes on screen again
  a.querySelector(".text")!.setAttribute("data-fedo-part", id);
  m.update(id, st(a, fear(id), { onScreen: false }));
  m.update(id, st(a, fear(id)));
  assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country"] });
  // a phrase that only the display name carries is never marked once there is a text block
  const { id: id2, a: a2 } = post(LONG);
  const name = res(id2, { signals: [sig("fear_framing", 0.8, { spans: [span("Some Name")] })] });
  m.update(id2, st(a2, name, { open: true }));
  assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country"] });
  assert.equal(m.missing(id2, "fear_framing"), "notShown");
  m.clear();
});

// ── 3 ────────────────────────────────────────────────────────────────────────────────────────────────
test("3 old evidence is never always-on and never a fill; ONE exactly found, short sentence may carry the thin line", () => {
  assert.equal(SENTENCE_ALWAYS, true);
  const m = marker();
  // legacy evidence only
  const { id, a } = post(LONG);
  const legacy = res(id, { signals: [sig("fear_framing", 0.8, { evidence: "destroying our country" })] });
  m.update(id, st(a, legacy));
  assert.deepEqual(ours(), {});
  m.update(id, st(a, legacy, { open: true }));
  assert.deepEqual(ours(), { "fedo-w-thin-d": ["destroying our country"] });
  m.clear();

  // a sentence span, found exactly, 14 words, about 40 % of the text block
  const s14 = "They want you to believe that nothing can be done about it any more.";
  const rest = "Here is what the council said on Monday about the new bus lines and the two bridges that will close for repairs next spring.";
  assert.equal(s14.split(" ").length, 14);
  const one = post(`${s14} ${rest}`);
  const sentence = (id_: string, quote: string, key: Signal["key"] = "fear_framing", score = 0.8) => sig(key, score, { evidence: quote, spans: [span(quote, { precision: "sentence", provider: "model" })] });
  m.update(one.id, st(one.a, res(one.id, { source: "jev", signals: [sentence(one.id, s14)] })));
  assert.deepEqual(ours(), { "fedo-w-thin-d": [s14] });
  m.clear();

  // the same with 30 words: too long for a line nobody asked for; still there once the result is open
  const s30 = "They want you to believe that nothing at all can be done about any of it any more and that everybody who says otherwise is either naive or simply paid.";
  assert.equal(s30.split(" ").length, 30);
  const long = post(`${s30} ${rest} ${rest}`);
  const r30 = res(long.id, { source: "jev", signals: [sentence(long.id, s30)] });
  m.update(long.id, st(long.a, r30));
  assert.deepEqual(ours(), {});
  m.update(long.id, st(long.a, r30, { open: true }));
  assert.deepEqual(ours(), { "fedo-w-thin-d": [s30] });
  m.clear();

  // a short sentence that IS most of the post: no line either
  const most = post(`${s14} Really.`);
  m.update(most.id, st(most.a, res(most.id, { source: "jev", signals: [sentence(most.id, s14)] })));
  assert.deepEqual(ours(), {});
  m.clear();

  // two such sentences → one (the stronger technique's)
  const sB = "Everybody who disagrees is of course an enemy of the people.";
  const two = post(`${s14} ${rest} ${sB} ${rest}`);
  m.update(two.id, st(two.a, res(two.id, { source: "jev", signals: [sentence(two.id, sB, "us_vs_them", 0.7), sentence(two.id, s14, "fear_framing", 0.9)] })));
  assert.deepEqual(ours(), { "fedo-w-thin-d": [s14] });
  m.clear();

  // a sentence span beside a phrase mark of the same technique → only the phrase
  const both = post(`${s14} ${rest}`);
  m.update(both.id, st(both.a, res(both.id, { source: "jev", signals: [sig("fear_framing", 0.8, { spans: [span("nothing can be done"), span(s14, { precision: "sentence", provider: "model" })] })] })));
  assert.deepEqual(ours(), { "fedo-w-d": ["nothing can be done"] });
  m.clear();

  // a phrase of more than 6 words is no marker stroke
  const wide = post(`${s14} ${rest}`);
  const r7 = res(wide.id, { signals: [sig("fear_framing", 0.8, { spans: [span("want you to believe that nothing can")] })] });
  m.update(wide.id, st(wide.a, r7));
  assert.deepEqual(ours(), {});
  m.update(wide.id, st(wide.a, r7, { open: true }));
  assert.deepEqual(ours(), { "fedo-w-thin-d": ["want you to believe that nothing can"] });
  m.clear();

  // advertising evidence a model found: an old-style quote → nothing always-on; a cue match → the dotted line
  const adPost = post(`I love this serum, use my code GLOW20 today. ${rest}`);
  const byModel = res(adPost.id, { ad: { kind: "hidden", evidence: "I love this serum, use my…", provider: "model" } });
  m.update(adPost.id, st(adPost.a, byModel));
  assert.deepEqual(ours(), {});
  m.update(adPost.id, st(adPost.a, byModel, { open: true }));
  assert.deepEqual(ours(), { "fedo-w-thin-d": ["I love this serum, use my"] });
  m.update(adPost.id, st(adPost.a, res(adPost.id, { ad: { kind: "hidden", evidence: "use my code GLOW20", provider: "rules" } })));
  assert.deepEqual(ours(), { "fedo-advert-d": ["use my code GLOW20"] });
  assert.equal(registry.get("fedo-advert-d")!.priority, 1);
  m.clear();

  // a result that is still growing (live video): nothing without a click
  const live = post(LONG);
  m.update(live.id, st(live.a, { ...fear(live.id), partial: true }));
  assert.deepEqual(ours(), {});
  m.update(live.id, st(live.a, { ...fear(live.id), partial: true }, { open: true }));
  assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country"] });
  m.clear();
});

// ── 4 ────────────────────────────────────────────────────────────────────────────────────────────────
test("4 the reader's setting: “open” = only while the result is open (round 1), “off” = never; can() does not depend on it", () => {
  let mode: "always" | "open" | "off" = "open";
  const m = marker({ mode: () => mode });
  const { id, a } = post(LONG);
  m.update(id, st(a, fear(id)));
  assert.deepEqual(ours(), {});
  m.update(id, st(a, fear(id), { open: true }));
  assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country"] });
  m.update(id, st(a, fear(id)));
  assert.deepEqual(ours(), {});
  mode = "off";
  m.update(id, st(a, fear(id), { open: true }));
  assert.deepEqual(ours(), {});
  assert.equal(m.missing(id, "fear_framing"), undefined);
  assert.equal(m.focus(id, "fear_framing"), undefined);
  assert.equal(m.can(), true);
  mode = "always";
  m.update(id, st(a, fear(id)));
  assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country"] });
  mode = "off";
  m.update(id, st(a, fear(id)));
  assert.deepEqual(ours(), {}, "switched off: everything is dropped at the next update");
  m.clear();
});

// ── 5 ────────────────────────────────────────────────────────────────────────────────────────────────
test("5 a covered, dimmed or pending post is never marked; a weak signal only while open, as the thin line", () => {
  const m = marker();
  const { id, a } = post(LONG);
  m.update(id, st(a, fear(id), { blocked: true }));
  assert.deepEqual(ours(), {});
  m.update(id, st(a, fear(id), { blocked: true, open: true }));
  assert.deepEqual(ours(), {});
  assert.equal(m.missing(id, "fear_framing"), undefined);
  m.update(id, st(a, undefined));
  assert.deepEqual(ours(), {}, "pending");
  m.update(id, st(a, fear(id)));
  assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country"] });
  m.update(id, st(a, fear(id), { blocked: true }));
  assert.deepEqual(ours(), {}, "covered after it was marked");
  m.update(id, st(a, undefined));
  m.clear();

  const weak = post(LONG);
  const r = res(weak.id, { signals: [sig("fear_framing", 0.4)], weakSignal: sig("fear_framing", 0.4, { evidence: "destroying our country", spans: [span("destroying our country")] }) });
  m.update(weak.id, st(weak.a, r));
  assert.deepEqual(ours(), {});
  m.update(weak.id, st(weak.a, r, { open: true }));
  assert.deepEqual(ours(), { "fedo-w-thin-d": ["destroying our country"] });
  m.clear();
});

// ── 6 ────────────────────────────────────────────────────────────────────────────────────────────────
test("6 the claim: its sentence gets the wavy line only while the result is open; a claim phrase of a loud technique also at rest; a wording phrase keeps its fill (priorities 2 and 0)", () => {
  const m = marker();
  const claim = "Studies show that crime rose by 40 % in this terrible city last year.";
  const { id, a } = post(`${claim} The council did not comment on the numbers when it was asked about them on Monday morning.`);
  const r = res(id, {
    signals: [sig("factual_claim", 0.7, { spans: [span("Studies show"), span("did not comment")] }), sig("personal_attack", 0.8, { spans: [span("terrible city")] })],
    claims: [{ id: `${id}#1`, text: claim, score: 0.8 }],
  });
  try {
    m.update(id, st(a, r));
    assert.deepEqual(ours(), { "fedo-claim-d": ["Studies show"], "fedo-w-d": ["terrible city"] }, "at rest: no sentence, one claim phrase of the loud technique");
    assert.equal(registry.get("fedo-claim-d")!.priority, 0);
    assert.equal(registry.get("fedo-w-d")!.priority, 2);
    m.update(id, st(a, r, { open: true }));
    assert.deepEqual(ours(), { "fedo-claim-d": ["Studies show", claim, "did not comment"], "fedo-w-d": ["terrible city"] }, "open: the sentence and every claim phrase");
    m.update(id, st(a, r));
    assert.deepEqual(ours(), { "fedo-claim-d": ["Studies show"], "fedo-w-d": ["terrible city"] }, "closed again: the sentence goes");
    // the claim exists without any technique being loud: nothing at rest, the sentence while the result is open
    m.clear();
    const quiet = post(`${claim} The council did not comment on the numbers when it was asked about them on Monday morning.`);
    const q = res(quiet.id, { claims: [{ id: `${quiet.id}#1`, text: claim, score: 0.8 }] });
    m.update(quiet.id, st(quiet.a, q));
    assert.deepEqual(ours(), {});
    m.update(quiet.id, st(quiet.a, q, { open: true }));
    assert.deepEqual(ours(), { "fedo-claim-d": [claim] });
  } finally { m.clear(); }
});

test("6b a clean multi-sentence post whose only plan is the claim sentence (score 0.4, share under 0.6) draws no mark in 'always'; opened, it does", () => {
  const m = marker();
  const claim = "The new bridge cost 40 million euros.";
  const { id, a, text } = post(`${claim} We walked across it on Sunday with the kids and had a lovely afternoon by the river with friends.`);
  assert.ok(fold(claim).length / fold(text.textContent!).length < SENTENCE_SHARE, "a part of its text block");
  const r = res(id, { overall: { level: "none", score: 0 }, claims: [{ id: `${id}#1`, text: claim, score: 0.4 }] });
  assert.deepEqual(planMarks(r, { minScore: () => 0.5 }).map((p) => [p.kind, p.claimSentence ?? false]), [["claim", true]], "the claim sentence is the only plan");
  try {
    m.update(id, st(a, r));
    assert.deepEqual(ours(), {}, "nothing was found: no underline");
    m.update(id, st(a, r, { open: true }));
    assert.deepEqual(ours(), { "fedo-claim-d": [claim] }, "the reader opened the result: the sentence to check is shown");
    // a loud credibility technique with a phrase span keeps its always-on mark; the sentence still waits for a click
    m.clear();
    const loud = post(`${claim} Experts say it is the best bridge ever built and everybody agrees with them on that point.`);
    const lr = res(loud.id, { signals: [sig("factual_claim", 0.8, { spans: [span("Experts say")] })], claims: [{ id: `${loud.id}#1`, text: claim, score: 0.4 }] });
    m.update(loud.id, st(loud.a, lr));
    assert.deepEqual(ours(), { "fedo-claim-d": ["Experts say"] });
  } finally { m.clear(); }
});

// ── 7 ────────────────────────────────────────────────────────────────────────────────────────────────
test("7 capMarks: at most 5 per post (3 wording, 1 claim, 1 advert); a 10-word post 2; fills over 35 % of the text lose the weakest", () => {
  const c = (what: Cap["what"], key: string, score: number, more: Partial<Cap> = {}): Cap => ({ what, key, score, chars: 10, root: 0, ...more });
  const text = { words: 40, rootChars: [400] };
  const nine = [
    c("w", "a", 0.9), c("w", "b", 0.8), c("w", "c", 0.7), c("w", "d", 0.6), c("w-thin", "e", 0.55),
    c("claim", "", 0.8, { claimSentence: true }), c("claim", "factual_claim", 0.6),
    c("advert", "commercial_persuasion", 0.7), c("advert", "engagement_bait", 0.6),
  ];
  const kept = capMarks(nine, text);
  assert.deepEqual(kept.map((k) => `${k.what}:${k.key}`), ["w:a", "w:b", "w:c", "claim:", "advert:commercial_persuasion"]);
  // one mark per technique; a second one for the strongest when room is left
  const spans = [c("w", "a", 0.9), c("w", "a", 0.9), c("w", "a", 0.9), c("w", "b", 0.8)];
  assert.deepEqual(capMarks(spans, text).map((k) => k.key), ["a", "a", "b"]);
  assert.deepEqual(capMarks([...spans, c("w", "c", 0.7)], text).map((k) => k.key), ["a", "b", "c"], "no room for a second one");
  // claim phrases inside the claim sentence ride along; others do not
  const riders = [c("claim", "", 0.8, { claimSentence: true }), c("claim", "factual_claim", 0.7, { inClaim: true }), c("claim", "factual_claim", 0.7)];
  assert.deepEqual(capMarks(riders, text).map((k) => [k.claimSentence ?? false, k.inClaim ?? false]), [[true, false], [false, true]]);
  assert.deepEqual(capMarks([c("claim", "factual_claim", 0.6), c("claim", "factual_claim", 0.7)], text).map((k) => k.score), [0.7], "no sentence: one claim phrase");
  // a short post
  assert.deepEqual(capMarks(nine, { words: 10, rootChars: [60] }).map((k) => `${k.what}:${k.key}`), ["w:a", "claim:"]);
  // coverage: 3 fills of 50 characters in a text of 300 → 150 > 105 → the weakest go
  const wide = [c("w", "a", 0.9, { chars: 50 }), c("w", "b", 0.8, { chars: 50 }), c("w", "c", 0.7, { chars: 50 }), c("claim", "", 0.5, { claimSentence: true, chars: 200 })];
  assert.deepEqual(capMarks(wide, { words: 60, rootChars: [300] }).map((k) => `${k.what}:${k.key}`), ["w:a", "w:b", "claim:"], "the claim line is no fill");
  assert.deepEqual(capMarks([c("w", "a", 0.9, { chars: 50 })], { words: 20, rootChars: [100] }), [], "one phrase that is half the post is no mark");
  // an article: 2 per paragraph, 12 in all
  const article = Array.from({ length: 30 }, (_, i) => c("w", `k${i}`, 0.9 - i * 0.01, { root: Math.floor(i / 3) }));
  const inArticle = capMarks(article, { words: 900, rootChars: Array.from({ length: 10 }, () => 500), article: true });
  assert.equal(inArticle.length, 12);
  assert.deepEqual(inArticle.slice(0, 4).map((k) => k.key), ["k0", "k1", "k3", "k4"]);
});

test("7b the budget in the page: five techniques with a phrase each → three fills", () => {
  const m = marker();
  const { id, a } = post("This shocking, disgusting, outrageous, horrifying and insane plan was presented to the council on Monday morning by the two new members of the committee for roads and bridges.");
  const keys = ["fear_framing", "anger_framing", "personal_attack", "sensationalism", "us_vs_them"] as const;
  const words = ["shocking", "disgusting", "outrageous", "horrifying", "insane"];
  m.update(id, st(a, res(id, { signals: keys.map((k, i) => sig(k, 0.9 - i * 0.05, { spans: [span(words[i]!)] })) })));
  assert.deepEqual(ours(), { "fedo-w-d": ["disgusting", "outrageous", "shocking"] });
  m.update(id, st(a, res(id, { signals: keys.map((k, i) => sig(k, 0.9 - i * 0.05, { spans: [span(words[i]!)] })) }), { open: true }));
  assert.equal(registry.get("fedo-w-d")!.size, 5, "open: everything that was found");
  m.clear();
});

// ── 8 ────────────────────────────────────────────────────────────────────────────────────────────────
test("8 missing(): why a technique's words are not marked (spoken, in a picture, not visible here, old quote not in the text)", () => {
  const m = marker();
  const { id, a } = post(LONG);
  const walks = markStats.walks;
  const r = res(id, { signals: [
    sig("urgency_language", 0.8, { spans: [span("act before midnight", { field: "spoken" })] }),
    sig("sensationalism", 0.8, { spans: [span("BREAKING", { field: "image" })] }),
    sig("anger_framing", 0.8, { spans: [span("words of the hidden part")] }),
    sig("us_vs_them", 0.8, { evidence: "an old quote that is not there" }),
    sig("fear_framing", 0.8, { spans: [span("destroying our country")] }),
    sig("personal_attack", 0.8, { spans: [span("as the quoted post says", { field: "quoted" })] }),
    sig("conspiracy_framing", 0.8),
  ] });
  m.update(id, st(a, r, { open: true }));
  assert.equal(m.missing(id, "urgency_language"), "spoken");
  assert.equal(m.missing(id, "sensationalism"), "inPicture");
  assert.equal(m.missing(id, "anger_framing"), "notShown");
  assert.equal(m.missing(id, "us_vs_them"), "notInText");
  assert.equal(m.missing(id, "fear_framing"), undefined, "found");
  assert.equal(m.missing(id, "personal_attack"), "notShown", "the quoted post is not searched in this round");
  assert.equal(m.missing(id, "conspiracy_framing"), undefined, "no quote: not looked for");
  assert.equal(m.missing(id, "factual_claim"), undefined);
  assert.equal(m.missing("x:unknown", "fear_framing"), undefined);
  assert.equal(markStats.walks, walks + 1);
  // asked before the post was ever searched (the panel renders before update()): searched once, then cached
  const late = post(LONG, false);
  m.update(late.id, st(late.a, res(late.id, { signals: r.signals }), { onScreen: false }));
  assert.equal(m.missing(late.id, "us_vs_them"), "notInText");
  assert.equal(m.missing(late.id, "anger_framing"), "notShown");
  assert.equal(m.missing(late.id, "fear_framing"), undefined);
  assert.equal(markStats.walks, walks + 2);
  m.clear();
});

// ── 9 ────────────────────────────────────────────────────────────────────────────────────────────────
test("9 the page rewrites text under a mark: its ranges are removed at once, the new match comes after the timer", () => {
  const realTimeout = g.setTimeout;
  const timers: (() => void)[] = [];
  g.setTimeout = ((cb: () => void) => { timers.push(cb); return timers.length; }) as unknown as typeof setTimeout;
  try {
    const m = marker();
    const { id, a, text } = post(LONG);
    const from = observers.length;
    m.update(id, st(a, fear(id)));
    const mine = observers.slice(from).filter((o) => o.on);
    assert.equal(mine.length, 1, "ONE observer, on the marked text block");
    assert.equal(mine[0]!.target, text);
    const walks = markStats.walks;
    // a framework writes the new text into the same node
    (text.firstChild as unknown as Text).data = "Translated: they are destroying our country, wake up people before it is too late for all of us here.";
    mine[0]!.cb();
    assert.deepEqual(ours(), {}, "removed synchronously, before any timer");
    assert.equal(mine[0]!.on, false);
    assert.equal(timers.length, 1);
    mine[0]!.cb();
    assert.equal(timers.length, 1, "one timer per post");
    timers.shift()!();
    assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country"] });
    assert.equal(markStats.walks, walks + 1);
    const again = observers.slice(from).filter((o) => o.on);
    assert.equal(again.length, 1);
    // the words are gone (a translation): nothing is marked, and the panel says why
    (text.firstChild as unknown as Text).data = "Sie zerstören unser Land, wacht auf, bevor es für uns alle hier zu spät ist, sagen sie.";
    again[0]!.cb();
    timers.shift()!();
    assert.deepEqual(ours(), {});
    assert.equal(m.missing(id, "fear_framing"), "notShown");
    assert.equal(observers.slice(from).filter((o) => o.on).length, 0, "no observer without a mark");
    // a post that leaves the screen is not watched either
    (text.firstChild as unknown as Text).data = LONG;
    m.update(id, st(a, fear(id), { onScreen: false }));
    m.update(id, st(a, fear(id)));
    assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country"] });
    m.update(id, st(a, fear(id), { onScreen: false }));
    assert.equal(observers.slice(from).filter((o) => o.on).length, 0);
    // dropped while a timer waits: the timer does nothing
    m.update(id, st(a, fear(id)));
    observers.slice(from).filter((o) => o.on)[0]!.cb();
    m.drop(id);
    timers.shift()!();
    assert.deepEqual(ours(), {});
  } finally { g.setTimeout = realTimeout; }
});

// ── 10 ───────────────────────────────────────────────────────────────────────────────────────────────
test("10 the marks take the PAGE's brightness (never the reader's theme), plus the colour-blind twin", () => {
  const realStyle = g.getComputedStyle;
  try {
    const { id, a } = post(LONG);
    const dark = marker();
    dark.update(id, st(a, fear(id)));
    assert.deepEqual(Object.keys(ours()), ["fedo-w-d"]);
    dark.clear();
    const darkCb = marker({ colorBlind: () => true });
    darkCb.update(id, st(a, fear(id)));
    assert.deepEqual(Object.keys(ours()), ["fedo-w-dc"]);
    darkCb.clear();
    g.getComputedStyle = (() => ({ backgroundColor: "rgb(255, 255, 255)" })) as unknown as typeof getComputedStyle;
    const light = marker();
    light.update(id, st(a, fear(id)));
    assert.deepEqual(Object.keys(ours()), ["fedo-w-l"]);
    light.clear();
    const lightCb = marker({ colorBlind: () => true });
    lightCb.update(id, st(a, fear(id)));
    assert.deepEqual(Object.keys(ours()), ["fedo-w-lc"]);
    lightCb.clear();
  } finally { g.getComputedStyle = realStyle; }
});

test("10b (K1) the look is chosen per TEXT ROOT from what is behind it: a headline on a dark header of a light page gets the dark-page fill", () => {
  const realStyle = g.getComputedStyle;
  const asked: Element[] = [];
  try {
    const id = "web:a501";
    const head = document.createElement("header");
    head.setAttribute("data-fedo-id", id);
    head.className = "dark-band";
    head.innerHTML = `<div><h1 data-fedo-part="${id}">A shocking headline about the town that goes on for a good while longer</h1></div>`;
    const body = document.createElement("div");
    body.innerHTML = `<p data-fedo-part="${id}">They are destroying our country with this plan, the speaker told the crowd on the market square on Saturday.</p>`;
    document.body.appendChild(head);
    document.body.appendChild(body);
    // the page: a white body, a near-black header band; everything else paints no background of its own
    g.getComputedStyle = ((el: Element) => {
      asked.push(el);
      const bg = el === (document.body as unknown as Element) ? "rgb(255, 255, 255)" : el === (head as unknown as Element) ? "rgb(18, 18, 18)" : "rgba(0, 0, 0, 0)";
      return { backgroundColor: bg };
    }) as unknown as typeof getComputedStyle;
    const r = res(id, { signals: [sig("sensationalism", 0.9, { spans: [span("shocking", { field: "title" })] }), sig("fear_framing", 0.85, { spans: [span("destroying our country")] })] });
    const m = marker();
    m.update(id, st(head as unknown as HTMLElement, r));
    assert.deepEqual(ours(), { "fedo-w-d": ["shocking"], "fedo-w-l": ["destroying our country"] }, "dark behind the headline, light behind the paragraph");
    // read-only: nothing was written on the page for it
    assert.equal(head.getAttribute("style"), null);
    assert.equal((head.querySelector("h1") as unknown as Element).getAttribute("style"), null);
    assert.ok(asked.length > 0 && asked.length <= 8, `one short walk per marked root (${asked.length} style reads)`);
    // the clicked technique's stronger mark takes the look of ITS root too
    m.focus(id, "sensationalism");
    assert.deepEqual(Object.keys(ours()).sort(), ["fedo-active-d", "fedo-w-d", "fedo-w-l"]);
    m.focus(id, "fear_framing");
    assert.deepEqual(Object.keys(ours()).sort(), ["fedo-active-l", "fedo-w-d", "fedo-w-l"]);
    m.clear();
    // a root that paints its own background decides for itself, whatever its ancestors do
    g.getComputedStyle = ((el: Element) => ({ backgroundColor: (el as Element).tagName === "H1" ? "rgb(250, 250, 250)" : el === (head as unknown as Element) ? "rgb(18, 18, 18)" : "rgba(0, 0, 0, 0)" })) as unknown as typeof getComputedStyle;
    const m2 = marker();
    m2.update(id, st(head as unknown as HTMLElement, res(id, { signals: [sig("sensationalism", 0.9, { spans: [span("shocking", { field: "title" })] })] })));
    assert.deepEqual(ours(), { "fedo-w-l": ["shocking"] });
    m2.clear();
    head.remove();
    body.remove();
  } finally { g.getComputedStyle = realStyle; }
});

test("K2 a span that names the headline as its field is only marked in a headline root; in capitals only where the page shouts too", () => {
  const id = "web:a502";
  const head = document.createElement("header");
  head.setAttribute("data-fedo-id", id);
  head.innerHTML = `<p data-fedo-part="${id}">ROMAN AND WIFE were seen again, people close to the family say today</p><h1 data-fedo-part="${id}">Roman spotted at the airport with a shocking new look this week</h1>`;
  const body = document.createElement("div");
  body.innerHTML = `<p data-fedo-part="${id}">It was a shocking sight, a witness said, and the crowd at the gate grew quickly within minutes.</p>`;
  document.body.appendChild(body); // the paragraph comes FIRST in the document: without the field it would take the mark
  document.body.appendChild(head);
  const m = marker();
  m.update(id, st(head as unknown as HTMLElement, res(id, { signals: [sig("sensationalism", 0.9, { spans: [span("shocking", { field: "title" })] })] })));
  const drawn = [...registry.get("fedo-w-d")!] as unknown as { startContainer: Text }[];
  assert.equal(drawn.length, 1);
  assert.equal(drawn[0]!.startContainer.parentElement!.tagName, "H1", "the headline's own word, not the same word in a paragraph");
  m.clear();
  // the same span with field "text" may be anywhere: the first place in document order
  m.update(id, st(head as unknown as HTMLElement, res(id, { signals: [sig("sensationalism", 0.9, { spans: [span("shocking")] })] })));
  assert.equal(([...registry.get("fedo-w-d")!] as unknown as { startContainer: Text }[])[0]!.startContainer.parentElement!.tagName, "P");
  m.clear();
  // evidence in capitals: marked on the capitals of the kicker, never on "Roman" in the headline …
  m.update(id, st(head as unknown as HTMLElement, res(id, { signals: [sig("sensationalism", 0.9, { spans: [span("ROMAN")] })] })));
  const caps = [...registry.get("fedo-w-d")!] as unknown as { startContainer: Text }[];
  assert.deepEqual(ours(), { "fedo-w-d": ["ROMAN"] });
  assert.equal(caps[0]!.startContainer.parentElement!.tagName, "P");
  m.clear();
  // … and not at all when the page shows no capitals (the kicker is no text root on a teaser card)
  (head.querySelector("p") as unknown as Element).removeAttribute("data-fedo-part");
  m.update(id, st(head as unknown as HTMLElement, res(id, { signals: [sig("sensationalism", 0.9, { spans: [span("ROMAN")] })] }), { open: true }));
  assert.deepEqual(ours(), {});
  assert.equal(m.missing(id, "sensationalism"), "notShown");
  m.clear();
  head.remove();
  body.remove();
});

test("K2 a span of the text that says where it begins is only marked in the text root that holds this place (data-fedo-at)", () => {
  // a teaser card: item.text = "Roman and wife. Roman spotted … week\nRoman said nothing …"; the kicker is no text root
  const id = "web:c503";
  const kicker = "Roman and wife. ", headline = "Roman spotted at the airport with a shocking new look this week", lead = "Roman said nothing to the reporters who waited there for him all day long.";
  const card = document.createElement("div");
  card.setAttribute("data-fedo-id", id);
  card.innerHTML = `<p>ROMAN AND WIFE</p><h3 data-fedo-part="${id}" data-fedo-at="${kicker.length}">${headline}</h3><p data-fedo-part="${id}" data-fedo-at="${kicker.length + headline.length + 1}">${lead}</p>`;
  document.body.appendChild(card);
  const m = marker();
  const where = () => ([...(registry.get("fedo-w-d") ?? [])] as unknown as { startContainer: Text }[]).map((r) => r.startContainer.parentElement!.tagName);
  const roman = (more: Partial<TextSpan>) => st(card as unknown as HTMLElement, res(id, { signals: [sig("sensationalism", 0.9, { spans: [span("Roman", more)] })] }), { open: true });
  // the rated word is the kicker's (offset 0, before every root): never marked on the same word in the headline
  m.update(id, roman({ start: 0, end: 5 }));
  assert.deepEqual(ours(), {}, "the kicker's word has no place in the page text");
  assert.equal(m.missing(id, "sensationalism"), "notShown");
  m.clear();
  // the headline's own word
  m.update(id, roman({ start: kicker.length, end: kicker.length + 5 }));
  assert.deepEqual(where(), ["H3"]);
  m.clear();
  // the lead's own word: not the first place in document order
  const inLead = kicker.length + headline.length + 1;
  m.update(id, roman({ start: inLead, end: inLead + 5 }));
  assert.deepEqual(where(), ["P"]);
  m.clear();
  // a span without an offset (an old result, a sentence that stands twice) is looked for everywhere, as before
  m.update(id, roman({}));
  assert.deepEqual(where(), ["H3"]);
  m.clear();
  // roots without the scraper's offsets (an X post): the offset narrows nothing
  for (const el of card.querySelectorAll("[data-fedo-at]")) el.removeAttribute("data-fedo-at");
  m.update(id, roman({ start: 0, end: 5 }));
  assert.deepEqual(where(), ["H3"]);
  m.clear();
  card.remove();
});

test("K3a the claim sentence is never drawn without a click, whatever its share of the text block; opened, it is drawn", () => {
  const m = marker();
  const claim = "Crime rose by 40 % in this city last year.";
  const r = (id: string) => res(id, { claims: [{ id: `${id}#1`, text: claim, score: 0.8 }] });
  try {
    // a headline that IS one checkable sentence
    const whole = post(claim);
    m.update(whole.id, st(whole.a, r(whole.id)));
    assert.deepEqual(ours(), {}, "share 1: not drawn without a click");
    m.update(whole.id, st(whole.a, r(whole.id), { open: true }));
    assert.deepEqual(ours(), { "fedo-claim-d": [claim] }, "the reader opened the result: drawn");
    m.update(whole.id, st(whole.a, r(whole.id)));
    assert.deepEqual(ours(), {}, "closed again: gone");
    // about two thirds of its block
    const most = post(`${claim} The council said no more.`);
    assert.ok(fold(claim).length / fold(`${claim} The council said no more.`).length >= SENTENCE_SHARE);
    m.update(most.id, st(most.a, r(most.id)));
    assert.deepEqual(ours(), {});
    // a part of a longer text block: also not drawn at rest (it was, before: one wavy line on posts where nothing was found)
    const part = post(`${claim} The council did not comment on the numbers when it was asked about them on Monday morning.`);
    assert.ok(fold(claim).length / fold(part.text.textContent!).length < SENTENCE_SHARE);
    m.update(part.id, st(part.a, r(part.id)));
    assert.deepEqual(ours(), {});
    m.update(part.id, st(part.a, r(part.id), { open: true }));
    assert.deepEqual(ours(), { "fedo-claim-d": [claim] });
    m.update(part.id, st(part.a, r(part.id)));
    // a claim PHRASE (a cue like "Studies show") of a technique at the threshold is drawn at rest; the sentence around it is not
    m.clear();
    const cue = post("Studies show crime rose by 40 %.");
    m.update(cue.id, st(cue.a, res(cue.id, { signals: [sig("factual_claim", 0.7, { spans: [span("Studies show")] })], claims: [{ id: `${cue.id}#1`, text: "Studies show crime rose by 40 %.", score: 0.8 }] })));
    assert.deepEqual(ours(), { "fedo-claim-d": ["Studies show"] });
  } finally { m.clear(); }
});

test("9b a text root that keeps changing is left alone after three re-matches (no endless walk); the item's other root keeps its mark; a new result tries again", () => {
  const realTimeout = g.setTimeout;
  const timers: (() => void)[] = [];
  g.setTimeout = ((cb: () => void) => { timers.push(cb); return timers.length; }) as unknown as typeof setTimeout;
  try {
    const id = "web:a503";
    const head = document.createElement("header");
    head.setAttribute("data-fedo-id", id);
    head.innerHTML = `<h1 data-fedo-part="${id}">A shocking headline about the town that goes on for a good while longer</h1>`;
    const fig = document.createElement("figure");
    fig.setAttribute("data-fedo-part", id);
    fig.innerHTML = `<figcaption>They are destroying our country with this plan, the caption under the live player says here.</figcaption><span class="clock">0:01</span>`;
    document.body.appendChild(head);
    document.body.appendChild(fig);
    const signals = [sig("sensationalism", 0.9, { spans: [span("shocking", { field: "title" })] }), sig("fear_framing", 0.85, { spans: [span("destroying our country")] })];
    const m = marker();
    const from = observers.length;
    m.update(id, st(head as unknown as HTMLElement, res(id, { signals })));
    assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country", "shocking"] });
    const onFig = () => observers.slice(from).filter((o) => o.on && o.target === (fig as unknown as Element));
    assert.equal(onFig().length, 1);
    const walks = markStats.walks;
    const clock = fig.querySelector(".clock")!.firstChild as unknown as Text;
    // the player's clock ticks: the figure's subtree changes again and again
    for (let i = 2; i <= 5; i++) {
      clock.data = `0:0${i}`;
      const live = onFig()[0] ?? observers.slice(from).filter((o) => o.target === (fig as unknown as Element)).at(-1)!;
      live.cb();
      while (timers.length) timers.shift()!();
    }
    assert.ok(markStats.walks - walks <= 3, `at most three re-matches, then quiet (walks +${markStats.walks - walks})`);
    assert.equal(onFig().length, 0, "the noisy root is not observed any more");
    assert.deepEqual(ours(), { "fedo-w-d": ["shocking"] }, "no mark in the noisy root; the headline keeps its mark");
    // nothing more happens however often the page changes that root
    const after = markStats.walks;
    for (const o of observers.slice(from)) if (o.target === (fig as unknown as Element)) o.cb();
    assert.equal(timers.length, 0);
    assert.equal(markStats.walks, after);
    // a changed result (a new plan) gives the root another try
    m.update(id, st(head as unknown as HTMLElement, res(id, { signals: [...signals, sig("personal_attack", 0.8, { spans: [span("this plan")] })] })));
    assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country", "shocking", "this plan"] });
    assert.equal(onFig().length, 1);
    m.clear();
    head.remove();
    fig.remove();
  } finally { g.setTimeout = realTimeout; }
});

// ── 11 ───────────────────────────────────────────────────────────────────────────────────────────────
test("11 drop(id) and clear() leave no range of ours behind; highlights of the page itself are never touched; clear() of the registry is never called", () => {
  const pageOwn = new (g.Highlight as new () => FakeHighlight)();
  pageOwn.add({ page: true });
  registry.set("page-own", pageOwn);
  const m = marker();
  const one = post(LONG), two = post(LONG);
  m.update(one.id, st(one.a, fear(one.id)));
  m.update(two.id, st(two.a, fear(two.id)));
  assert.equal(registry.get("fedo-w-d")!.size, 2);
  m.focus(one.id, "fear_framing");
  assert.equal(registry.get("fedo-active-d")!.size, 1);
  m.drop(one.id);
  assert.equal(registry.get("fedo-w-d")!.size, 1);
  assert.equal(registry.has("fedo-active-d"), false, "the active mark of a dropped post goes with it");
  m.drop("x:never");
  m.clear();
  assert.deepEqual(ours(), {});
  assert.deepEqual([...registry.keys()], ["page-own"]);
  assert.equal(registry.get("page-own")!.size, 1);
  assert.equal(cleared, 0);
  registry.delete("page-own");
});

test("focus(): the clicked technique's words get the active highlight on top; a technique that was not drawn is drawn thin first; undefined clears", () => {
  const m = marker();
  const { id, a } = post("This shocking, disgusting, outrageous, horrifying and insane plan was presented to the council on Monday morning by the two new members of the committee for roads and bridges.");
  const keys = ["fear_framing", "anger_framing", "personal_attack", "sensationalism"] as const;
  const words = ["shocking", "disgusting", "outrageous", "horrifying"];
  const r = res(id, { signals: [...keys.map((k, i) => sig(k, 0.9 - i * 0.05, { spans: [span(words[i]!)] })), sig("us_vs_them", 0.6, { evidence: "insane plan" })] });
  m.update(id, st(a, r));
  assert.deepEqual(ours(), { "fedo-w-d": ["disgusting", "outrageous", "shocking"] });
  const first = m.focus(id, "anger_framing");
  assert.equal(String(first), "disgusting");
  assert.deepEqual(ours()["fedo-active-d"], ["disgusting"]);
  assert.equal(registry.get("fedo-active-d")!.priority, 3);
  // a technique the budget left out: drawn for the click
  assert.equal(String(m.focus(id, "sensationalism")), "horrifying");
  assert.deepEqual(ours(), { "fedo-w-d": ["disgusting", "horrifying", "outrageous", "shocking"], "fedo-active-d": ["horrifying"] });
  // old evidence: the thin line, then the active one
  assert.equal(String(m.focus(id, "us_vs_them")), "insane plan");
  assert.deepEqual(ours(), { "fedo-w-d": ["disgusting", "outrageous", "shocking"], "fedo-w-thin-d": ["insane plan"], "fedo-active-d": ["insane plan"] });
  assert.equal(m.focus(id, undefined), undefined);
  assert.deepEqual(ours(), { "fedo-w-d": ["disgusting", "outrageous", "shocking"] });
  assert.equal(m.focus(id, "conspiracy_framing"), undefined, "nothing to point at");
  assert.equal(m.focus("x:unknown", "fear_framing"), undefined);
  assert.deepEqual(ours(), { "fedo-w-d": ["disgusting", "outrageous", "shocking"] });
  m.clear();
});

test("a news article: the parts outside the anchor are the text roots; at most two marks per paragraph; a new element for the same id is matched again", () => {
  const m = marker();
  const id = "web:a77";
  const head = document.createElement("header");
  head.setAttribute("data-fedo-id", id);
  head.innerHTML = `<h1 data-fedo-part="${id}">A shocking headline about the town</h1>`;
  const body = document.createElement("div");
  body.innerHTML = `<p data-fedo-part="${id}">They are destroying our country with this insane and outrageous plan, the speaker told the crowd on the market square on Saturday.</p>` +
    `<p data-fedo-part="${id}">The mayor answered calmly and said the disgusting rumours were not true at all and that the numbers would be published.</p>` +
    `<p>Not part of the article: shocking, insane, disgusting.</p>`;
  document.body.appendChild(head);
  document.body.appendChild(body);
  const r = res(id, { signals: [
    sig("sensationalism", 0.9, { spans: [span("shocking", { field: "title" })] }),
    sig("fear_framing", 0.85, { spans: [span("destroying our country")] }),
    sig("personal_attack", 0.8, { spans: [span("insane"), span("outrageous"), span("disgusting")] }),
  ] });
  m.update(id, st(head as unknown as HTMLElement, r));
  assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country", "disgusting", "insane", "shocking"] }, "“outrageous” would be the third mark of its paragraph");
  const fresh = document.createElement("header");
  fresh.setAttribute("data-fedo-id", id);
  fresh.innerHTML = head.innerHTML;
  head.remove();
  document.body.insertBefore(fresh, body);
  const walks = markStats.walks;
  m.update(id, st(fresh as unknown as HTMLElement, r));
  assert.equal(markStats.walks, walks + 1);
  assert.equal(registry.get("fedo-w-d")!.size, 4);
  m.clear();
  fresh.remove();
  body.remove();
});

test("an article with an on-screen observer: only paragraphs on screen hold ranges; they stay when the headline (the anchor) scrolls away", () => {
  interface Seen { target: Element; isIntersecting: boolean }
  const made: { cb: (list: Seen[]) => void; targets: Set<Element> }[] = [];
  g.IntersectionObserver = class {
    private me: { cb: (list: Seen[]) => void; targets: Set<Element> };
    constructor(cb: (list: Seen[]) => void) { this.me = { cb, targets: new Set() }; made.push(this.me); }
    observe(el: Element) { this.me.targets.add(el); }
    unobserve(el: Element) { this.me.targets.delete(el); }
    disconnect() { this.me.targets.clear(); }
  };
  try {
    const m = marker();
    const id = "web:a78";
    const head = document.createElement("header");
    head.setAttribute("data-fedo-id", id);
    head.innerHTML = `<h1 data-fedo-part="${id}">A shocking headline about the town</h1>`;
    const body = document.createElement("div");
    body.innerHTML = `<p data-fedo-part="${id}">They are destroying our country with this plan, the speaker told the crowd on the market square on Saturday.</p>` +
      `<p data-fedo-part="${id}">The mayor answered calmly and said the disgusting rumours were not true at all and that the numbers would be published.</p>`;
    document.body.appendChild(head);
    document.body.appendChild(body);
    const [h1, p1, p2] = [head.querySelector("h1")!, ...body.querySelectorAll("p")] as unknown as [Element, Element, Element];
    const r = res(id, { signals: [
      sig("sensationalism", 0.9, { spans: [span("shocking", { field: "title" })] }),
      sig("fear_framing", 0.85, { spans: [span("destroying our country")] }),
      sig("personal_attack", 0.8, { spans: [span("disgusting")] }),
    ] });
    const anchor = head as unknown as HTMLElement;
    m.update(id, st(anchor, r));
    assert.equal(made.length, 1, "ONE observer for all text roots");
    assert.deepEqual([...made[0]!.targets], [h1, p1, p2]);
    assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country", "disgusting", "shocking"] }, "before the observer has reported, a root counts like its post");
    const walks = markStats.walks;
    made[0]!.cb([{ target: h1, isIntersecting: true }, { target: p1, isIntersecting: true }, { target: p2, isIntersecting: false }]);
    assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country", "shocking"] });
    // the reader scrolls down: the headline leaves, the second paragraph comes
    m.update(id, st(anchor, r, { onScreen: false }));
    assert.deepEqual(ours(), { "fedo-w-d": ["destroying our country"] }, "the paragraph on screen keeps its mark");
    made[0]!.cb([{ target: h1, isIntersecting: false }, { target: p1, isIntersecting: false }, { target: p2, isIntersecting: true }]);
    assert.deepEqual(ours(), { "fedo-w-d": ["disgusting"] });
    made[0]!.cb([{ target: p2, isIntersecting: false }]);
    assert.deepEqual(ours(), {});
    assert.equal(markStats.walks, walks, "scrolling never walks the text again");
    m.drop(id);
    assert.equal(made[0]!.targets.size, 0, "nothing stays observed");
    head.remove();
    body.remove();
  } finally { delete g.IntersectionObserver; }
});

// ── 12 ───────────────────────────────────────────────────────────────────────────────────────────────
test("12 legendHtml (re-exported): the three German names and the sentence; self-contained", () => {
  const html = legendHtml("de", false, false);
  for (const s of ["Aufgeladene Wortwahl", "Behauptung zum Prüfen", "Werbung oder Köder", "Markierungen zeigen Formulierungen, nicht ob etwas stimmt."]) assert.ok(html.includes(s), s);
  assert.ok(!/<script|class=/i.test(html));
});
