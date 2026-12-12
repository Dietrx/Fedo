/**
 * The hover tip of a mark (ui/tip.ts): where the element lives and how it is placed (layer coordinates, never `position: fixed`),
 * what it says, and when the page gets listeners at all (only while a mark is registered).
 *   node --import tsx --test ui/test/tip.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisResult } from "@contracts";
import { DEFAULT_FEATURES } from "@contracts";
import { installDom } from "./dom-env";

const { document } = installDom();
const g = globalThis as Record<string, unknown>;
g.requestAnimationFrame = ((cb: () => void) => { cb(); return 0; }) as unknown as typeof requestAnimationFrame;

// every listener the page's document gets, by type
type Listener = (ev: unknown) => void;
const listeners = new Map<string, Set<Listener>>();
let added = 0;
{
  const doc = document as unknown as { addEventListener: (t: string, l: Listener, o?: unknown) => void; removeEventListener: (t: string, l: Listener, o?: unknown) => void };
  const realAdd = doc.addEventListener.bind(doc), realRemove = doc.removeEventListener.bind(doc);
  doc.addEventListener = (type, l, o) => {
    added++;
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type)!.add(l);
    if (type === "pointermove") assert.deepEqual(o, { passive: true }, "the pointer listener is passive");
    if (type === "pointerdown") assert.deepEqual(o, { passive: true, capture: true }, "the press listener is passive");
    realAdd(type, l, o);
  };
  doc.removeEventListener = (type, l, o) => { listeners.get(type)?.delete(l); realRemove(type, l, o); };
}
const count = (type: string) => listeners.get(type)?.size ?? 0;
/** the five listeners of the hover; the layer has scroll and keydown listeners of its own on the same document, so counts are compared with a baseline */
const OURS = ["pointermove", "scroll", "keydown", "pointerout", "pointerdown"];
const ourCounts = () => OURS.map(count);
const fire = (type: string, ev: unknown) => { for (const l of [...(listeners.get(type) ?? [])]) l(ev); };

const { getLayer } = await import("../layer");
const { TIP_DWELL_MS, createHover, createTip, tipHtml } = await import("../tip");
type Placed = Parameters<ReturnType<typeof createHover>["set"]>[0][number];
type Block = Parameters<typeof tipHtml>[0][number];

