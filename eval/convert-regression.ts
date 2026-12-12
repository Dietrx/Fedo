// The source cases contain hand-written assertions. An omitted signal has no known label.
import { CASES } from "../ai/dev/cases";
import { jsonLines, writeAtomic, type Post, type Labels } from "./data";

const rows = CASES.filter(c => !c.jevOnly).map(({ item, expect, reject, level }): Post => {
  const labels: Labels = {};
  for (const key of expect) if (key !== "synthetic_media") labels[key] = 1;
  for (const key of reject) if (key !== "synthetic_media") labels[key] = 0;
  return { id: item.id, lang: /WACHT AUF|#depol/.test(item.text) ? "de" : "en", platform: item.platform,
    text: item.text, quotedText: item.quotedText, hashtags: item.hashtags, labels, level, topics: [],
    note: "Only the original expect/reject assertions are labelled." };
});
writeAtomic("eval/gold/regression.jsonl", jsonLines(rows));
console.log("Converted %d local regression cases.", rows.length);
