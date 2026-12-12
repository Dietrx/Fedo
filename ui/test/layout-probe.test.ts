/**
 * The layout probe (ui/dev/layout-probe.ts) on a fake page: linkedom has no layout, so every rectangle and the page size are stubbed.
 * Run: node --import tsx --test ui/test/layout-probe.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { installDom } from "./dom-env";
import { contraLayoutProbe, PROBE_PASTE, type ProbeResult, type ProbeRow } from "../dev/layout-probe";

type Probe = typeof contraLayoutProbe;
interface Size { w: number; h: number; text: number }
interface PageOpts {
  /** posts carry data-fedo-id (Contra on) or not (Contra off) */
  marked?: boolean;
  /** HTML put inside post number 2 */
  inside?: string;
  /** post 1 is this much taller while the layer is hidden */
  tallerWhenHidden?: number;
  /** the page is this much taller while the layer is shown */
  pageGrowsWithLayer?: number;
  sizes?: Size[];
}

const SIZES: Size[] = [{ w: 600, h: 180, text: 520 }, { w: 600, h: 240.26, text: 520 }, { w: 600, h: 96, text: 519.96 }];

function page(o: PageOpts = {}) {
  const marked = o.marked !== false;
  const sizes = o.sizes ?? SIZES;
  const { document } = installDom(`<!doctype html><html><body><main>${sizes.map((_, i) => `
    <article${marked ? ` data-fedo-id="x:${i + 1}"` : ""}>
      <div lang="en">Post number ${i + 1}</div>
      <a href="/demo/status/${i + 1}">12:0${i}</a>${i === 1 ? o.inside ?? "" : ""}
    </article>`).join("")}</main></body></html>`);
  const layer = document.createElement("fedo-layer");
  layer.style.setProperty("display", "block", "important");
  // our own hosts carry data-fedo-id too: the probe must not take them for posts
  layer.innerHTML = `<fedo-overlay data-fedo-id="x:1"></fedo-overlay>`;
  document.documentElement.appendChild(layer);
  const hidden = () => layer.style.getPropertyValue("display") === "none";
  const rect = (w: number, h: () => number) => () => ({ left: 0, top: 0, x: 0, y: 0, width: w, height: h(), right: w, bottom: h() });
  [...document.querySelectorAll("article")].forEach((a, i) => {
    const s = sizes[i]!;
    (a as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = rect(s.w, () => s.h + (i === 0 && hidden() ? o.tallerWhenHidden ?? 0 : 0));
    (a.querySelector("[lang]") as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = rect(s.text, () => 20);
  });
  Object.defineProperty(document.documentElement, "scrollWidth", { configurable: true, get: () => 1280 });
  Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, get: () => 4000 + (hidden() ? 0 : o.pageGrowsWithLayer ?? 0) });
  return { document, layer };
}

const run = (probe: Probe, opts: Parameters<Probe>[0] = {}): Promise<ProbeResult> => probe({ seconds: 0, ...opts });
const pasted = () => new Function("return " + PROBE_PASTE)() as Probe;

