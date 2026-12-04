/**
 * A tiny fake browser for overlay tests (linkedom). Installs the globals ui/index.ts touches and makes the
 * timers inert, so createOverlay() can run in Node without keeping the test process alive.
 */
import { parseHTML } from "linkedom";

export function installDom(html = "<!doctype html><html><body></body></html>") {
  const { window, document } = parseHTML(html);
  const g = globalThis as Record<string, unknown>;
  g.window = window;
  g.document = document;
  g.HTMLElement = window.HTMLElement;
  g.Element = window.Element;
  g.Node = window.Node;
  g.CustomEvent = window.CustomEvent;
  // createOverlay starts a 1 s ticker and animates meters on the next frames: neither may run in a snapshot test.
  g.setInterval = (() => 0) as unknown as typeof setInterval;
  g.clearInterval = (() => {}) as unknown as typeof clearInterval;
  g.requestAnimationFrame = (() => 0) as unknown as typeof requestAnimationFrame;
  g.getComputedStyle = (() => ({ position: "static", backgroundColor: "rgb(0, 0, 0)" })) as unknown as typeof getComputedStyle;
  g.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia;
  return { window, document };
}

/** All text a shadow root renders (style tag dropped: it is static and huge). */
export function shadowHtml(host: Element): string {
  const root = (host as HTMLElement).shadowRoot;
  return root ? root.innerHTML.replace(/<style>[\s\S]*?<\/style>/, "") : "";
}
