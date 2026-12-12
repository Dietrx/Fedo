/**
 * Contra round 2: folding a LATER verdict for the same media entry into an earlier one (a single-picture look or video stills that
 * arrive after the analyzer's own verdict). Pure leaf: imports only `@contracts`, so the glue can bundle it without the rest of ai/.
 *
 * Tier order (contracts `mediaTier`): fact > said > estimate > none > unchecked. A higher tier is never replaced by a lower one.
 * Two estimates AGREE: the result carries `looks: 2` and `second` = who the later check was. The CALLER guarantees that the two
 * come from different checks (the glue folds each source once, always starting from the analyzer's raw verdict).
 */
import { MEDIA_TIER_RANK, mediaTier, type MediaVerdict } from "@contracts";

/** Folds a LATER verdict for the same media entry into an earlier one. A higher tier is never replaced by a lower one. */
export function mergeVerdicts(earlier: MediaVerdict | undefined, later: MediaVerdict): MediaVerdict {
  if (!earlier) return later;
  const te = mediaTier(earlier);
  const tl = mediaTier(later);
  // No answer never replaces anything.
  if (tl === "unchecked") return earlier;
  // Stronger evidence wins; it describes the entry the earlier verdict was about.
  if (MEDIA_TIER_RANK[tl] > MEDIA_TIER_RANK[te]) return { ...later, mediaIndex: earlier.mediaIndex, type: earlier.type };
  if (te === "estimate" && tl === "estimate") {
    const merged: MediaVerdict = {
      ...earlier,
      aiScore: Math.max(earlier.aiScore, later.aiScore),
      looks: 2,
      // `provider` stays the FIRST check's; "vision" + "vision" stays visible as two looks by models of one provider.
      second: earlier.second ?? later.provider,
    };
    // `recheck` belongs to a one-look estimate (contracts): two checks agreed, so nothing is left to ask for.
    delete merged.recheck;
    const reason = later.reason ?? earlier.reason;
    if (reason !== undefined) merged.reason = reason;
    return merged;
  }
  // Same tier (fact, said, none) or a lower later one: a later "no signs" erases neither a statement nor a first estimate.
  return earlier;
}
