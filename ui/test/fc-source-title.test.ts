/**
 * The fact-check card's source titles (ui/factcheck-card.ts `safeSources`): a provider title cut mid-word ("… in View f")
 * ends in "…" instead of a stray letter; an upper-case last word ("Vitamin C") and a one-letter title stay as they are.
 *   node --max-old-space-size=768 --import tsx --test ui/test/fc-source-title.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { safeSources } from "../factcheck-card";

test("a source title cut mid-word ends in … instead of a stray letter", () => {
  const [a, b, c] = safeSources([
    { title: "NASA - China's Wall Less Great in View f", url: "https://www.nasa.gov/x" },
    { title: "Vitamin C", url: "https://b.example/" },
    { title: "f", url: "https://c.example/" },
  ]);
  assert.equal(a!.title, "NASA - China's Wall Less Great in View…");
  assert.equal(b!.title, "Vitamin C");
  assert.equal(c!.title, "f");
});
