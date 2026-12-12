import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { jsonLines, writeAtomic } from "./data";
import { import2020, import2023, import2024 } from "./importers";

const { values, positionals: [task] } = parseArgs({ allowPositionals: true, options: {
  articles: { type: "string" }, labels: { type: "string" }, lang: { type: "string", default: "en" },
  out: { type: "string" }, "proxy-negatives": { type: "boolean" }, "nonempty-paragraphs": { type: "boolean" },
} });
if (!values.labels || !values.out || !["2020", "2023", "2024"].includes(task ?? "")) {
  throw new Error("Usage: tsx eval/import.ts 2020|2023|2024 --labels=FILE [--articles=DIR] [--lang=de] --out=FILE");
}
function readAnnotations(path: string) {
  if (!statSync(path).isDirectory()) return readFileSync(path, "utf8");
  if (task !== "2020") throw new Error("Expected one annotation file");
  // Select technique files only; the span-identification task omits the technique column.
  const files = readdirSync(path).filter(f => /(?:tc|technique-classification)\.labels(?:\.tsv)?$/i.test(f)).sort();
  if (!files.length) throw new Error("No technique-classification label files in " + path);
  return files.map(f => readFileSync(join(path, f), "utf8")).join("\n");
}
const labels = readAnnotations(values.labels);
const articles = new Map<string, string>();
if (task !== "2024") {
  if (!values.articles) throw new Error("Article directory required");
  for (const file of readdirSync(values.articles)) {
    const match = file.match(/^article(.+)\.txt$/);
    if (match) articles.set(match[1]!, readFileSync(join(values.articles, file), "utf8"));
  }
}
const neg = values["proxy-negatives"];
const rows = task === "2020" ? import2020(articles, labels, neg)
  : task === "2023" ? import2023(articles, labels, values.lang, neg, values["nonempty-paragraphs"])
  : import2024(JSON.parse(labels), values.lang, neg);
writeAtomic(values.out, jsonLines(rows));
console.log("Imported %d rows into %s", rows.length, values.out);
