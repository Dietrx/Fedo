/**
 * Contra round 2: `mergeVerdicts` (ai/media-rank.ts). A later verdict for the same media entry is folded into an earlier
 * one; a higher tier is never replaced by a lower one, and two estimates agree (`looks: 2`). No network.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { MEDIA_TIER_RANK, mediaTier, type MediaTier, type MediaVerdict } from "@contracts";
import { mergeVerdicts } from "../media-rank";

const TIERS: MediaTier[] = ["fact", "said", "estimate", "none", "unchecked"];

/** One verdict per tier; `tag` makes earlier and later tellable apart. */
function make(tier: MediaTier, tag: string, over: Partial<MediaVerdict> = {}): MediaVerdict {
  const base: Record<MediaTier, MediaVerdict> = {
    fact: { mediaIndex: 0, type: "image", aiScore: 1, label: "likely_ai", reason: `label ${tag}`, provider: "platform-label" },
    said: { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision", said: { by: "author", quote: `#aiart ${tag}` } },
    estimate: { mediaIndex: 0, type: "image", aiScore: 0.7, label: "possible_ai", reason: `six fingers ${tag}`, provider: "vision" },
    none: { mediaIndex: 0, type: "image", aiScore: 0.1, label: "no_signs", provider: "vision" },
    unchecked: { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision" },
  };
  return { ...base[tier], ...over };
}

test("the fixtures are what they claim to be", () => {
  for (const tier of TIERS) assert.equal(mediaTier(make(tier, "x")), tier);
});

test("no earlier verdict → the later one, as it is", () => {
  for (const tier of TIERS) {
    const later = make(tier, "later");
    assert.equal(mergeVerdicts(undefined, later), later);
  }
});

test("every pair of the five tiers follows the rules (25 cases)", () => {
  let cases = 0;
  for (const te of TIERS) {
    for (const tl of TIERS) {
      cases++;
      // The later verdict is about the same entry but arrives with its own index and type (a single-picture check answers with 0 / "image").
      const earlier = make(te, "earlier", { mediaIndex: 3, type: "video" });
      const later = make(tl, "later", { mediaIndex: 0, type: "image" });
      const before = [structuredClone(earlier), structuredClone(later)];
      const got = mergeVerdicts(earlier, later);
      const name = `${te} then ${tl}`;

      if (tl === "unchecked") {
        assert.deepEqual(got, earlier, name);
      } else if (MEDIA_TIER_RANK[tl] > MEDIA_TIER_RANK[te]) {
        assert.deepEqual(got, { ...later, mediaIndex: 3, type: "video" }, name);
      } else if (te === "estimate" && tl === "estimate") {
        assert.deepEqual(got, { ...earlier, aiScore: 0.7, reason: "six fingers later", looks: 2, second: "vision" }, name);
      } else {
        assert.deepEqual(got, earlier, name);
      }
      // A higher tier is never replaced by a lower one.
      assert.ok(MEDIA_TIER_RANK[mediaTier(got)] >= MEDIA_TIER_RANK[te], `${name}: the tier went down`);
      // The entry stays the earlier one's.
      assert.equal(got.mediaIndex, 3, name);
      assert.equal(got.type, "video", name);
      // Never mutates its arguments.
      assert.deepEqual([earlier, later], before, `${name}: an argument was changed`);
    }
  }
  assert.equal(cases, 25);
});

test("estimate + estimate: looks 2, the later reason, the earlier provider, the higher score", () => {
  const first = make("estimate", "first", { aiScore: 0.6 });
  const sameModel = mergeVerdicts(first, make("estimate", "second", { aiScore: 0.7 }));
  assert.equal(sameModel.looks, 2);
  assert.equal(sameModel.reason, "six fingers second");
  assert.equal(sameModel.provider, "vision");
  assert.equal(sameModel.second, "vision"); // the same model asked twice stays visible
  assert.equal(sameModel.aiScore, 0.7);
  assert.equal(sameModel.label, "possible_ai");

  const detector: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 0.95, label: "possible_ai", provider: "detector" };
  const twoTools = mergeVerdicts(first, detector);
  assert.equal(twoTools.looks, 2);
  assert.equal(twoTools.provider, "vision");
  assert.equal(twoTools.second, "detector");
  assert.equal(twoTools.aiScore, 0.95);
  assert.equal(twoTools.reason, "six fingers first"); // the detector has no reason → the earlier one stays

  // The lower later score never lowers the earlier one.
  assert.equal(mergeVerdicts(make("estimate", "a", { aiScore: 0.8 }), make("estimate", "b", { aiScore: 0.55 })).aiScore, 0.8);
});

test("two estimates without any reason carry no `reason` key", () => {
  const a: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 0.9, label: "possible_ai", provider: "detector" };
  const b: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 0.6, label: "possible_ai", provider: "detector" };
  const got = mergeVerdicts(a, b);
  assert.equal("reason" in got, false);
  assert.deepEqual(got, { ...a, looks: 2, second: "detector" });
});