for (const [name, get] of [["the module's function", () => contraLayoutProbe], ["PROBE_PASTE, evaluated as console text", pasted]] as const) {
  test(`${name}: three clean posts pass, the rows carry key, sizes and child counts`, async () => {
    const { layer } = page();
    const r = await run(get());
    assert.deepEqual(r.failures, []);
    assert.equal(r.pass, true);
    assert.deepEqual(r.rows, [
      { key: "/demo/status/1", width: 600, height: 180, textWidth: 520, children: 2, ours: 0 },
      { key: "/demo/status/2", width: 600, height: 240.3, textWidth: 520, children: 2, ours: 0 },
      { key: "/demo/status/3", width: 600, height: 96, textWidth: 520, children: 2, ours: 0 },
    ]);
    assert.deepEqual(r.page, { shown: [1280, 4000], hidden: [1280, 4000] });
    assert.equal(r.matched, undefined);
    assert.equal(layer.style.getPropertyValue("display"), "block", "the layer is shown again");
  });

  test(`${name}: an element of ours inside a post is a failure that names the post`, async () => {
    page({ inside: "<fedo-overlay></fedo-overlay>" });
    const r = await run(get());
    assert.equal(r.pass, false);
    assert.equal(r.rows[1]!.ours, 1);
    assert.equal(r.failures.length, 1);
    assert.match(r.failures[0]!, /\/demo\/status\/2/);
    assert.match(r.failures[0]!, /fedo-/);
  });

  test(`${name}: a post that is taller while the layer is hidden is a failure`, async () => {
    page({ tallerWhenHidden: 34 });
    const r = await run(get());
    assert.equal(r.pass, false);
    assert.equal(r.failures.length, 1);
    assert.match(r.failures[0]!, /\/demo\/status\/1.*height is 180 .*214/);
  });

  test(`${name}: a page size that differs with the layer shown and hidden is a failure`, async () => {
    page({ pageGrowsWithLayer: 20 });
    const r = await run(get());
    assert.equal(r.pass, false);
    assert.deepEqual(r.page, { shown: [1280, 4020], hidden: [1280, 4000] });
    assert.equal(r.failures.length, 1);
    assert.match(r.failures[0]!, /page size/i);
  });

  test(`${name}: a baseline with the same keys and sizes passes; one width off by 2 fails; no key in common fails`, async () => {
    page({ marked: false });
    const baseline: ProbeRow[] = (await run(get())).rows;
    assert.equal(baseline.length, 3, "Contra off: the rows come from <article>");
    assert.deepEqual(baseline.map((r) => r.key), ["/demo/status/1", "/demo/status/2", "/demo/status/3"]);

    page();
    const same = await run(get(), { baseline });
    assert.deepEqual([same.pass, same.matched, same.failures], [true, 3, []]);

    // within half a pixel is the same (sub-pixel rounding between two page loads)
    const near = await run(get(), { baseline: baseline.map((r) => ({ ...r, height: r.height + 0.4 })) });
    assert.deepEqual([near.pass, near.matched], [true, 3]);

    page({ sizes: [SIZES[0]!, { ...SIZES[1]!, w: 598 }, SIZES[2]!] });
    const squeezed = await run(get(), { baseline });
    assert.equal(squeezed.pass, false);
    assert.equal(squeezed.matched, 3);
    assert.equal(squeezed.failures.length, 1);
    assert.match(squeezed.failures[0]!, /\/demo\/status\/2.*width is 598 .*600/);

    const other = await run(get(), { baseline: baseline.map((r) => ({ ...r, key: r.key + "9" })) });
    assert.equal(other.pass, false);
    assert.equal(other.matched, 0);
    assert.match(other.failures.join("\n"), /no post in common with the baseline/i);
  });
}

test("Contra off and no <article>: the selector option finds the posts; a post without a link is keyed by its text", async () => {
  const { document } = installDom(`<!doctype html><html><body><div class="card">  A headline
     that is long enough to be cut at sixty characters, and then some more words</div></body></html>`);
  Object.defineProperty(document.documentElement, "scrollWidth", { configurable: true, get: () => 800 });
  Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, get: () => 900 });
  const none = await contraLayoutProbe({ seconds: 0 });
  assert.equal(none.pass, false, "no post at all is not a pass");
  assert.equal(none.rows.length, 0);
  const r = await contraLayoutProbe({ seconds: 0, selector: ".card" });
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0]!.key, "A headline that is long enough to be cut at sixty characters");
  assert.equal(r.rows[0]!.key.length, 60);
  assert.equal(r.rows[0]!.textWidth, 0);
});

test("PROBE_PASTE is self-contained text: no import, no helper from outside the function", () => {
  assert.equal(typeof PROBE_PASTE, "string");
  assert.doesNotMatch(PROBE_PASTE, /\bimport\b|\brequire\(|__async|__spread|__awaiter/);
  assert.equal(typeof pasted(), "function");
});
