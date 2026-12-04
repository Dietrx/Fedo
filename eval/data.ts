import { readFileSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { PLATFORM_LABELS, SIGNAL_KEYS, TOPIC_KEYS, type AnalysisInput, type Platform, type TopicKey, type IntensityLevel } from "@contracts";
import { LEVELS, type Bit } from "./metrics";

export const TEXT_KEYS = SIGNAL_KEYS.filter(k => k !== "synthetic_media");
export type TextKey = typeof TEXT_KEYS[number];
export type Labels = Partial<Record<TextKey, Bit>>;
export interface Post {
  id: string; lang: string; platform: Platform; text: string; quotedText?: string; hashtags?: string[];
  labels: Labels; level?: IntensityLevel[]; topics: TopicKey[]; note?: string;
}
export const CLASSES = ["supported", "unsupported", "unverifiable"] as const;
export interface ClaimRow { id: string; lang: string; claim: string; expected: typeof CLASSES[number]; note: string }

export function object(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === "object" && !Array.isArray(x);
}
const string = (x: unknown): x is string => typeof x === "string" && x.trim().length > 0;
const member = <T>(list: readonly T[], x: unknown): x is T => list.some(v => v === x);
function tags<T>(x: unknown, values: readonly T[]): x is T[] {
  return Array.isArray(x) && x.every(k => member(values, k)) && new Set(x).size === x.length;
}

export function isLabels(x: unknown): x is Labels {
  return object(x) && Object.entries(x).every(([k, v]) => member(TEXT_KEYS, k) && (v === 1 || v === 0));
}

export function isPost(x: unknown): x is Post {
  return object(x) && string(x.id) && string(x.lang) && string(x.text) && member(Object.keys(PLATFORM_LABELS), x.platform)
    && (x.quotedText === undefined || typeof x.quotedText === "string")
    && (x.hashtags === undefined || (Array.isArray(x.hashtags) && x.hashtags.every(string)))
    && isLabels(x.labels)
    && (x.level === undefined || (tags(x.level, LEVELS) && x.level.length > 0))
    && tags(x.topics, TOPIC_KEYS) && (x.note === undefined || typeof x.note === "string");
}
export function isClaim(x: unknown): x is ClaimRow {
  return object(x) && string(x.id) && string(x.lang) && string(x.claim) && member(CLASSES, x.expected) && string(x.note);
}

export function readRows<T extends { id: string }>(path: string, guard: (x: unknown) => x is T): T[] {
  const rows: T[] = [], ids = new Set<string>();
  for (const [i, line] of readFileSync(path, "utf8").split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    try {
      const row: unknown = JSON.parse(line);
      if (!guard(row)) throw new Error("invalid row");
      if (ids.has(row.id)) throw new Error("duplicate id " + row.id);
      ids.add(row.id);
      rows.push(row);
    } catch (e) { throw new Error(path + ":" + (i + 1) + ": " + (e as Error).message); }
  }
  return rows;
}

export function inputOf(row: Post): AnalysisInput {
  return { kind: "post", item: { id: row.id, platform: row.platform, author: { handle: "" },
    text: row.text, quotedText: row.quotedText,
    hashtags: row.hashtags ?? Array.from(row.text.matchAll(/#([\p{L}\p{N}_]+)/gu), m => m[1]!),
    media: [], scrapedAt: 0 } };
}

// Publish complete files so interrupted or concurrent writes cannot leave half a cache entry or fit.
export function writeAtomic(path: string, body: string) {
  mkdirSync(dirname(path), { recursive: true });
  const temp = path + "." + randomUUID() + ".tmp";
  writeFileSync(temp, body);
  renameSync(temp, path);
}
export function jsonLines(rows: readonly unknown[]) {
  return rows.map(r => JSON.stringify(r) + "\n").join("");
}
