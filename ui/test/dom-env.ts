/**
 * A tiny fake browser for overlay tests (linkedom). Installs the globals ui/index.ts touches and makes the
 * timers inert, so createOverlay() can run in Node without keeping the test process alive.
 */
import { parseHTML } from "linkedom";
import type { BoxSpec, Layer } from "../layer";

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

/** Frames run at once: the layer's sync, the badge queue and the meter animation happen inside the call that booked them. */
export function syncFrames() {
  (globalThis as Record<string, unknown>).requestAnimationFrame = ((cb: () => void) => { cb(); return 0; }) as unknown as typeof requestAnimationFrame;
}

/** Our per-post boxes live in the page layer (a child of <html>), never in the post. All boxes of one tag, optionally of one item id. */
export function layerBoxes(tag: string, itemId?: string): HTMLElement[] {
  const doc = (globalThis as unknown as { document: Document }).document;
  return ([...doc.querySelectorAll(`fedo-layer > ${tag}`)] as HTMLElement[]).filter((h) => itemId === undefined || h.dataset.fedoId === itemId);
}
/** The box of this post (looked up by the item id the overlay wrote on the post), or null. */
export const boxOf = (anchor: Element, tag: string): HTMLElement | null => {
  const id = (anchor as HTMLElement).dataset?.fedoId;
  return id ? layerBoxes(tag, id)[0] ?? null : null;
};
/** The shadow root of a post's tab (the per-post result line), or null when the post has none. */
export const tabRoot = (anchor: Element): ShadowRoot | null => boxOf(anchor, "fedo-overlay")?.shadowRoot ?? null;

export interface FakeLayer extends Layer {
  /** every put() in order */
  puts: { key: string; node: HTMLElement; spec: BoxSpec }[];
  drops: string[];
  /** what is in the layer now */
  boxes: Map<string, { node: HTMLElement; spec: BoxSpec }>;
  syncs: number;
}
/** A recording stand-in for the page layer (OverlayOptions.layer / PillOpts.layer): keeps the nodes in a real <fedo-layer> under <html>, measures nothing. */
export function fakeLayer(): FakeLayer {
  const doc = (globalThis as unknown as { document: Document }).document;
  const host = doc.createElement("fedo-layer") as HTMLElement;
  doc.documentElement.appendChild(host);
  const boxes = new Map<string, { node: HTMLElement; spec: BoxSpec }>();
  const layer: FakeLayer = {
    host, puts: [], drops: [], boxes, syncs: 0, lastReads: 0,
    put(key, node, spec) { layer.puts.push({ key, node, spec }); boxes.set(key, { node, spec }); if (node.parentNode !== host) host.appendChild(node); },
    has: (key) => boxes.has(key),
    drop(key) { const b = boxes.get(key); if (!b) return; layer.drops.push(key); boxes.delete(key); b.node.remove(); },
    dropOwner(owner) { for (const [key, b] of [...boxes]) if (b.spec.owner === owner) layer.drop(key); },
    setOnScreen() {},
    sync() { layer.syncs++; },
    flush() {},
    destroy() { for (const b of boxes.values()) b.node.remove(); boxes.clear(); host.remove(); },
  };
  return layer;
}
