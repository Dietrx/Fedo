/**
 * The pill on a picture and its Details card (ui/picture-check.ts): ONE host in <fedo-layer>, nothing written to the page,
 * where it sits, what each phase shows, which clicks count, and that our events stay ours. The view adds no listener to the
 * document or the window.
 *   node --import tsx --test ui/test/picture-check.test.ts
 */
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { FIXTURE_PICTURE_ANSWERS, type PictureAnswer } from "@contracts";
import { installDom } from "./dom-env";

const PAGE = `<!doctype html><html><body><main><div class="viewer" role="dialog" aria-modal="true"><img id="pic" src="https://pbs.twimg.com/media/AAA.jpg" alt="Photo" width="800" height="600"></div><img id="other" src="https://example.org/b.jpg" alt=""></main></body></html>`;
const { window, document } = installDom(PAGE);
const w = window as unknown as { innerWidth: number; innerHeight: number };
w.innerWidth = 1280;
w.innerHeight = 800;

type Rect = { left: number; top: number; width: number; height: number };
const stub = (el: Element, r: Rect) => {
  (el as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => ({ ...r, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top });
};

// nothing of ours may scroll the page or move the keyboard focus
const moves: string[] = [];
{
  const proto = (window as unknown as { HTMLElement: { prototype: Record<string, unknown> } }).HTMLElement.prototype;
  proto.scrollIntoView = () => { moves.push("scrollIntoView"); };
  proto.focus = () => { moves.push("focus"); };
  (window as unknown as Record<string, unknown>).scrollTo = () => { moves.push("scrollTo"); };
  (window as unknown as Record<string, unknown>).scrollBy = () => { moves.push("scrollBy"); };
}

const { getLayer } = await import("../layer");
const layer = getLayer(); // the layer has listeners of its own; they exist before the recording starts
stub(layer.host, { left: 0, top: 0, width: 0, height: 0 });

// every listener added to the document or the window from here on
const added: string[] = [];
const realDocAdd = document.addEventListener.bind(document);
{
  const doc = document as unknown as { addEventListener: (type: string, l: unknown, o?: unknown) => void };
  doc.addEventListener = (type, l, o) => { added.push(`document:${type}`); realDocAdd(type, l as EventListener, o as AddEventListenerOptions); };
  const win = window as unknown as { addEventListener?: (type: string, l: unknown, o?: unknown) => void };
  const realWinAdd = win.addEventListener?.bind(window);
  win.addEventListener = (type, l, o) => { added.push(`window:${type}`); realWinAdd?.(type, l, o); };
}

const { createPictureCheckView } = await import("../picture-check");
type View = ReturnType<typeof createPictureCheckView>;
type Opts = Parameters<typeof createPictureCheckView>[0];

const img = document.getElementById("pic") as unknown as HTMLElement;
const other = document.getElementById("other") as unknown as HTMLElement;
stub(img, { left: 100, top: 50, width: 800, height: 600 });
stub(other, { left: 100, top: 700, width: 300, height: 200 });

const hosts = () => [...document.querySelectorAll("fedo-picture")] as unknown as HTMLElement[];
const hostOf = () => { const h = hosts(); assert.equal(h.length, 1, "exactly one host"); return h[0]!; };
const rootOf = () => hostOf().shadowRoot!;
const $ = (sel: string) => rootOf().querySelector(sel) as HTMLElement | null;
const styleOf = (el: Element) => el.getAttribute("style") ?? "";
const px = (el: Element, prop: "left" | "top") => Number(new RegExp(`(?:^|;)${prop}:(-?[\\d.]+)px`).exec(styleOf(el))?.[1]);
const text = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const ev = (type: string, init: { trusted?: boolean } = {}) => {
  const e = new window.Event(type, { bubbles: true, cancelable: true });
  if (init.trusted !== undefined) Object.defineProperty(e, "isTrusted", { value: init.trusted });
  return e as unknown as Event;
};
const click = (el: Element | null, init?: { trusted?: boolean }) => { assert.ok(el, "the element exists"); el!.dispatchEvent(ev("click", init)); };
const attrs = (el: Element) => [...el.attributes].map((a) => `${a.name}=${a.value}`).join(" ");

/** a view in German (unless said), every click trusted (unless said); calls recorded. Every view is destroyed after its test. */
const live: View[] = [];
afterEach(() => { for (const v of live.splice(0)) v.destroy(); });
function make(o: Partial<Opts> = {}): { view: View; checks: number[]; dismissed: number[] } {
  const checks: number[] = [], dismissed: number[] = [];
  const view = createPictureCheckView({ onCheck: () => checks.push(1), onDismiss: () => dismissed.push(1), lang: "de", theme: "dark", trusted: () => true, ...o });
  live.push(view);
  return { view, checks, dismissed };
}
const done = (answer: PictureAnswer, byAddress?: boolean, postRead?: boolean) => ({ phase: "done" as const, answer, ...(byAddress ? { byAddress } : {}), ...(postRead ? { postRead } : {}) });

test("ONE <fedo-picture> in <fedo-layer>, position absolute (never fixed), and the page is byte-identical before and after", () => {
  const bodyBefore = document.body.innerHTML, imgBefore = attrs(img);
  const { view } = make();
  assert.equal(hosts().length, 0, "nothing is added before the first show");
  view.show(img, { phase: "ready" });
  const host = hostOf();
  assert.ok(host.parentNode === getLayer().host, "a child of the layer host");
  assert.ok(getLayer().host.parentNode === document.documentElement, "the layer is a child of <html>");
  assert.ok(host.closest("main") === null, "outside the page's own tree");
  assert.match(styleOf(host), /position:absolute!important/);
  assert.match(styleOf(host), /pointer-events:auto!important/);
  assert.match(styleOf(host), /display:block!important/);
  assert.doesNotMatch(styleOf(host), /fixed/);
  assert.ok(view.target === img, "the view's target is the picture");
  view.show(img, { phase: "running", seconds: 10 });
  view.show(img, { phase: "running", seconds: 9 });
  view.show(img, done(FIXTURE_PICTURE_ANSWERS.probably));
  click($(".more"));
  assert.equal(view.open, true);
  view.place();
  assert.doesNotMatch(styleOf(host), /fixed/);
  view.hide();
  assert.match(styleOf(host), /display:none!important/);
  assert.ok(view.target === undefined, "no target after hide()");
  assert.equal(document.body.innerHTML, bodyBefore, "the page's body is byte-identical");
  assert.equal(attrs(img), imgBefore, "the picture's attributes are unchanged");
  const css = host.shadowRoot!.querySelector("style")!.textContent!;
  assert.doesNotMatch(css, /fixed|@keyframes|animation|transition/);
  assert.ok(css.includes(':host([data-theme="dark"])'), "the theme tokens of our other hosts");
  assert.equal(host.getAttribute("data-theme"), "dark");
  view.destroy();
  assert.equal(hosts().length, 0, "destroy() removes the host");
  assert.doesNotThrow(() => { view.show(img, { phase: "ready" }); view.place(); view.hide(); view.closeCard(); view.destroy(); });
  assert.equal(hosts().length, 0, "a destroyed view stays gone");
  assert.deepEqual(moves, [], "nothing scrolled, nothing focused");
});

test("placement: top centre of the picture, 10 px below its top edge, inside the window, in the layer's coordinates", () => {
  const { view } = make();
  view.show(img, { phase: "ready" });
  const host = hostOf();
  stub(host, { left: 0, top: 0, width: 90, height: 28 });
  view.place();
  assert.equal(px(host, "left"), 455, "100 + 800 / 2 - 90 / 2");
  assert.equal(px(host, "top"), 60, "50 + 10");
  // a picture whose top edge is above the window: the pill stays 8 px inside
  stub(img, { left: 100, top: -40, width: 800, height: 600 });
  view.place();
  assert.equal(px(host, "top"), 8);
  // at the right edge of the window: the pill ends 8 px before it
  stub(img, { left: 1200, top: 50, width: 80, height: 300 });
  view.place();
  assert.equal(px(host, "left") + 90, 1280 - 8);
  // at the left edge
  stub(img, { left: -300, top: 50, width: 320, height: 300 });
  view.place();
  assert.equal(px(host, "left"), 8);
  // a scrolled document: the layer's origin moved up by 300 px, the position is written in its coordinates
  stub(getLayer().host, { left: 0, top: -300, width: 0, height: 0 });
  stub(img, { left: 100, top: 50, width: 800, height: 600 });
  view.place();
  assert.equal(px(host, "top"), 360);
  assert.equal(px(host, "left"), 455);
  stub(getLayer().host, { left: 0, top: 0, width: 0, height: 0 });
  // a picture with no size, or one that left the page: hidden; back with a size: shown again
  stub(img, { left: 100, top: 50, width: 0, height: 0 });
  view.place();
  assert.match(styleOf(host), /display:none!important/);
  stub(img, { left: 100, top: 50, width: 800, height: 600 });
  view.place();
  assert.match(styleOf(host), /display:block!important/);
  assert.equal(px(host, "left"), 455);
  const gone = document.createElement("img") as unknown as HTMLElement;
  stub(gone, { left: 100, top: 50, width: 800, height: 600 });
  view.show(gone, { phase: "ready" });
  assert.match(styleOf(hostOf()), /display:none!important/, "a picture that is not in the page gets no pill");
  view.destroy();
});

test("the card: centred under the pill and inside the window; beside the picture only on the viewer's own backdrop", () => {
  const { view } = make();
  view.show(img, done(FIXTURE_PICTURE_ANSWERS.probably));
  const host = hostOf();
  stub(host, { left: 0, top: 0, width: 90, height: 28 });
  click($(".more"));
  const card = $(".card")!;
  assert.equal(card.hasAttribute("hidden"), false);
  assert.equal(styleOf(card), "left:-115px", "455 + (90 - 320) / 2 = 340, i.e. 115 px left of the pill");
  // a picture with room on its right, and the point there is the viewer's backdrop (it contains the picture)
  const backdrop = document.querySelector(".viewer")!;
  const doc = document as unknown as { elementsFromPoint?: (x: number, y: number) => Element[] };
  const asked: number[][] = [];
  doc.elementsFromPoint = (x, y) => { asked.push([x, y]); return [getLayer().host as unknown as Element, hostOf(), backdrop, document.body, document.documentElement]; };
  stub(img, { left: 100, top: 50, width: 600, height: 400 });
  view.place();
  assert.deepEqual(asked.at(-1), [870, 110], "170 px right of the picture, 60 px below its top");
  assert.equal(px(host, "left"), 355);
  assert.equal(styleOf(card), "left:357px;top:-10px", "12 px right of the picture (712 - 355), level with its top (50 - 60)");
  // other content of the page at that point (it does not contain the picture): under the pill again
  doc.elementsFromPoint = () => [other as unknown as Element, document.body];
  view.place();
  assert.match(styleOf(card), /^left:-?\d+px$/);
  // no room on the right: under the pill, and the backdrop is not even asked
  asked.length = 0;
  doc.elementsFromPoint = (x, y) => { asked.push([x, y]); return [backdrop]; };
  stub(img, { left: 400, top: 50, width: 600, height: 400 });
  view.place();
  assert.equal(asked.length, 0);
  assert.match(styleOf(card), /^left:-?\d+px$/);
  // a pill near the right edge: the card is moved left so it ends 8 px inside the window
  stub(img, { left: 1100, top: 50, width: 180, height: 300 });
  view.place();
  assert.equal(px(host, "left") + px(card, "left") + 320, 1280 - 8);
  delete doc.elementsFromPoint;
  stub(img, { left: 100, top: 50, width: 800, height: 600 });
  view.destroy();
});

test("phases: ready, running (one text node changes), done, failed with and without a retry", () => {
  const { view } = make();
  view.show(img, { phase: "ready" });
  assert.equal(text($(".go")), "Prüfe KI");
  assert.equal($(".go")!.getAttribute("aria-label"), "Prüfe KI: dieses Bild mit Contra prüfen");
  assert.equal($(".pc")!.getAttribute("data-outcome"), "ready");

  view.show(img, { phase: "running", seconds: 10 });
  const button = $(".go")!;
  assert.equal(text(button), "Prüfe … 10");
  assert.equal(button.getAttribute("aria-disabled"), "true");
  assert.equal(button.hasAttribute("disabled"), false, "aria-disabled: the button keeps a keyboard focus");
  assert.equal(button.getAttribute("aria-busy"), "true");
  assert.equal(button.getAttribute("aria-label"), "Bild wird geprüft. Noch höchstens 10 Sekunden.");
  assert.equal($(".n")!.getAttribute("aria-hidden"), "true");
  const number = $(".n")!.firstChild;
  view.show(img, { phase: "running", seconds: 9 });
  assert.ok($(".go") === button, "the same button node");
  assert.ok($(".n")!.firstChild === number, "the same text node, only its text changed");
  assert.equal(text($(".go")), "Prüfe … 9");
  assert.equal($(".go")!.getAttribute("aria-disabled"), "true");
  assert.equal($(".go")!.getAttribute("aria-label"), "Bild wird geprüft. Noch höchstens 9 Sekunden.");

  view.show(img, done(FIXTURE_PICTURE_ANSWERS.yesMark));
  assert.equal(text($(".v")), "Ja: KI-erzeugt");
  assert.equal($(".v")!.hasAttribute("role"), false, "the status region speaks, not the visible text");
  assert.equal(text($(".sr")), "Ja: KI-erzeugt");
  assert.ok($(".v .dot"), "a filled dot before the text");
  assert.equal(text($(".more")), "Details");
  assert.equal($(".more")!.getAttribute("aria-expanded"), "false");
  assert.equal($(".x")!.getAttribute("aria-label"), "Für dieses Bild ausblenden");
  assert.equal($(".pc")!.getAttribute("data-outcome"), "yes");
  assert.equal($(".card")!.getAttribute("aria-label"), "So hat Contra dieses Bild geprüft");
  assert.ok($(".card")!.hasAttribute("hidden"));

  view.show(img, done(FIXTURE_PICTURE_ANSWERS.probably));
  assert.equal(text($(".v")), "Wahrscheinlich KI");
  assert.equal($(".pc")!.getAttribute("data-outcome"), "probably");
  assert.ok($(".v .dot") === null, "the dot is for 'yes' only");
  view.show(img, done(FIXTURE_PICTURE_ANSWERS.cannotTell));
  assert.equal(text($(".v")), "Am Aussehen nicht zu erkennen");
  assert.equal($(".pc")!.getAttribute("data-outcome"), "cannot");

  view.show(img, { phase: "failed", why: "timeout", seconds: 10 });
  assert.equal(text($(".v")), "Keine Antwort in 10 Sekunden");
  assert.equal(text($(".go")), "Noch einmal");
  assert.ok($(".x"));
  assert.equal($(".pc")!.getAttribute("data-outcome"), "failed");
  view.show(img, { phase: "failed", why: "needs-cloud" });
  assert.equal(text($(".v")), "Bildprüfung braucht den Cloud-Modus. Contra-Popup öffnen, aufs Zahnrad klicken, Analyse auf Cloud stellen.");
  assert.ok($(".go") === null, "no retry in Local mode");
  view.show(img, { phase: "failed", why: "page-limit" });
  assert.equal(text($(".v")), "Genug Bildprüfungen auf dieser Seite. Seite neu laden, um weiterzumachen.");
  assert.ok($(".go") === null, "no retry at the page's ceiling");
  view.show(img, { phase: "failed", why: "setup" });
  assert.ok($(".go") === null, "no retry without a picture model");
  view.show(img, { phase: "failed", why: "limit" });
  assert.equal(text($(".go")), "Noch einmal");
  // a done state without an outcome to show reads like a failure
  view.show(img, done(FIXTURE_PICTURE_ANSWERS.needsCloud));
  assert.equal(text($(".v")), "Bildprüfung braucht den Cloud-Modus. Contra-Popup öffnen, aufs Zahnrad klicken, Analyse auf Cloud stellen.");
  assert.ok($(".more") === null, "no Details without an outcome");
  view.destroy();

  const en = make({ lang: "en" });
  en.view.show(img, { phase: "ready" });
  assert.equal(text($(".go")), "Check for AI");
  en.view.show(img, { phase: "running", seconds: 7 });
  assert.equal(text($(".go")), "Checking … 7");
  en.view.show(img, { phase: "failed", why: "timeout", seconds: 10 });
  assert.equal(text($(".v")), "No answer within 10 seconds");
  en.view.destroy();
});

test("the card shows the lines of the answer, escaped, and says what was sent", () => {
  const { view } = make();
  view.show(img, done(FIXTURE_PICTURE_ANSWERS.probably, false, true));
  click($(".more"));
  const card = $(".card")!;
  assert.equal(text(card.querySelector(".hd strong")), "Wahrscheinlich KI");
  const lines = [...card.querySelectorAll("p.l")].map((p) => text(p));
  assert.deepEqual(lines.slice(0, 4), [
    "Zu diesem Bild gibt es keine Kennzeichnung, keine Angabe und kein Wasserzeichen eines Bildgenerators.",
    "Ein KI-Modell hat Fehler benannt, die du selbst nachsehen kannst:",
    "Wo: person's right hand. fingers appear fused around the wrist",
    "Eine von zwei Prüfungen hat Fehler benannt, die andere keine.",
  ]);
  assert.ok(text(card).includes("0 von 50 gewöhnlichen und 1 von 20 ungewöhnlichen echten Fotos"));
  assert.equal(text(card.querySelector(".foot")), "Für diese Prüfung ging eine verkleinerte Kopie des Bildes an das KI-Modell. Contra bewahrt keine Kopie auf.");
  assert.ok(card.querySelector("p.l.estimate") && card.querySelector("p.l.neutral"), "the tone is a class of the line");

  // no post was read (the menu on another site, a post not in memory): the card says so and claims no absence
  view.show(img, done(FIXTURE_PICTURE_ANSWERS.probably));
  assert.equal(text($(".card p.l")), "Zu diesem Bild hat Contra keinen Post und keinen Artikel gelesen, also auch keine Kennzeichnung und keine Angabe geprüft.");
  assert.ok(!text($(".card")).includes("Zu diesem Bild gibt es keine Kennzeichnung"));

  // by address: the other foot line
  view.show(img, done(FIXTURE_PICTURE_ANSWERS.probably, true));
  const foot = text($(".card .foot"));
  assert.ok(foot.startsWith("Für diese Prüfung ging die Web-Adresse des Bildes an den KI-Dienst"), foot);
  assert.ok(!text($(".card")).includes("verkleinerte Kopie"));
  // nobody looked: no foot line (nothing was sent)
  view.show(img, done(FIXTURE_PICTURE_ANSWERS.yesPost));
  assert.ok($(".card .foot") === null, "no foot line when nobody looked");
  assert.ok(text($(".card")).includes("Der Post selbst sagt: „#aiart“"));

  // a model's text and a page's quote are text, never markup
  const evil: PictureAnswer = {
    ...FIXTURE_PICTURE_ANSWERS.cannotTell,
    description: `<img src=x onerror=1>`,
    text: `"><script>alert(1)</script>`,
    looks: [{ look: "describe", result: "cannot_tell", noted: "<b>bold</b>" }, { look: "defects", result: "cannot_tell" }],
  };
  view.show(img, done(evil));
  const html = rootOf().innerHTML;
  assert.ok(html.includes("&lt;img src=x onerror=1&gt;"), "escaped (the fake DOM writes our &#60; back as &lt;)");
  assert.ok(!html.includes("<img src=x"), "never as markup");
  assert.ok([...rootOf().querySelectorAll("p.l")].some((p) => text(p) === "Was das Bild zeigt (3D-Grafik): <img src=x onerror=1>"), "shown as the text it is");
  assert.ok(rootOf().querySelector("img") === null, "no <img> from a model's text");
  assert.ok(rootOf().querySelector("script") === null, "no <script> from a model's text");
  assert.ok(rootOf().querySelector("b") === null, "no <b> from a model's text");
  view.destroy();
});

test("clicks: only a trusted click starts a check; Details opens and closes the card; × dismisses", () => {
  const a = make();
  a.view.show(img, { phase: "ready" });
  click($(".go"));
  assert.equal(a.checks.length, 1, "onCheck once");
  a.view.show(img, { phase: "running", seconds: 10 });
  click($(".go"));
  assert.equal(a.checks.length, 1, "a running check is not started again");
  a.view.show(img, { phase: "failed", why: "timeout", seconds: 10 });
  click($(".go"));
  assert.equal(a.checks.length, 2, "'Noch einmal' starts again");
  a.view.show(img, done(FIXTURE_PICTURE_ANSWERS.cannotTell));
  click($(".x"));
  assert.equal(a.dismissed.length, 1, "× on the pill");
  assert.equal(a.checks.length, 2);

  // Details: open, close with a second click, close with the card's ×, closeCard(), another picture
  click($(".more"));
  assert.equal(a.view.open, true);
  assert.equal($(".more")!.getAttribute("aria-expanded"), "true");
  assert.equal($(".card")!.hasAttribute("hidden"), false);
  click($(".more"));
  assert.equal(a.view.open, false);
  assert.equal($(".more")!.getAttribute("aria-expanded"), "false");
  assert.ok($(".card")!.hasAttribute("hidden"));
  click($(".more"));
  assert.equal($(".card .cx")!.getAttribute("aria-label"), "Details schließen");
  click($(".card .cx"));
  assert.equal(a.view.open, false);
  click($(".more"));
  a.view.closeCard();
  assert.equal(a.view.open, false);
  assert.ok($(".card")!.hasAttribute("hidden"));
  click($(".more"));
  a.view.show(img, done(FIXTURE_PICTURE_ANSWERS.cannotTell));
  assert.equal(a.view.open, true, "the same picture and a result again: the card stays open");
  a.view.show(other, done(FIXTURE_PICTURE_ANSWERS.cannotTell));
  assert.equal(a.view.open, false, "another picture closes the card");
  assert.ok(a.view.target === other, "the view follows the other picture");
  click($(".more"));
  a.view.show(other, { phase: "running", seconds: 10 });
  assert.equal(a.view.open, false, "a state other than done closes the card");
  a.view.destroy();

  const b = make({ trusted: () => false });
  b.view.show(img, { phase: "ready" });
  click($(".go"));
  assert.equal(b.checks.length, 0, "an untrusted click starts nothing");
  b.view.destroy();

  // the default rule: the browser's isTrusted
  const c = make({ trusted: undefined });
  c.view.show(img, { phase: "ready" });
  click($(".go"), { trusted: false });
  assert.equal(c.checks.length, 0, "element.click() from a page script is not the reader");
  click($(".go"), { trusted: true });
  assert.equal(c.checks.length, 1, "the reader's own click");
  c.view.destroy();
});

test("events: our clicks never reach the page, a press keeps the page's focus, and the view adds no listener to document or window", () => {
  const seen: string[] = [];
  for (const type of ["click", "mousedown", "pointerdown", "touchstart", "wheel"]) {
    realDocAdd(type, () => seen.push(`document:${type}`));
    document.body.addEventListener(type, () => seen.push(`body:${type}`));
  }
  const listenersBefore = added.length;
  const { view } = make();
  view.show(img, done(FIXTURE_PICTURE_ANSWERS.probably));
  const host = hostOf();
  // inside the shadow root (a fake DOM does not carry it on to the host) and on the host itself (where a browser retargets it)
  click($(".more"));
  click($(".card .cx"));
  for (const type of ["click", "mousedown", "pointerdown", "touchstart", "wheel"]) host.dispatchEvent(ev(type));
  assert.deepEqual(seen, [], "nothing reached the page");
  const press = ev("mousedown");
  host.dispatchEvent(press);
  assert.equal(press.defaultPrevented, true, "a press on our host keeps the page's focus where it is");
  const wheel = ev("wheel");
  host.dispatchEvent(wheel);
  assert.equal(wheel.defaultPrevented, false, "the wheel still scrolls the page as always");
  // contains(): the glue ignores its own document listeners' events for our nodes
  assert.equal(view.contains(host), true);
  assert.equal(view.contains($(".more")), true);
  assert.equal(view.contains(img), false);
  assert.equal(view.contains(undefined), false);
  assert.equal(view.contains("x"), false);
  view.show(img, { phase: "running", seconds: 10 });
  view.show(img, { phase: "running", seconds: 9 });
  view.place();
  view.hide();
  view.destroy();
  assert.deepEqual(added.slice(listenersBefore), [], "no listener on document or window");
  assert.deepEqual(moves, [], "nothing scrolled, nothing focused");
});

test("the offered pill has × from the start: it hides the pill for this picture before any check; the accessible name starts with the visible text", () => {
  const a = make();
  a.view.show(img, { phase: "ready" });
  assert.equal($(".x")!.getAttribute("aria-label"), "Für dieses Bild ausblenden");
  assert.ok($(".go")!.getAttribute("aria-label")!.startsWith(text($(".go"))), "label in name");
  click($(".x"));
  assert.equal(a.dismissed.length, 1);
  assert.equal(a.checks.length, 0);
  a.view.destroy();
});

test("keyboard: a focus on our pill stays on it (the same button counts down, Details after the result and after the card closes, Try again after a failure); a focus in the page is never taken", () => {
  const { view } = make();
  view.show(img, { phase: "ready" });
  const root = rootOf();
  let active: Element | null = null;
  Object.defineProperty(root, "activeElement", { configurable: true, get: () => active });
  const proto = (window as unknown as { HTMLElement: { prototype: Record<string, unknown> } }).HTMLElement.prototype;
  const savedFocus = proto.focus;
  const focused: string[] = [];
  const scrolls: boolean[] = [];
  proto.focus = function (this: Element, o?: { preventScroll?: boolean }) { focused.push(this.getAttribute("class") ?? ""); scrolls.push(o?.preventScroll === true); active = this; };
  try {
    // the page has the focus: nothing of ours takes it
    view.show(img, { phase: "running", seconds: 10 });
    view.show(img, done(FIXTURE_PICTURE_ANSWERS.probably));
    view.show(img, { phase: "failed", why: "timeout", seconds: 10 });
    assert.equal(focused.length, 0, "no focus taken from the page");
    // the reader tabbed to "Prüfe KI" and pressed Enter
    view.show(other, { phase: "ready" });
    const go = $(".go")!;
    active = go;
    view.show(other, { phase: "running", seconds: 10 });
    assert.ok($(".go") === go, "the same button counts down");
    assert.equal(go.getAttribute("aria-disabled"), "true");
    assert.equal(go.hasAttribute("disabled"), false, "a disabled button would drop the focus");
    assert.equal(text(go), "Prüfe … 10");
    assert.ok($(".x") === null, "no × while it counts down");
    assert.equal($(".pc")!.getAttribute("data-outcome"), "running");
    assert.equal(focused.length, 0, "nothing to move: the focus is still on that button");
    view.show(other, { phase: "running", seconds: 9 });
    assert.ok($(".go") === go);
    view.show(other, done(FIXTURE_PICTURE_ANSWERS.cannotTell));
    assert.deepEqual(focused, ["more"], "after the result: on Details");
    // Details opened, the focus on the card's ×, which closes it: back on Details
    click($(".more"));
    active = $(".card .cx");
    click($(".card .cx"));
    assert.deepEqual(focused, ["more", "more"]);
    // a failure: on "Try again"
    view.show(other, { phase: "failed", why: "timeout", seconds: 10 });
    assert.equal(focused.at(-1), "go");
    assert.ok(scrolls.every(Boolean), "never scrolled to");
  } finally {
    proto.focus = savedFocus;
    delete (root as unknown as Record<string, unknown>).activeElement;
  }
  view.destroy();
  assert.deepEqual(moves, [], "nothing scrolled");
});

test("screen readers: one status region from the start, empty while offered and counting down, then the outcome", () => {
  const { view } = make();
  view.show(img, { phase: "ready" });
  const status = $(".sr")!;
  assert.equal(status.getAttribute("role"), "status");
  assert.equal(text(status), "");
  view.show(img, { phase: "running", seconds: 10 });
  assert.ok($(".sr") === status, "the same region");
  assert.equal(text(status), "");
  view.show(img, done(FIXTURE_PICTURE_ANSWERS.probably));
  assert.ok($(".sr") === status, "the same region, only filled in");
  assert.equal(text(status), "Wahrscheinlich KI");
  view.show(img, { phase: "failed", why: "timeout", seconds: 10 });
  assert.equal(text(status), "Keine Antwort in 10 Sekunden");
  view.hide();
  assert.equal(text(status), "");
  view.destroy();
});

test("placement writes the host's style only when the position changed (every scroll event of any scroller calls place())", () => {
  const { view } = make();
  view.show(img, { phase: "ready" });
  const host = hostOf();
  stub(host, { left: 0, top: 0, width: 90, height: 28 });
  view.place();
  const real = host.setAttribute.bind(host);
  let writes = 0;
  (host as unknown as { setAttribute: (n: string, v: string) => void }).setAttribute = (n, v) => { if (n === "style") writes++; real(n, v); };
  for (let i = 0; i < 5; i++) view.place();
  assert.equal(writes, 0, "the same place: no write");
  stub(img, { left: 100, top: 20, width: 800, height: 600 });
  view.place();
  assert.equal(writes, 1, "moved: one write");
  assert.equal(px(host, "top"), 30);
  stub(img, { left: 100, top: 50, width: 800, height: 600 });
  view.destroy();
});

test("theme and language without fixed options: the reader's prefs (no storage here: the page's brightness and the browser's language)", async () => {
  const { view } = make({ lang: undefined, theme: undefined });
  view.show(img, { phase: "ready" });
  assert.equal(hostOf().getAttribute("data-theme"), "dark", "this fake page is dark");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(hostOf().getAttribute("data-theme"), "dark");
  assert.ok(["Check for AI", "Prüfe KI"].includes(text($(".go"))), text($(".go")));
  view.destroy();
  // a colour-blind theme: the CSS draws ■ instead of the dot
  const cb = make({ theme: "light-cb" });
  cb.view.show(img, done(FIXTURE_PICTURE_ANSWERS.yesMark));
  assert.equal(hostOf().getAttribute("data-theme"), "light-cb");
  assert.ok(hostOf().shadowRoot!.querySelector("style")!.textContent!.includes(':host([data-theme$="-cb"]) .dot::before{content:"■"}'));
  cb.view.destroy();
});