const layerHost = () => getLayer().host as unknown as HTMLElement & { getBoundingClientRect: () => unknown };
const tipHosts = () => [...document.querySelectorAll("fedo-tip")] as unknown as HTMLElement[];
const styleOf = (el: Element) => el.getAttribute("style") ?? "";
const px = (el: Element, prop: "left" | "top") => Number(new RegExp(`(?:^|;)${prop}:(-?[\\d.]+)px`).exec(styleOf(el))?.[1]);
const inner = (el: Element) => (el as HTMLElement).shadowRoot!.querySelector(".tip")!.innerHTML;
const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
const sized = (el: Element, w: number, h: number) => { (el as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => rect(0, 0, w, h); };

test("the tip is ONE host inside <fedo-layer>: position absolute (never fixed), pointer-events none, hidden until shown", () => {
  const tip = createTip();
  const hosts = tipHosts();
  assert.equal(hosts.length, 1);
  const host = hosts[0]!;
  assert.equal(host.parentNode, getLayer().host, "a child of the layer host");
  assert.equal(getLayer().host.parentNode, document.documentElement);
  assert.equal(host.closest("[data-fedo-id]"), null, "outside every post");
  const style = styleOf(host);
  assert.match(style, /position:absolute!important/);
  assert.match(style, /pointer-events:none!important/);
  assert.match(style, /display:none!important/);
  assert.ok(!/fixed/.test(style));
  assert.equal(host.getAttribute("aria-hidden"), "true");
  assert.ok(host.shadowRoot!.querySelector("style")!.textContent!.includes(':host([data-theme="dark"])'), "the theme tokens of our other hosts");
  tip.show(rect(100, 300, 60, 18), "<div class='b'>x</div>");
  assert.match(styleOf(host), /position:absolute!important/);
  assert.match(styleOf(host), /pointer-events:none!important/);
  assert.match(styleOf(host), /display:block!important/);
  assert.ok(!/fixed/.test(styleOf(host)));
  assert.ok(!/visibility/.test(styleOf(host)), "the measuring pass is over");
  assert.equal(host.getAttribute("data-theme"), "dark", "no other host in the layer: the reader's default follows the page (dark in this test DOM)");
  tip.hide();
  assert.match(styleOf(host), /display:none!important/);
  assert.equal(inner(host), "", "hide() removes the content");
  tip.destroy();
  assert.equal(tipHosts().length, 0, "destroy() removes the host");
  assert.doesNotThrow(() => { tip.show(rect(0, 0, 1, 1), "x"); tip.hide(); tip.destroy(); });
  assert.equal(tipHosts().length, 0);
});

test("position: layer coordinates, not the viewport's: on a page scrolled three screens down the tip sits at about 2700, not 300", () => {
  const lh = layerHost();
  const realRect = lh.getBoundingClientRect;
  lh.getBoundingClientRect = () => rect(0, -2400, 0, 0);
  (g.window as { innerWidth?: number; innerHeight?: number }).innerWidth = 1000;
  (g.window as { innerWidth?: number; innerHeight?: number }).innerHeight = 800;
  const tip = createTip();
  const host = tipHosts()[0]!;
  sized(host, 240, 80);
  try {
    tip.show(rect(100, 300, 60, 18), "<div class='b'>x</div>");
    assert.equal(px(host, "top"), 300 + 2400 - 80 - 6, "above the marked line: the line's top in layer coordinates, minus the tip's height and a gap");
    assert.equal(px(host, "left"), 100);
    // no room above (the line is at the top of the window): below it
    tip.show(rect(100, 20, 60, 18), "<div class='b'>x</div>");
    assert.equal(px(host, "top"), 20 + 18 + 2400 + 6);
    // near the right edge: kept inside the window
    tip.show(rect(950, 300, 40, 18), "<div class='b'>x</div>");
    assert.equal(px(host, "left"), 1000 - 240 - 4);
    // a page whose <html> is shifted (the layer's origin is not the window's): still the same place on screen
    lh.getBoundingClientRect = () => rect(30, -2400, 0, 0);
    tip.show(rect(100, 300, 60, 18), "<div class='b'>x</div>");
    assert.equal(px(host, "left"), 70);
    tip.show(rect(2, 300, 60, 18), "<div class='b'>x</div>");
    assert.equal(px(host, "left"), -30 + 4, "never left of the window");
  } finally {
    lh.getBoundingClientRect = realRect;
    delete (g.window as { innerWidth?: number }).innerWidth;
    delete (g.window as { innerHeight?: number }).innerHeight;
    tip.destroy();
  }
});

test("the page removed the layer: one sync, one more try; the tip takes the theme of the other hosts in the layer", () => {
  const layer = getLayer();
  const tip = createTip({ colorBlind: () => true });
  const host = tipHosts()[0]!;
  const sibling = document.createElement("fedo-overlay");
  sibling.setAttribute("data-theme", "light-cb");
  layer.host.appendChild(sibling);
  tip.show(rect(10, 300, 60, 18), "<div class='b'>x</div>");
  assert.equal(host.getAttribute("data-theme"), "light-cb");
  sibling.remove();
  tip.show(rect(10, 300, 60, 18), "<div class='b'>x</div>");
  assert.equal(host.getAttribute("data-theme"), "dark-cb");
  tip.hide();
  // the layer puts its host back with a sync while it holds a box (requestAnimationFrame runs at once in this test); the tip then shows
  const target = document.createElement("article");
  document.body.appendChild(target);
  const box = document.createElement("fedo-overlay");
  layer.put("x:tip|tab", box as unknown as HTMLElement, { kind: "tab", target: target as unknown as HTMLElement, owner: "x:tip" });
  layer.host.remove();
  assert.equal(layer.host.parentNode, null);
  let syncs = 0;
  const realSync = layer.sync;
  (layer as { sync: () => void }).sync = () => { syncs++; realSync(); };
  try {
    tip.show(rect(10, 300, 60, 18), "<div class='b'>x</div>");
    assert.equal(syncs, 1, "ONE sync, then one more try");
    assert.equal(layer.host.parentNode, document.documentElement);
    assert.equal(host.parentNode, layer.host, "the same tip element, still in the layer");
    assert.match(styleOf(host), /display:block!important/);
    // changed by the round-2 integrator: a layer WITHOUT a box (layouts hud, buddy, focus) puts its host back with a sync too,
    // so the tip also comes back there (before, the sync returned early and the tip stayed away until some box was put)
    tip.hide();
    layer.drop("x:tip|tab");
    layer.host.remove();
    tip.show(rect(10, 300, 60, 18), "<div class='b'>x</div>");
    assert.equal(syncs, 2);
    assert.equal(layer.host.parentNode, document.documentElement, "the empty layer is back in the page");
    assert.match(styleOf(host), /display:block!important/);
    // a layer that stays away (its sync cannot put the host back): no tip, no loop, no error
    tip.hide();
    layer.host.remove();
    (layer as { sync: () => void }).sync = () => { syncs++; };
    tip.show(rect(10, 300, 60, 18), "<div class='b'>x</div>");
    assert.equal(syncs, 3, "ONE sync, one more try, then it gives up");
    assert.match(styleOf(host), /display:none!important/);
  } finally {
    (layer as { sync: () => void }).sync = realSync;
    document.documentElement.appendChild(layer.host);
    target.remove();
    tip.destroy();
  }
});

test("tipHtml: kind · technique, what it does, the note; every text escaped", () => {
  const o = { lang: "en" as const, factCheck: true };
  const one = tipHtml([{ kind: "wording", key: "fear_framing", provider: "rules" }], o);
  assert.ok(one.includes("Loaded wording · "), one);
  assert.ok(one.includes("A pattern match on the wording. It can be wrong."));
  assert.ok(!one.includes("An AI model"));
  assert.ok(!one.includes("whole sentence"));
  assert.equal((one.match(/class="b"/g) ?? []).length, 1);
  assert.equal((one.match(/class="fx"/g) ?? []).length, 1, "the effect line of the technique");
  // escaped
  const evil = tipHtml([{ kind: "advert", provider: "rules", label: `<img src=x onerror="alert(1)">` }], o);
  assert.ok(!evil.includes("<img"), evil);
  assert.ok(evil.includes("&#60;img src=x onerror=&#34;alert(1)&#34;&#62;"));
  // a model's passage: its own note; the thin line says that a whole sentence was rated
  const model = tipHtml([{ kind: "wording", key: "fear_framing", provider: "model", thin: true }], o);
  assert.ok(model.includes("An AI model&#39;s estimate for this passage. It can be wrong."));
  assert.ok(!model.includes("A pattern match"));
  assert.ok(model.includes("The whole sentence was rated; the exact words are not known."));
  // a weak signal
  assert.ok(tipHtml([{ kind: "wording", key: "fear_framing", provider: "rules", thin: true, weak: true }], o).includes("Only a weak signal · Loaded wording · "));
  // advertising: the notice's name when there is one
  assert.ok(tipHtml([{ kind: "advert", provider: "rules", label: "Hidden advertising" }], o).includes("Advertising or bait · Hidden advertising"));
  assert.ok(tipHtml([{ kind: "advert", key: "engagement_bait", provider: "rules" }], o).includes("Advertising or bait · "));
  // German
  const de = tipHtml([{ kind: "claim", provider: "rules" }], { lang: "de", factCheck: true });
  for (const s of ["Behauptung zum Prüfen", "Sagt etwas, das sich prüfen lässt.", "Den Faktencheck startest du über den Knopf am unteren Rand des Posts.", "Ein Mustertreffer bei der Wortwahl. Kann falsch sein."]) assert.ok(de.includes(s), s);
});

test("tipHtml: the claim: the fact-check line only with fact-checks on; the “number without a source” line only when such a cue is inside the sentence", () => {
  const claim: Block = { kind: "claim", provider: "rules" };
  const on = tipHtml([claim], { lang: "en", factCheck: true });
  assert.ok(on.includes("Claim to check"));
  assert.ok(on.includes("States something that can be checked."));
  assert.ok(on.includes("Start the fact-check with the button at the bottom edge of the post."));
  const off = tipHtml([claim], { lang: "en", factCheck: false });
  assert.ok(!off.includes("Start the fact-check"));
  const cue = tipHtml([{ ...claim, cue: true }], { lang: "en", factCheck: false });
  assert.ok(!cue.includes("States something that can be checked."));
  assert.equal((cue.match(/class="fx"/g) ?? []).length, 1);
  // a wording mark inside a claim sentence: two blocks, wording first
  const two = tipHtml([{ kind: "wording", key: "personal_attack", provider: "rules" }, claim, { kind: "advert", provider: "rules" }], { lang: "en", factCheck: true });
  assert.equal((two.match(/class="b"/g) ?? []).length, 2, "never more than two");
  assert.ok(two.indexOf('data-kind="wording"') >= 0 && two.indexOf('data-kind="wording"') < two.indexOf('data-kind="claim"'));
  for (const html of [on, off, cue, two]) assert.ok(!/\d\s?%/.test(html), "no percentage");
});

test("hover: no listener on the page while no mark is registered; one passive pointermove while there is one; the tip after the dwell on the same mark", () => {
  const realTimeout = g.setTimeout, realClear = g.clearTimeout;
  const timers = new Map<number, { cb: () => void; ms: number }>();
  let nextTimer = 0;
  g.setTimeout = ((cb: () => void, ms: number) => { timers.set(++nextTimer, { cb, ms }); return nextTimer; }) as unknown as typeof setTimeout;
  g.clearTimeout = ((id: number) => { timers.delete(id); }) as unknown as typeof clearTimeout;
  // the layer has timers of its own on this document (its "once more after a key" sync): only the tip's clock counts here
  const dwell = () => [...timers].filter(([, t]) => t.ms === TIP_DWELL_MS);
  const run = () => { const [id, t] = dwell()[0]!; timers.delete(id); t.cb(); };
  try {
    // a post with a marked text block
    const post = document.createElement("article");
    post.setAttribute("data-fedo-id", "x:9");
    post.innerHTML = `<div class="text" data-fedo-part="x:9"><span class="t">They are destroying this terrible city, studies show.</span></div><div class="pic"></div>`;
    document.body.appendChild(post);
    const root = post.querySelector(".text") as unknown as HTMLElement;
    const onText = post.querySelector(".t");
    (root as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => rect(0, 100, 300, 40);
    let words = "terrible city";
    const range = (text: () => string, ...lines: DOMRect[]) => ({ toString: text, getClientRects: () => lines }) as unknown as Range;
    const wording: Placed = { owner: "x:9", kind: "wording", thin: false, key: "personal_attack", quote: "terrible city", provider: "rules", root, ranges: [range(() => words, rect(100, 100, 80, 20))] };
    const claim: Placed = { owner: "x:9", kind: "claim", thin: false, quote: "They are destroying this terrible city, studies show.", provider: "rules", root, ranges: [range(() => "They are destroying this terrible city, studies show.", rect(0, 100, 300, 20), rect(0, 120, 120, 20))] };

    const idle = ourCounts();
    const shown: { at: DOMRect; html: string }[] = [];
    let hidden = 0, made = 0, destroyed = 0;
    const asked: [Placed, Placed | undefined][] = [];
    const before = added;
    const hover = createHover({
      html: (first, second) => { asked.push([first, second]); return `tip:${first.kind}${second ? `+${second.kind}` : ""}`; },
      tip: () => { made++; return { show: (at, html) => { shown.push({ at, html }); }, hide: () => { hidden++; }, destroy: () => { destroyed++; } }; },
    });
    assert.equal(added, before, "creating the hover touches nothing");
    hover.set([]);
    assert.equal(added, before, "no mark registered: no listener");
    assert.equal(count("pointermove"), 0);

    const taps = ["click", "mousedown", "mouseup", "pointerup", "touchstart", "touchend"];
    const tapsBefore = taps.map(count);
    hover.set([claim, wording]);
    assert.equal(count("pointermove"), 1);
    assert.deepEqual(taps.map(count), tapsBefore, "never a click or touch listener of ours on the page (pointerdown only hides the tip, passive)");
    assert.equal(added - before, 5, "pointermove, scroll, keydown, pointerout, pointerdown");
    const after = added;
    hover.set([claim, wording]);
    hover.set([wording, claim]);
    assert.equal(added, after, "still ONE listener set");
    assert.equal(count("pointermove"), 1);

    // the pointer rests on the wording mark (which lies inside the claim sentence)
    fire("pointermove", { clientX: 120, clientY: 110, target: onText });
    assert.equal(shown.length, 0, "not at once");
    assert.equal(TIP_DWELL_MS, 600);
    assert.equal(dwell().length, 1);
    fire("pointermove", { clientX: 125, clientY: 112, target: onText });
    assert.equal(dwell().length, 1, "the same mark: the clock keeps running");
    run();
    assert.equal(made, 1, "the tip element is made when the first tip is due");
    assert.deepEqual(shown.map((s) => s.html), ["tip:wording+claim"]);
    assert.deepEqual(asked[0], [wording, claim]);
    assert.deepEqual(shown[0]!.at, rect(100, 100, 80, 20), "placed at the line rectangle under the pointer");

    // the pointer moves on to the claim's second line: the first tip goes, a new clock starts
    fire("pointermove", { clientX: 50, clientY: 130, target: onText });
    assert.equal(hidden, 1);
    run();
    assert.deepEqual(shown.map((s) => s.html), ["tip:wording+claim", "tip:claim"]);
    assert.deepEqual(shown[1]!.at, rect(0, 120, 120, 20));

    // scroll hides it; Escape hides it; other keys do not
    fire("scroll", {});
    assert.equal(hidden, 2);
    fire("pointermove", { clientX: 50, clientY: 130, target: onText });
    run();
    assert.equal(shown.length, 3);
    fire("keydown", { key: "a" });
    assert.equal(hidden, 2);
    fire("keydown", { key: "Escape" });
    assert.equal(hidden, 3);

    // the pointer leaves the mark before the dwell is over: no tip
    fire("pointermove", { clientX: 120, clientY: 110, target: onText });
    fire("pointermove", { clientX: 290, clientY: 135, target: onText });
    assert.equal(dwell().length, 0);
    assert.equal(shown.length, 3);
    // on the picture, not on the text block: nothing, even inside a mark's rectangle
    fire("pointermove", { clientX: 120, clientY: 110, target: post.querySelector(".pic") });
    assert.equal(dwell().length, 0);

    // the words changed under the pointer: verified again before showing → no tip
    fire("pointermove", { clientX: 120, clientY: 110, target: onText });
    words = "wonderful city";
    run();
    assert.equal(shown.length, 3, "a tip never describes words that changed");
    words = "terrible city";

    // the mark's ranges are removed while its tip shows → hidden
    fire("pointermove", { clientX: 50, clientY: 130, target: onText });
    run();
    assert.equal(shown.length, 4);
    hover.set([wording]);
    assert.equal(hidden, 4);

    // no mark left: the listeners are gone
    hover.set([]);
    assert.deepEqual(ourCounts(), idle);
    hover.set([wording]);
    assert.deepEqual(ourCounts(), idle.map((c) => c + 1));
    hover.destroy();
    assert.deepEqual(ourCounts(), idle);
    assert.equal(destroyed, 1);
    post.remove();
  } finally {
    g.setTimeout = realTimeout;
    g.clearTimeout = realClear;
  }
});

test("hover: no tip before 600 ms of rest on a mark, one after; a press before or while it shows, or a drag with a button held, gives none", () => {
  const realTimeout = g.setTimeout, realClear = g.clearTimeout;
  // a clock that only moves when the test says so; only the tip's own timers (the dwell) are run by it
  let now = 0;
  const timers = new Map<number, { cb: () => void; at: number; ms: number }>();
  let nextTimer = 0;
  g.setTimeout = ((cb: () => void, ms: number) => { timers.set(++nextTimer, { cb, at: now + ms, ms }); return nextTimer; }) as unknown as typeof setTimeout;
  g.clearTimeout = ((id: number) => { timers.delete(id); }) as unknown as typeof clearTimeout;
  const advance = (ms: number) => {
    now += ms;
    for (const [id, t] of [...timers]) if (t.ms === TIP_DWELL_MS && t.at <= now) { timers.delete(id); t.cb(); }
  };
  try {
    const post = document.createElement("article");
    post.setAttribute("data-fedo-id", "x:11");
    post.innerHTML = `<div class="text" data-fedo-part="x:11"><span class="t">They are destroying this terrible city.</span></div>`;
    document.body.appendChild(post);
    const root = post.querySelector(".text") as unknown as HTMLElement;
    const onText = post.querySelector(".t");
    (root as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => rect(0, 100, 300, 40);
    const range = { toString: () => "terrible city", getClientRects: () => [rect(100, 100, 80, 20)] } as unknown as Range;
    const wording: Placed = { owner: "x:11", kind: "wording", thin: false, key: "personal_attack", quote: "terrible city", provider: "rules", root, ranges: [range] };
    let shown = 0, hidden = 0;
    const hover = createHover({
      html: () => "tip",
      tip: () => ({ show: () => { shown++; }, hide: () => { hidden++; }, destroy: () => {} }),
    });
    hover.set([wording]);
    const rest = () => fire("pointermove", { clientX: 120, clientY: 110, target: onText, buttons: 0 });

    // rests on the mark: nothing at 599 ms, the tip at 600 ms
    rest();
    advance(599);
    assert.equal(shown, 0, "not before 600 ms");
    advance(1);
    assert.equal(shown, 1, "after 600 ms");

    // a press while the tip shows hides it (the reader starts a click or a selection)
    fire("pointerdown", { clientX: 120, clientY: 110, target: onText });
    assert.equal(hidden, 1);
    // dragging across the mark with the button held: no tip, however long
    fire("pointermove", { clientX: 125, clientY: 110, target: onText, buttons: 1 });
    advance(2000);
    assert.equal(shown, 1, "no tip during the drag");
    // the button is up again and the pointer rests: the tip comes back after the dwell
    rest();
    advance(600);
    assert.equal(shown, 2);

    // a press before the dwell is over cancels it
    fire("pointermove", { clientX: 290, clientY: 135, target: onText, buttons: 0 }); // off the mark
    rest();
    advance(300);
    fire("pointerdown", { clientX: 120, clientY: 110, target: onText });
    advance(1000);
    assert.equal(shown, 2, "the press cancelled the tip that was due");

    hover.destroy();
    post.remove();
  } finally {
    g.setTimeout = realTimeout;
    g.clearTimeout = realClear;
  }
});

test("through the marker: listeners come with the first registered mark and go with the last", async () => {
  const registry = new Map<string, Set<unknown> & { priority?: number }>();
  g.CSS = { highlights: registry };
  g.Highlight = class extends Set<unknown> { priority = 0; };
  const doc = document as unknown as { createRange: unknown };
  const realRange = doc.createRange;
  doc.createRange = () => {
    const r = { a: null as Text | null, s: 0, e: 0, setStart(n: Text, o: number) { r.a = n; r.s = o; }, setEnd(_n: Text, o: number) { r.e = o; }, toString: () => r.a!.data.slice(r.s, r.e) };
    return r;
  };
  try {
    const { createMarker } = await import("../marks");
    const m = createMarker({ lang: () => "en", minScore: () => 0.5, mode: () => "always", colorBlind: () => false, features: () => DEFAULT_FEATURES, cloud: () => false });
    const post = document.createElement("article");
    post.setAttribute("data-fedo-id", "x:10");
    post.innerHTML = `<div data-fedo-part="x:10">They are destroying our country, wake up people before it is too late for all of us here.</div>`;
    document.body.appendChild(post);
    const result: AnalysisResult = { itemId: "x:10", source: "local", latencyMs: 1, signals: [{ key: "fear_framing", score: 0.8, spans: [{ quote: "destroying our country", field: "text", precision: "phrase", provider: "rules" }] }] };
    const anchor = post as unknown as HTMLElement;
    const idle = ourCounts();
    assert.equal(count("pointermove"), 0);
    m.update("x:10", { anchor, result: undefined, onScreen: true, open: false, blocked: false });
    assert.equal(count("pointermove"), 0, "a pending post: nothing");
    m.update("x:10", { anchor, result, onScreen: true, open: false, blocked: false });
    assert.equal(registry.get("fedo-w-d")!.size, 1);
    assert.equal(count("pointermove"), 1);
    assert.equal(tipHosts().length, 0, "no tip element before a tip is due");
    m.update("x:10", { anchor, result, onScreen: false, open: false, blocked: false });
    assert.equal(count("pointermove"), 0, "nothing registered: nothing listens");
    m.update("x:10", { anchor, result, onScreen: true, open: false, blocked: false });
    assert.equal(count("pointermove"), 1);
    m.clear();
    assert.deepEqual(ourCounts(), idle);
    assert.equal(post.innerHTML, `<div data-fedo-part="x:10">They are destroying our country, wake up people before it is too late for all of us here.</div>`);
    post.remove();
  } finally {
    doc.createRange = realRange;
    delete g.CSS;
    delete g.Highlight;
  }
});
