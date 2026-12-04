import { object, type Labels, type Post } from "./data";
import { mapTechnique, semeval2020, semeval2023, semeval2024 } from "./mapping";

export type Articles = ReadonlyMap<string, string>;
type Mapping = typeof semeval2020;

function project(mapping: Mapping, names: string[], proxyNegatives: boolean): Labels {
  const labels: Labels = {};
  if (proxyNegatives) for (const key of Object.values(mapping)) if (key) labels[key] = 0;
  for (const name of names) {
    const key = mapTechnique(mapping, name);
    if (key) labels[key] = 1;
  }
  return labels;
}

function article(articles: Articles, id: string) {
  const text = articles.get(id);
  if (!text?.trim()) throw new Error("Missing article " + id);
  return text;
}

function tsv(data: string) {
  return data.split(/\r?\n/).filter(line => line.trim()).map(line => line.split("\t"));
}

export function import2020(articles: Articles, annotations: string, proxyNegatives = false): Post[] {
  const grouped = new Map<string, Set<string>>();
  const lengths = new Map<string, number>();
  for (const fields of tsv(annotations)) {
    const [id, name, start, end] = fields;
    if (fields.length !== 4 || !id || !name || !/^\d+$/.test(start!) || !/^\d+$/.test(end!)) throw new Error("Expected article, technique, start, end");
    // Shared-task offsets count Unicode code points; JS string.length counts UTF-16 code units.
    if (!lengths.has(id)) lengths.set(id, Array.from(article(articles, id)).length);
    if (+end! <= +start! || +end! > lengths.get(id)!) throw new Error("Invalid span in article " + id);
    const names = grouped.get(id) ?? new Set<string>();
    names.add(name);
    grouped.set(id, names);
  }
  return Array.from(grouped, ([id, names]) => ({
    id: "se20-" + id, lang: "en", platform: "web", text: article(articles, id), topics: [],
    labels: project(semeval2020, [...names], proxyNegatives), note: [...names].join("; "),
  }));
}

export function import2023(articles: Articles, annotations: string, lang: string, proxyNegatives = false, nonempty = false): Post[] {
  const rows = new Map<string, { text: string; names: Set<string> }>();
  const paragraphs = new Map<string, string[]>();
  for (const fields of tsv(annotations)) {
    const [id, paragraph, names] = fields;
    if (fields.length < 2 || fields.length > 3 || !id || !/^[1-9]\d*$/.test(paragraph!)) throw new Error("Expected article, paragraph number, techniques");
    if (!paragraphs.has(id)) {
      const lines = article(articles, id).split(/\r?\n/);
      paragraphs.set(id, nonempty ? lines.filter(line => line.trim()) : lines);
    }
    const text = paragraphs.get(id)![Number(paragraph) - 1];
    if (!text?.trim()) throw new Error("Missing paragraph " + paragraph + " in " + id + "; check paragraph numbering");
    const key = ["se23", lang, id, paragraph].join("-");
    const row = rows.get(key) ?? { text, names: new Set<string>() };
    for (const name of (names ?? "").split(",").map(s => s.trim()).filter(Boolean)) row.names.add(name);
    rows.set(key, row);
  }
  return Array.from(rows, ([id, { text, names }]) => ({
    id, lang, platform: "web", text, topics: [], labels: project(semeval2023, [...names], proxyNegatives), note: [...names].join("; "),
  }));
}

export function import2024(data: unknown, lang: string, proxyNegatives = false): Post[] {
  if (!Array.isArray(data)) throw new Error("Expected a JSON array of labelled memes");
  const ids = new Set<string>();
  return data.map((x: unknown) => {
    if (!object(x) || !(typeof x.id === "string" && x.id.trim() || Number.isSafeInteger(x.id)) ||
      typeof x.text !== "string" || !x.text.trim() || !Array.isArray(x.labels) || !x.labels.every(l => typeof l === "string")) {
      throw new Error("Expected meme id, nonempty text and labels array");
    }
    const id = "se24-" + lang + "-" + x.id;
    if (ids.has(id)) throw new Error("Duplicate meme " + id);
    ids.add(id);
    return { id, lang, platform: "web", text: x.text, topics: [], labels: project(semeval2024, x.labels, proxyNegatives), note: x.labels.join("; ") };
  });
}
