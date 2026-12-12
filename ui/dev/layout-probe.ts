/**
 * The layout probe: does Contra change how a post looks? ("content width unchanged, post height unchanged after the first paint")
 *
 * Run it in the console of a real page (x.com, a news page, the playground): paste `await (<PROBE_PASTE>)()`.
 * The real test is the BASELINE comparison:
 *   1. switch Contra off in the popup, reload, run `r0 = await (<PROBE_PASTE>)()`, keep `JSON.stringify(r0.rows)`;
 *   2. switch Contra on, reload, scroll to the same place, run `await (<PROBE_PASTE>)({ baseline: <those rows> })`.
 * For every post found in both runs the post's width and height and the width of its text block must be equal.
 * Without a baseline it still checks: nothing of ours inside a post, the same sizes with the layer shown and hidden,
 * the same sizes again after a few seconds, the same page size with the layer shown and hidden.
 *
 * What it CANNOT see:
 *   - the outline animation of ui/scan.ts (a pulse while a post is analysed, one flash at the result): it changes no size;
 *   - marks in the post text (CSS highlights): paint only, no size;
 *   - anything that only changes colours, stacking or pointer events;
 *   - posts that are not mounted (X keeps about eight in the DOM): scroll and run it again;
 *   - a post whose key (its first status link) differs between the two runs: it is not compared, `matched` says how many were.
 *
 * `contraLayoutProbe` is ONE self-contained function on purpose: no imports, nothing from outside its own body, no async/await and no
 * object spread (a compiler may turn those into helpers that live outside the function). `PROBE_PASTE` is its source text.
 * Nobody has run it in a browser yet (see the round-2 report).
 */
export interface ProbeRow { key: string; width: number; height: number; textWidth: number; children: number; ours: number }
export interface ProbeResult {
  pass: boolean; failures: string[]; rows: ProbeRow[];
  /** documentElement.scrollWidth / scrollHeight with the layer shown and hidden */
  page: { shown: [number, number]; hidden: [number, number] };
  /** with a baseline: how many posts were found in both runs */
  matched?: number;
}

