/**
 * The panda buddy (ui/panda.ts) on its own: its CSS (every animation runs once, reduced motion stands still, no part takes a
 * click, no rule reaches the card, colours from the theme tokens), its markup (aria-hidden, nothing focusable, no image), the
 * pure rules (level -> pose, a covered post, the nod and its pause, the room above the card and its grid) and the controller on a
 * card's shadow root (linkedom: no layout, no observers) with a fake clock: the hold before a reaction, the nod, the looks after
 * scroll / resize / click.
 * Tests never assert on PANDA_ON itself: flipping the kill constant keeps this file green.
 * Assertions compare strings, numbers and booleans, never DOM nodes.
 *   node --max-old-space-size=768 --import tsx --test ui/test/panda.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AnalysisResult, OverlayState } from "@contracts";
import { installDom } from "./dom-env";

const { window, document } = installDom();
const g = globalThis as Record<string, unknown>;
const {
  PANDA, PANDA_CSS, PANDA_HTML, PANDA_ON, beatFor, createPanda, pandaHit, pandaLevel, pandaOn, pandaPatch, pandaPoints, pandaRoom, pandaView, poseOf,
} = await import("../panda");
const { DEFAULT_PREFS } = await import("../prefs");
const { TOP } = await import("../top-pill");

/** Frames run at once until the returned function puts dom-env's inert stub back. */
function frames(): () => void {
  const was = g.requestAnimationFrame;
  g.requestAnimationFrame = ((cb: () => void) => { cb(); return 0; }) as unknown as typeof requestAnimationFrame;
  return () => { g.requestAnimationFrame = was; };
}
/** A fake clock for createPanda's `now` and `wait`: run(ms) fires the due one-shot timers in time order. */
function clock() {
  let t = 0;
  const jobs: { at: number; fn: () => void; live: boolean }[] = [];
  return {
    now: () => t,
    wait: (fn: () => void, ms: number) => { const j = { at: t + ms, fn, live: true }; jobs.push(j); return () => { j.live = false; }; },
    run(ms: number) {
      const end = t + ms;
      for (;;) {
        const j = jobs.filter((x) => x.live && x.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!j) break;
        t = j.at;
        j.live = false;
        j.fn();
      }
      t = end;
    },
  };
}
/** A card host with its shadow root, as ui/index.ts makes it: its style, then the card. */
function card() {
  document.body.innerHTML = "";
  const host = document.createElement("fedo-hud") as unknown as HTMLElement;
  host.className = "hud";
  document.body.appendChild(host);
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style></style><div class="hud"><div class="top"></div></div>`;
  return { host, root };
}
/** A rectangle as getBoundingClientRect gives it. */
const rect = (left: number, top: number, right: number, bottom: number) => (): DOMRect =>
  ({ left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
const done = (level?: "none" | "low" | "medium" | "high"): AnalysisResult =>
  ({ itemId: "x:1", source: "local", latencyMs: 1, signals: [], ...(level ? { overall: { level, score: 0.5 } } : {}) });
const st = (level: "none" | "low" | "medium" | "high"): OverlayState => ({ status: "done", result: done(level) });
const edges = (b: { left: number; top: number; right: number; bottom: number }) => `${b.left},${b.top},${b.right},${b.bottom}`;

test("PANDA_CSS: every animation runs once and has its keyframes, none is endless; reduced motion stands still; no part takes a click; the head is cut at the card's edge", () => {
  assert.ok(!PANDA_CSS.includes("infinite"), "no endless animation");
  assert.ok(!PANDA_CSS.includes("animation-iteration-count"), "the count is always in the shorthand");
  const decls = [...PANDA_CSS.matchAll(/animation:\s*([^;}]+)/g)].map((m) => (m[1] ?? "").trim());
  const named = decls.filter((x) => !x.startsWith("none"));
  for (const x of named) assert.ok(x.replace(/\([^)]*\)/g, "").split(/\s+/).includes("1"), `runs once: ${x}`);
  const used = [...new Set(named.map((x) => x.split(/\s+/)[0] ?? ""))].sort();
  const defined = [...PANDA_CSS.matchAll(/@keyframes ([\w-]+)/g)].map((m) => m[1] ?? "").sort();
  assert.deepEqual(used, ["pb-blink", "pb-grab", "pb-look", "pb-nod", "pb-rise", "pb-shade"]);
  assert.deepEqual(defined, used, "every animation has its keyframes, and no keyframes are unused");
  assert.ok(PANDA_CSS.includes("@media (prefers-reduced-motion: reduce) { .pb *, .pb-peek::after { animation: none !important; transition: none !important; } }"), "reduced motion: the end pose, standing still");
  assert.ok(PANDA_CSS.includes(".pb * { pointer-events: none; }"), "no part takes a click");
  assert.match(PANDA_CSS, /\.pb \{ position: absolute; left: 20px; top: -42px; width: 68px; height: 51px; [^}]*pointer-events: none;/);
  assert.ok(PANDA_CSS.includes(".pb-peek { position: absolute; left: 0; top: 0; width: 68px; height: 42px; overflow: hidden; }"), "the head is cut at the card's top edge");
  assert.match(PANDA_CSS, /\.pb-paw \{ position: absolute; top: 37px; width: 16px; height: 14px; [^}]*transform: rotateX\(6deg\);/, "the paws: 5 px above the edge, tilted also at rest");
  assert.ok(PANDA_CSS.includes(".pb-paw-r { left: 52px; }"));
  assert.equal(PANDA.left + PANDA.width, 88, "the panda ends 88 px from the card's left edge");
});

test("PANDA_CSS touches only the panda: every selector starts at .pb (or the dark themes' :host([data-theme^=\"dark\"]) .pb), so no rule can size or move the card or its host", () => {
  const flat = PANDA_CSS
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "")
    .replace(/@media[^{]*\{/g, "");
  const selectors = [...flat.matchAll(/([^{}]+)\{[^}]*\}/g)].flatMap((m) => (m[1] ?? "").split(",").map((s) => s.trim())).filter(Boolean);
  assert.ok(selectors.length > 30, `found ${selectors.length} selectors`);
  for (const s of selectors) assert.ok(s.startsWith(".pb") || s.startsWith(':host([data-theme^="dark"]) .pb'), s);
});

test("PANDA_CSS colours: theme tokens of ui/theme.ts, one rule for the dark themes (colour-blind twin included), no hex colour, no category, live or clean colour", () => {
  assert.doesNotMatch(PANDA_CSS, /#[0-9a-f]{3,8}\b/i, "no hard-coded hex colour");
  assert.ok(PANDA_CSS.includes(".pb { --pb-fur: var(--surface); --pb-patch: var(--ink); --pb-line: var(--ink); --pb-pupil: var(--ink);"), "light and light-cb");
  assert.ok(PANDA_CSS.includes(':host([data-theme^="dark"]) .pb { --pb-fur: var(--ink); --pb-patch: var(--hairline); --pb-line: var(--ink-muted); --pb-pupil: var(--ground);'), "dark and dark-cb");
  assert.ok(PANDA_CSS.includes(".pb .pb-knuckle { fill: none; stroke: var(--pb-fur);"), "the knuckle arc in fur colour");
  assert.doesNotMatch(PANDA_CSS, /--cat-|--live|--clean/, "the panda says nothing by colour");
});

test("the file itself: no interval, no endless animation, nothing that cancels or keeps a page event; ONE place adds listeners and they are passive; type imports only (a leaf)", () => {
  const src = readFileSync(new URL("../panda.ts", import.meta.url), "utf8");
  for (const word of ["setInterval", "infinite", "preventDefault", "stopPropagation"]) assert.ok(!src.includes(word), word);
  assert.equal(src.match(/addEventListener\(/g)?.length, 1, "one place adds listeners");
  assert.ok(src.includes("const opts: AddEventListenerOptions = { capture, passive: true };"), "every listener is passive");
  const imports = [...src.matchAll(/^import .*$/gm)].map((m) => m[0]);
  assert.equal(imports.length, 3);
  for (const line of imports) assert.ok(line.startsWith("import type "), line);
});

test("PANDA_HTML: the head in its three wrappers, two paws with knuckle and toes, two eyes with lids and pupils, two cheeks; every SVG aria-hidden and not focusable; no image, link, button or outside reference", () => {
  const box = document.createElement("div");
  box.innerHTML = PANDA_HTML;
  assert.equal(box.querySelectorAll(".pb-peek > .pb-head > .pb-nod > .pb-tilt > svg.pb-svg").length, 1);
  assert.equal(box.querySelectorAll("svg.pb-paw").length, 2);
  assert.equal(box.querySelectorAll(".pb-paw-l").length + box.querySelectorAll(".pb-paw-r").length, 2);
  assert.equal(box.querySelectorAll(".pb-paw .pb-knuckle").length, 2);
  assert.equal(box.querySelectorAll(".pb-paw .pb-toes").length, 2);
  assert.equal(box.querySelectorAll(".pb-eye").length, 2);
  assert.equal(box.querySelectorAll(".pb-eye .pb-lid").length, 2);
  assert.equal(box.querySelectorAll(".pb-eye .pb-look .pb-pupil").length, 2);
  assert.equal(box.querySelectorAll(".pb-blush").length, 2);
  assert.equal(box.querySelectorAll(".pb-nose").length, 1);
  const svgs = [...box.querySelectorAll("svg")];
  assert.equal(svgs.length, 3);
  for (const s of svgs) {
    assert.equal(s.getAttribute("aria-hidden"), "true");
    assert.equal(s.getAttribute("focusable"), "false");
  }
  assert.doesNotMatch(PANDA_HTML, /<img|<image|<use\b|<a\b|<button|href|url\(|tabindex|<text\b/);
});

test("level and pose: no post -> idle, calm; analysing -> attentive; none and low -> calm; medium -> attentive; high -> wide eyes (alert); an error, a result without a level or a COVERED post -> none, calm", () => {
  assert.equal(pandaLevel(undefined), "idle");
  assert.equal(poseOf("idle"), "calm");
  assert.equal(pandaLevel({ status: "pending" }), "wait");
  assert.equal(poseOf("wait"), "attentive");
  assert.equal(pandaLevel({ status: "error", message: "offline" }), "none");
  assert.equal(pandaLevel({ status: "done", result: done() }), "none");
  for (const [level, pose] of [["none", "calm"], ["low", "calm"], ["medium", "attentive"], ["high", "alert"]] as const) {
    assert.equal(pandaLevel(st(level)), level);
    assert.equal(poseOf(level), pose, level);
  }
  assert.equal(JSON.stringify(pandaView("x:1", st("high"), true)), JSON.stringify({ id: "x:1", level: "high", open: true }));
  assert.equal(pandaView("x:1", st("high"), false, true).level, "none", "a covered post never shows its level");
});

test("the nod rule: never at the first look, after 'no post' or for the same post; once for another post; not again within 1.5 s", () => {
  const v = (id?: string) => ({ id, level: "none" as const, open: false });
  assert.equal(beatFor(undefined, v("a"), 0, undefined), false, "first look: the rise");
  assert.equal(beatFor(v(undefined), v("a"), 0, undefined), false, "after no post (the card was pinned before a post was in view)");
  assert.equal(beatFor(v("a"), v("a"), 0, undefined), false, "same post");
  assert.equal(beatFor(v("a"), v(undefined), 0, undefined), false, "no post in view");
  assert.equal(beatFor(v("a"), v("b"), 10_000, undefined), true, "another post");
  assert.equal(beatFor(v("b"), v("c"), 10_000 + PANDA.calmMs - 1, 10_000), false, "within the pause");
  assert.equal(beatFor(v("b"), v("c"), 10_000 + PANDA.calmMs, 10_000), true, "after the pause");
});

test("timing: the room is looked at with the pill's own delays; the nod's attribute outlives its longest animation (0.9 s) and is gone before the next nod may play; the hold is short", () => {
  assert.equal(PANDA.look.settle, TOP.settle);
  assert.equal(PANDA.look.resize, TOP.resizeMs);
  assert.equal(PANDA.look.recheck.join(","), TOP.recheck.join(","));
  assert.ok(PANDA.beatMs > 900 && PANDA.beatMs < PANDA.calmMs);
  assert.ok(PANDA.holdMs >= 300 && PANDA.holdMs <= 400);
});

test("pandaOn: off by default and when not stored; on only with the reader's switch, and never while PANDA_ON is false", () => {
  assert.equal(pandaOn(DEFAULT_PREFS), false);
  assert.equal(pandaOn({}), false);
  assert.equal(pandaOn({ pandaBuddy: false }), false);
  assert.equal(pandaOn({ pandaBuddy: true }), PANDA_ON);
  assert.equal("pandaBuddy" in DEFAULT_PREFS, false, "no default is written: not stored = off");
});

test("the room above the card: 20..88 px from its left edge and 42 px high, looked at in 5 x 4 points; a pill up to 248 px leaves room, a wider one does not; above the window's top or a page control at any point -> no room; any 16 px control in the box is found; a card not measured -> room", () => {
  const card = { left: 924, top: 46, right: 1264, bottom: 400 }; // 340 px wide at right 16 of a 1280 px window, under a pill at top 12
  assert.equal(edges(pandaPatch(card)), "944,4,1012,46");
  const pts = pandaPoints(pandaPatch(card));
  assert.equal(pts.length, 20);
  assert.equal([...new Set(pts.map(([x]) => x))].join(","), "946,962,978,994,1010");
  assert.equal(`${pts[0]!.join(",")}|${pts[pts.length - 1]!.join(",")}`, "946,6|1010,44");
  const free = () => false;
  assert.equal(pandaRoom({ card, hit: free }), true);
  assert.equal(pandaRoom({ card, pill: { left: 1016, top: 12, right: 1264, bottom: 40 }, hit: free }), true, "a 248 px pill");
  assert.equal(pandaRoom({ card, pill: { left: 1015, top: 12, right: 1264, bottom: 40 }, hit: free }), false, "249 px: closer than 4 px");
  assert.equal(pandaRoom({ card, pill: { left: 1004, top: 12, right: 1264, bottom: 40 }, hit: free }), false, "the widest pill (260 px)");
  assert.equal(pandaRoom({ card: { ...card, top: 41 }, hit: free }), false, "the head would leave the window");
  assert.equal(pandaRoom({ card: { ...card, top: 42 }, hit: free }), true);
  // a 16 x 16 px control anywhere in the box, including the spot the old five points missed (5..21 px in)
  for (const [l, t] of [[944, 4], [949, 9], [970, 20], [996, 30], [990, 13]] as const) {
    const hit = (x: number, y: number) => x >= l && x <= l + 16 && y >= t && y <= t + 16;
    assert.equal(pandaRoom({ card, hit }), false, `a control at ${l},${t}`);
  }
  assert.equal(pandaRoom({ card: { left: 0, top: 0, right: 0, bottom: 0 }, hit: () => true }), true, "not measured: it looks again when the card shows");
  // under a bottom spot the card sits above the pill: the pill is far away
  assert.equal(pandaRoom({ card: { left: 924, top: 300, right: 1264, bottom: 670 }, pill: { left: 1100, top: 676, right: 1264, bottom: 704 }, hit: free }), true);
});

test("pandaHit: the page's element at a point is asked (our FEDO-* hosts skipped); no elementsFromPoint, a throwing one or only our own hosts = free", () => {
  let asked = "";
  const doc = { elementsFromPoint: () => [{ tagName: "FEDO-HUD" }, { tagName: "A" }, { tagName: "BODY" }] } as unknown as Document;
  assert.equal(pandaHit(doc, (el) => { asked = el.tagName; return true; })(1, 2), true);
  assert.equal(asked, "A");
  assert.equal(pandaHit({} as Document, () => true)(1, 2), false);
  assert.equal(pandaHit({ elementsFromPoint: () => { throw new Error("no layout"); } } as unknown as Document, () => true)(1, 2), false);
  assert.equal(pandaHit({ elementsFromPoint: () => [{ tagName: "FEDO-TOP" }] } as unknown as Document, () => true)(1, 2), false);
});

test("createPanda: ONE style and ONE panda at the end of the card's shadow root, aria-hidden; the first look and the reader's open card show at once; destroy leaves the card as it was and ends its timers", () => {
  const { host, root } = card();
  const c = clock();
  const p = createPanda({ root, host, pill: () => undefined, hit: () => false, now: c.now, wait: c.wait });
  assert.equal(root.querySelectorAll("style[data-panda]").length, 1);
  assert.equal(root.querySelectorAll(".pb").length, 1);
  assert.equal(root.lastElementChild?.className, "pb", "after the card: the paws paint over its edge");
  assert.equal(root.querySelector("style[data-panda]")?.textContent, PANDA_CSS);
  assert.equal(p.el.getAttribute("aria-hidden"), "true");
  assert.equal(p.el.dataset.room, "1", "no layout engine: room until measured");
  p.update(pandaView("x:1", st("high"), false));
  assert.equal(`${p.el.dataset.level}|${p.el.dataset.pose}|${p.el.dataset.open}|${p.el.dataset.beat}`, "high|alert|0|", "the first look: at once, the rise plays, no nod");
  p.update(pandaView("x:2", st("none"), true));
  assert.equal(`${p.el.dataset.pose}|${p.el.dataset.open}`, "alert|1", "the reader opened the card: at once; the next post waits");
  p.destroy();
  assert.equal(root.querySelectorAll(".pb, style[data-panda]").length, 0);
  assert.equal(root.querySelectorAll(".hud .top").length, 1, "the card itself is untouched");
  c.run(5000);
  assert.equal(p.el.dataset.pose, "alert", "no timer runs after destroy");
});

test("fast scrolling changes nothing: ten posts passing at 100 ms steps write no pose and play no nod; the last one, after it stayed 350 ms, gets one pose and one nod; the nod's attribute is cleared after 1 s", () => {
  const { host, root } = card();
  const c = clock();
  const p = createPanda({ root, host, pill: () => undefined, hit: () => false, now: c.now, wait: c.wait });
  p.update(pandaView("x:0", st("medium"), false));
  const states: OverlayState[] = [st("high"), st("none"), { status: "pending" }];
  const seen: string[] = [];
  for (let i = 1; i <= 10; i++) {
    p.update(pandaView(`x:${i}`, states[i % 3], false));
    seen.push(`${p.el.dataset.pose}|${p.el.dataset.beat}`);
    c.run(100);
    seen.push(`${p.el.dataset.pose}|${p.el.dataset.beat}`);
  }
  assert.equal([...new Set(seen)].join(","), "attentive|", "nothing is written while posts pass");
  c.run(PANDA.holdMs);
  assert.equal(`${p.el.dataset.level}|${p.el.dataset.pose}|${p.el.dataset.beat}`, "none|calm|nod", "one pose, one nod");
  c.run(PANDA.beatMs);
  assert.equal(p.el.dataset.beat, "", "cleared: nothing can replay later");
  p.destroy();
});

test("the nod in the controller: none after 'no post'; once for another post that stayed; a second post within 1.5 s changes the pose without a nod; the post on show changes level at once; after the pause a nod again", () => {
  const { host, root } = card();
  const c = clock();
  const p = createPanda({ root, host, pill: () => undefined, hit: () => false, now: c.now, wait: c.wait });
  p.update(pandaView(undefined, undefined, false)); // pinned before any post: idle at once
  assert.equal(`${p.el.dataset.level}|${p.el.dataset.beat}`, "idle|");
  p.update(pandaView("x:1", st("high"), false));
  assert.equal(p.el.dataset.level, "idle", "the first post after no post waits PANDA.holdMs too (a fling from the top shows nothing)");
  c.run(PANDA.holdMs);
  assert.equal(`${p.el.dataset.pose}|${p.el.dataset.beat}`, "alert|", "after no post: the pose, no nod");
  p.update(pandaView("x:2", st("none"), false));
  c.run(PANDA.holdMs);
  assert.equal(`${p.el.dataset.pose}|${p.el.dataset.beat}`, "calm|nod", "another post that stayed: one nod");
  c.run(PANDA.beatMs);
  p.update(pandaView("x:3", { status: "pending" }, false));
  c.run(PANDA.holdMs);
  assert.equal(`${p.el.dataset.pose}|${p.el.dataset.beat}`, "attentive|", "within the pause: the pose, no nod");
  p.update(pandaView("x:3", st("high"), false));
  assert.equal(p.el.dataset.pose, "alert", "the post on show: its new level at once");
  c.run(PANDA.calmMs);
  p.update(pandaView("x:4", st("medium"), false));
  c.run(PANDA.holdMs);
  assert.equal(`${p.el.dataset.pose}|${p.el.dataset.beat}`, "attentive|nod", "after the pause: a nod again");
  p.destroy();
});

test("createPanda looks for room before it peeks and again after a resize, the end of a scroll and a click (the pill's delays); a header that slid in under the head hides it and drops the nod that played; destroy removes its listeners", () => {
  const restore = frames();
  try {
    const { host, root } = card();
    host.getBoundingClientRect = rect(924, 46, 1264, 400);
    const pill = document.createElement("fedo-top") as unknown as HTMLElement;
    pill.getBoundingClientRect = rect(1010, 12, 1264, 40); // 254 px: closer than 4 px
    let blocked = false;
    let asked = 0;
    const c = clock();
    const p = createPanda({ root, host, pill: () => pill, hit: () => { asked++; return blocked; }, now: c.now, wait: c.wait });
    assert.equal(p.el.dataset.room, "0", "a pill wider than 248 px: behind the card");
    pill.getBoundingClientRect = rect(1084, 12, 1264, 40); // 180 px
    window.dispatchEvent(new window.Event("resize"));
    assert.equal(p.el.dataset.room, "0", "not before the resize has settled");
    c.run(PANDA.look.resize);
    assert.equal(p.el.dataset.room, "1", "room after the resize");
    p.update(pandaView("x:1", undefined, false));
    p.update(pandaView("x:2", undefined, false));
    c.run(PANDA.holdMs);
    assert.equal(p.el.dataset.beat, "nod");
    blocked = true; // a sticky header slid in under the head; the pill and the card did not move
    document.dispatchEvent(new window.Event("scroll"));
    c.run(PANDA.look.settle - 1);
    assert.equal(p.el.dataset.room, "1", "still scrolling");
    c.run(1);
    assert.equal(`${p.el.dataset.room}|${p.el.dataset.beat}`, "0|", "after the scroll: behind the card, and the nod that played is dropped");
    blocked = false;
    document.body.dispatchEvent(new window.Event("click", { bubbles: true }));
    c.run(PANDA.look.recheck[0]);
    assert.equal(p.el.dataset.room, "1", "a click closed the menu: room again");
    p.destroy();
    const before = asked;
    document.dispatchEvent(new window.Event("scroll"));
    window.dispatchEvent(new window.Event("resize"));
    c.run(2000);
    assert.equal(asked, before, "no look after destroy");
  } finally {
    restore();
  }
});
