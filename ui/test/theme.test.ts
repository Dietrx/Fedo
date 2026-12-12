/**
 * How bright is the page (ui/theme.ts `hostIsDark`) and what lies behind ONE element (`darkBehind`): the first background colour on
 * the way up, else the browser's canvas. Never the reader's OS setting for a page that paints nothing or paints white.
 * Read-only: only `getComputedStyle` and `matchMedia` are asked (both stubbed here).
 *   node --import tsx --test ui/test/theme.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { installDom } from "./dom-env";

const { document } = installDom(`<!doctype html><html><body><header><div><h1>Head</h1></div></header><main><p>Text</p></main></body></html>`);
const g = globalThis as Record<string, unknown>;
const { darkBehind, hostIsDark } = await import("../theme");

const CLEAR = "rgba(0, 0, 0, 0)";
const html = document.documentElement as unknown as Element, body = document.body as unknown as Element;
const header = document.querySelector("header") as unknown as Element, h1 = document.querySelector("h1") as unknown as Element, p = document.querySelector("p") as unknown as Element;
/** A page whose elements have these background colours (everything else is transparent), this `color-scheme` on <html>, and this OS setting. */
function page(bg: [Element, string][], o: { scheme?: string; osDark?: boolean } = {}) {
  const map = new Map(bg);
  const asked: Element[] = [];
  g.getComputedStyle = ((el: Element) => { asked.push(el); return { backgroundColor: map.get(el) ?? CLEAR, colorScheme: el === html ? o.scheme ?? "normal" : "normal" }; }) as unknown as typeof getComputedStyle;
  g.matchMedia = ((q: string) => ({ matches: !!o.osDark && /dark/.test(q) })) as unknown as typeof matchMedia;
  return asked;
}

test("hostIsDark: the body's background, else the one of <html>, else the canvas; a dark OS never makes a white page dark", () => {
  page([[body, "rgb(0, 0, 0)"]]);
  assert.equal(hostIsDark(), true);
  page([[body, "rgb(255, 255, 255)"]], { osDark: true });
  assert.equal(hostIsDark(), false);
  // the finding: a transparent body on a white <html>, read by somebody with a dark OS
  page([[html, "rgb(255, 255, 255)"]], { osDark: true });
  assert.equal(hostIsDark(), false);
  page([[html, "rgb(21, 32, 43)"]]);
  assert.equal(hostIsDark(), true, "a dark <html> behind a transparent body");
  // nothing paints a background at all: the canvas is white unless the page opted into a dark one
  page([], { osDark: true });
  assert.equal(hostIsDark(), false, "color-scheme normal: a white canvas, whatever the OS says");
  page([], { scheme: "light", osDark: true });
  assert.equal(hostIsDark(), false);
  page([], { scheme: "light dark", osDark: true });
  assert.equal(hostIsDark(), true, "the page offers both: the reader's OS decides");
  page([], { scheme: "light dark", osDark: false });
  assert.equal(hostIsDark(), false);
  page([], { scheme: "dark" });
  assert.equal(hostIsDark(), true, "a page that is only dark");
  // a nearly transparent body colour does not count as a background
  page([[body, "rgba(0, 0, 0, 0.2)"], [html, "rgb(255, 255, 255)"]]);
  assert.equal(hostIsDark(), false);
  // a throwing page API: the canvas rule, never an exception
  g.getComputedStyle = (() => { throw new Error("detached"); }) as unknown as typeof getComputedStyle;
  assert.equal(hostIsDark(), false);
});

test("darkBehind: per element, the first ancestor with a background colour decides (a dark header on a light page)", () => {
  const asked = page([[body, "rgb(255, 255, 255)"], [header, "rgb(18, 18, 18)"]]);
  assert.equal(darkBehind(h1), true, "the headline sits on the dark header");
  assert.deepEqual(asked, [h1, h1.parentElement, header], "the walk stops at the first background");
  assert.equal(darkBehind(p), false, "the paragraph sits on the light body");
  assert.equal(hostIsDark(), false, "the page as a whole is light");
  // the element's own background wins
  page([[body, "rgb(0, 0, 0)"], [p, "rgb(250, 250, 250)"]]);
  assert.equal(darkBehind(p), false);
  assert.equal(darkBehind(h1), true);
  // nothing to ask: the canvas
  page([]);
  assert.equal(darkBehind(null), false);
  assert.equal(darkBehind(p), false);
});

test("darkBehind: a picture or gradient behind the text has no colour to read: the text's own colour tells (light text = dark behind)", () => {
  const style = (ink: string) => {
    g.getComputedStyle = ((el: Element) => ({
      backgroundColor: el === body ? "rgb(255, 255, 255)" : CLEAR,
      backgroundImage: el === header ? "linear-gradient(rgb(0, 0, 0), rgb(40, 40, 40))" : "none",
      color: el === h1 ? ink : "rgb(20, 20, 20)",
    })) as unknown as typeof getComputedStyle;
  };
  style("rgb(255, 255, 255)");
  assert.equal(darkBehind(h1), true, "white headline on a gradient band");
  assert.equal(darkBehind(p), false, "the paragraph is not on the band");
  style("rgb(10, 10, 10)");
  assert.equal(darkBehind(h1), false, "dark headline on a (light) picture band");
});