export function contraLayoutProbe(opts?: { baseline?: ProbeRow[]; seconds?: number; selector?: string }): Promise<ProbeResult> {
  const o = opts || {};
  const doc = document;
  const round = (n: number): number => Math.round((Number(n) || 0) * 10) / 10;
  const ours = (el: Element): boolean => String(el.tagName).toUpperCase().indexOf("FEDO-") === 0;
  /** a plain array (a NodeList, or a test DOM's list type, must not leak into the rows) */
  const list = (root: ParentNode, sel: string): Element[] => {
    const found = root.querySelectorAll(sel), out: Element[] = [];
    for (let i = 0; i < found.length; i++) { const el = found[i]; if (el) out.push(el); }
    return out;
  };

  // 1. the posts: what Contra marked (our own hosts carry the attribute too); with Contra off: the page's articles
  const marked = list(doc, "[data-fedo-id]").filter((el) => !ours(el));
  const posts = marked.length ? marked : list(doc, o.selector || "article");

  // 2. a key that is the same with and without Contra
  const base = typeof location !== "undefined" && location && location.href ? location.href : "https://probe.invalid/";
  const pathOf = (a: Element): string => {
    const href = a.getAttribute("href") || "";
    try { return new URL(href, base).pathname; } catch (e) { return href; }
  };
  const keyOf = (post: Element): string => {
    const a = post.querySelector('a[href*="/status/"]') || post.querySelector("a[href]");
    return a ? pathOf(a) : String(post.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60);
  };
  const keys = posts.map(keyOf);

  // 3. one row per post (reads only)
  const TEXT = '[data-fedo-part], [data-testid="tweetText"], [lang], h1, h2, h3, p';
  const measure = (): ProbeRow[] => posts.map((post, i) => {
    const r = post.getBoundingClientRect();
    const text = post.querySelector(TEXT);
    return {
      key: keys[i] || "",
      width: round(r.width),
      height: round(r.height),
      textWidth: text ? round(text.getBoundingClientRect().width) : 0,
      children: post.children.length,
      ours: list(post, "*").filter(ours).length,
    };
  });
  const pageSize = (): [number, number] => [Number(doc.documentElement.scrollWidth) || 0, Number(doc.documentElement.scrollHeight) || 0];

  const failures: string[] = [];
  const FIELDS = ["width", "height", "textWidth", "children"] as const;
  const compare = (a: ProbeRow[], b: ProbeRow[], whatA: string, whatB: string) => {
    a.forEach((ra, i) => {
      const rb = b[i];
      if (!rb) return;
      FIELDS.forEach((f) => {
        if (ra[f] !== rb[f]) failures.push('Post "' + ra.key + '": ' + f + " is " + ra[f] + " " + whatA + " and " + rb[f] + " " + whatB + ".");
      });
    });
  };

  // 4. A: as the reader sees it · B: with the layer hidden · C: again after a few seconds
  const shownBefore = pageSize();
  const A = measure();
  const layers = list(doc, "fedo-layer") as HTMLElement[];
  const old = layers.map((l) => [l.style.getPropertyValue("display"), typeof l.style.getPropertyPriority === "function" ? l.style.getPropertyPriority("display") : ""]);
  layers.forEach((l) => l.style.setProperty("display", "none", "important"));
  let B: ProbeRow[] = A, hidden: [number, number] = shownBefore;
  try {
    B = measure();
    hidden = pageSize();
  } finally {
    layers.forEach((l, i) => {
      const was = old[i] || ["", ""];
      if (was[0]) l.style.setProperty("display", was[0] || "", was[1] || ""); else l.style.removeProperty("display");
    });
  }
  const shown = pageSize();

  const seconds = typeof o.seconds === "number" && o.seconds >= 0 ? o.seconds : 3;
  return new Promise<void>((resolve) => { setTimeout(resolve, seconds * 1000); }).then(() => {
    const C = measure();

    // 5. the verdict
    if (!posts.length) failures.push("No post found on this page (nothing carries data-fedo-id and the selector matched nothing).");
    compare(A, B, "with the layer shown", "with the layer hidden");
    compare(A, C, "at first", "after " + seconds + " s (the post changed after the first paint)");
    A.forEach((r) => {
      if (r.ours > 0) failures.push('Post "' + r.key + '": ' + r.ours + " element(s) of ours (fedo-*) sit inside the post.");
    });
    const same = (x: [number, number], y: [number, number]) => x[0] === y[0] && x[1] === y[1];
    if (!same(shownBefore, hidden) || !same(shown, hidden)) {
      failures.push("The page size differs: " + shown[0] + " x " + shown[1] + " with the layer shown (" + shownBefore[0] + " x " + shownBefore[1] +
        " before the test), " + hidden[0] + " x " + hidden[1] + " with the layer hidden.");
    }

    const result: ProbeResult = { pass: false, failures, rows: A, page: { shown, hidden } };
    if (o.baseline) {
      const before: Record<string, ProbeRow> = {};
      o.baseline.forEach((r) => { if (r && typeof r.key === "string" && !(("k:" + r.key) in before)) before["k:" + r.key] = r; });
      const seen: Record<string, boolean> = {};
      let matched = 0;
      A.forEach((r) => {
        const b = before["k:" + r.key];
        if (!b || seen["k:" + r.key]) return;
        seen["k:" + r.key] = true;
        matched++;
        (["width", "height", "textWidth"] as const).forEach((f) => {
          if (Math.abs(r[f] - Number(b[f])) > 0.5) failures.push('Post "' + r.key + '": ' + f + " is " + r[f] + " now and was " + b[f] + " in the baseline.");
        });
      });
      result.matched = matched;
      if (matched === 0) failures.push("No post in common with the baseline: nothing was compared.");
    }
    result.pass = failures.length === 0;
    return result;
  });
}

/** An expression that evaluates to the probe function; paste `await (<this text>)({ … })` into a console. */
export const PROBE_PASTE: string = "(() => { const __name = (f) => f; return (" + String(contraLayoutProbe) + "); })()";
