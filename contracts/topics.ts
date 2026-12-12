import type { TopicKey } from "./types";

/**
 * What an item is ABOUT. Used by the topic dashboard ("what did my feed serve me in the last months?").
 * A topic is never a technique and never raises the persuasion level.
 */
export const TOPICS: Record<TopicKey, { label: string; labelDe: string; description: string }> = {
  politics: { label: "Politics", labelDe: "Politik", description: "Parties, governments, elections, laws." },
  migration: { label: "Migration", labelDe: "Migration", description: "Migration, asylum, borders, integration." },
  climate: { label: "Climate & environment", labelDe: "Klima & Umwelt", description: "Climate change, energy, weather extremes, nature." },
  economy: { label: "Economy & work", labelDe: "Wirtschaft & Arbeit", description: "Prices, jobs, companies, inflation, housing." },
  health: { label: "Health", labelDe: "Gesundheit", description: "Medicine, vaccines, nutrition, mental health." },
  conflict: { label: "War & conflict", labelDe: "Krieg & Konflikte", description: "Wars, attacks, military, terror." },
  tech_ai: { label: "Tech & AI", labelDe: "Technik & KI", description: "Technology, AI, platforms, gadgets." },
  crypto_finance: { label: "Crypto & investing", labelDe: "Krypto & Geldanlage", description: "Crypto, trading, stocks, get-rich offers." },
  science: { label: "Science", labelDe: "Wissenschaft", description: "Research, studies, space, education." },
  society: { label: "Society & identity", labelDe: "Gesellschaft & Identität", description: "Gender, religion, crime, culture-war topics." },
  sports: { label: "Sports", labelDe: "Sport", description: "Sports, teams, matches." },
  entertainment: { label: "Entertainment", labelDe: "Unterhaltung", description: "Film, music, celebrities, games, memes." },
  lifestyle: { label: "Lifestyle", labelDe: "Lifestyle", description: "Food, travel, fashion, fitness, family." },
  other: { label: "Other", labelDe: "Sonstiges", description: "Nothing of the above." },
};
