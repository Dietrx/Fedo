/**
 * Renders the contract fixtures through createOverlay() in the "hud" and "strip" layouts and returns the HTML.
 * hud-strip.snapshot.json was produced by this function BEFORE the v0.3 buddy/focus work, so the test proves
 * that both existing layouts render byte-for-byte as before for the same input.
 *   regenerate (only when a change to hud/strip is intended): npx tsx ui/test/overlay-snapshot.ts > ui/test/hud-strip.snapshot.json
 */
import { FIXTURE_RESULTS, SIGNAL_KEYS, type AnalysisResult } from "@contracts";
import { installDom, shadowHtml } from "./dom-env";

/** Every technique scored, like the real analyzers do (the contract fixtures only list the loud ones). */
const full = (r: AnalysisResult): AnalysisResult => ({
  ...r,
  signals: [...r.signals, ...SIGNAL_KEYS.filter((k) => !r.signals.some((s) => s.key === k)).map((key) => ({ key, score: 0.02 }))],
});

export async function renderSnapshots(): Promise<Record<string, string>> {
  const { document } = installDom();
  const { createOverlay } = await import("../index");
  const out: Record<string, string> = {};
  const results = [...FIXTURE_RESULTS, ...FIXTURE_RESULTS.map(full).map((r) => ({ ...r, itemId: `${r.itemId}-full` }))];
  for (const r of results) {
    for (const layout of ["hud", "strip"] as const) {
      document.body.innerHTML = "";
      const anchor = document.createElement("article");
      anchor.innerHTML = `<div class="author">Name <span class="handle">@handle</span></div><div class="text">post</div>`;
      document.body.appendChild(anchor);
      const overlay = createOverlay({ theme: "dark", layout, stats: false, minScore: 0.5 });
      overlay.render(r.itemId, anchor, { status: "done", result: r });
      if (layout === "hud") {
        out[`hud:${r.itemId}`] = shadowHtml(document.querySelector("fedo-hud")!);
      } else {
        const host = anchor.querySelector("fedo-overlay")!;
        out[`strip:${r.itemId}`] = shadowHtml(host);
        // open the panel like a reader would
        host.shadowRoot!.querySelector<HTMLElement>("[data-toggle]")?.dispatchEvent(new (globalThis as unknown as { window: { Event: typeof Event } }).window.Event("click"));
        out[`strip-open:${r.itemId}`] = shadowHtml(anchor.querySelector("fedo-overlay")!);
      }
      overlay.render(`${r.itemId}:err`, anchor, { status: "error", message: "x" });
      out[`${layout}:error`] = layout === "hud" ? shadowHtml(document.querySelector("fedo-hud")!) : shadowHtml(anchor.querySelectorAll("fedo-overlay")[1]!);
      overlay.clear();
    }
  }
  return out;
}

if (process.argv[1]?.endsWith("overlay-snapshot.ts")) {
  renderSnapshots().then((s) => process.stdout.write(JSON.stringify(s, null, 1) + "\n"));
}
