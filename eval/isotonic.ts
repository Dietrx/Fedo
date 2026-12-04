import { probability, type Sample } from "./metrics";

// Equal input values must have one fitted value. Preserve their counts as weights when pooling.
export function isotonic(samples: readonly Sample[]) {
  const sorted = [...samples].sort((a, b) => a.score - b.score);
  const x: number[] = [];
  const blocks: { begin: number; n: number; positives: number }[] = [];
  for (let i = 0; i < sorted.length;) {
    const score = probability(sorted[i]!.score);
    const block = { begin: x.length, n: 0, positives: 0 };
    do {
      const label = sorted[i++]!.label;
      if (label !== 0 && label !== 1) throw new RangeError("Expected binary label");
      block.n++;
      block.positives += label;
    } while (i < sorted.length && sorted[i]!.score === score);
    x.push(score);
    while (blocks.length) {
      const prev = blocks[blocks.length - 1]!;
      if (prev.positives * block.n <= block.positives * prev.n) break;
      blocks.pop();
      block.n += prev.n;
      block.positives += prev.positives;
      block.begin = prev.begin;
    }
    blocks.push(block);
  }
  const y = new Array<number>(x.length);
  blocks.forEach((b, i) => y.fill(b.positives / b.n, b.begin, blocks[i + 1]?.begin ?? x.length));
  return { x, y, n: samples.length };
}