test("looks 2 + another estimate stays 2 and keeps its `second`", () => {
  const agreed = make("estimate", "first", { looks: 2, second: "detector" });
  const got = mergeVerdicts(agreed, make("estimate", "third"));
  assert.equal(got.looks, 2);
  assert.equal(got.second, "detector");
  assert.equal(got.provider, "vision");
});

test("said + fact → fact; fact + said → fact", () => {
  assert.equal(mediaTier(mergeVerdicts(make("said", "a"), make("fact", "b"))), "fact");
  const fact = make("fact", "a");
  assert.equal(mergeVerdicts(fact, make("said", "b")), fact);
});

test("a later 'no signs' erases neither a statement nor a first estimate", () => {
  const said = make("said", "a");
  assert.equal(mergeVerdicts(said, make("none", "b")), said);

  const estimate = make("estimate", "a");
  const kept = mergeVerdicts(estimate, make("none", "b"));
  assert.equal(kept, estimate);
  assert.equal(kept.looks, undefined); // unchanged: one look, a quiet panel line

  const one = make("estimate", "a", { looks: 1 });
  assert.equal(mergeVerdicts(one, make("none", "b")).looks, 1);
});

test("a later estimate replaces 'no signs' and starts with its own looks", () => {
  const got = mergeVerdicts(make("none", "a", { mediaIndex: 2 }), make("estimate", "b", { looks: 1 }));
  assert.equal(got.label, "possible_ai");
  assert.equal(got.looks, 1);
  assert.equal(got.mediaIndex, 2);
});

test("a platform verdict that is not a label of AI counts as no answer", () => {
  // contracts: provider "platform-label" without "likely_ai" is tier "unchecked"
  const odd: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 0, label: "no_signs", provider: "platform-label" };
  const estimate = make("estimate", "a");
  assert.equal(mergeVerdicts(estimate, odd), estimate);
});

test("inputs are deep-equal to clones taken before the call", () => {
  const earlier = make("estimate", "a", { said: undefined });
  const later = make("estimate", "b");
  const clones = [structuredClone(earlier), structuredClone(later)];
  const got = mergeVerdicts(earlier, later);
  assert.notEqual(got, earlier);
  assert.notEqual(got, later);
  assert.deepEqual([earlier, later], clones);
});

// ── the confirm look folded into the feed look's estimate ─────────────────────────────────────────────────────────

test("look-1 estimate + confirm 'signs': looks 2, second 'vision', the confirm look's reason; `recheck` is gone", () => {
  // as buildMediaVerdicts makes it (the feed look) and as pictureVerdict makes it (the confirm look)
  const first: MediaVerdict = { mediaIndex: 1, type: "image", aiScore: 0.8, label: "possible_ai", reason: "melted fingers", provider: "vision", looks: 1, recheck: true };
  const confirm: MediaVerdict = { mediaIndex: 1, type: "image", aiScore: 0.7, label: "possible_ai", reason: "left hand: six fingers that merge at the tips", provider: "vision", looks: 1 };
  const before = structuredClone(first);
  const got = mergeVerdicts(first, confirm);
  assert.deepEqual(got, { mediaIndex: 1, type: "image", aiScore: 0.8, label: "possible_ai", reason: "left hand: six fingers that merge at the tips", provider: "vision", looks: 2, second: "vision" });
  assert.equal("recheck" in got, false, "two checks agreed: nothing is left to ask for");
  assert.deepEqual(first, before, "the earlier verdict is not changed");
  assert.equal(mediaTier(got), "estimate", "an estimate stays an estimate: it never outranks a fact or a statement");
});

test("look-1 estimate + confirm 'no signs', 'cannot tell' or no answer: the one-look estimate stands as it was", () => {
  const first: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 0.8, label: "possible_ai", reason: "melted fingers", provider: "vision", looks: 1, recheck: true };
  const noSigns: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 0.1, label: "no_signs", provider: "vision" };
  const cannotTell: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision" };
  for (const later of [noSigns, cannotTell]) {
    const got = mergeVerdicts(first, later);
    assert.equal(got, first);
    assert.deepEqual([got.looks, got.second, got.reason], [1, undefined, "melted fingers"]);
  }
  // a generator mark the confirm look read is a statement: it outranks the estimate, and carries no `recheck`
  const mark: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision", said: { by: "visible-mark", quote: "Grok" } };
  const said = mergeVerdicts(first, mark);
  assert.deepEqual([mediaTier(said), "recheck" in said, "looks" in said], ["said", false, false]);
});
