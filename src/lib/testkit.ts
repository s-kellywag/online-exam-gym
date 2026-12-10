// Shared fixtures for node:test. Synthetic content only.
import type { ExamProfile, Item } from "./bank.ts";
import { examSchema } from "./bank.ts";

export const EXAM: ExamProfile = examSchema.parse({
  title: "Fixture exam",
  answer_chars: 500,
  mock: { minutes: 10, mix: { tfu: 2, quote: 1, essay: 0, calc: 1 } },
  topics: [
    { id: "alpha", name: "Alpha", weight: 2 },
    { id: "beta", name: "Beta", weight: 1 },
  ],
});

const pts = ["Point one", "Point two", "Point three"];

export function tfu(id: string, topic = "alpha", extra: Partial<Item> = {}): Item {
  return { id, type: "tfu", topic, stem: `Claim ${id}`, verdict: "F", model: "False. Because.", points: pts, source: "notes.md#a", ...extra } as Item;
}
export function quote(id: string, topic = "alpha", extra: Partial<Item> = {}): Item {
  return {
    id,
    type: "quote",
    topic,
    stem: `Assess ${id}`,
    excerpt: "An invented excerpt.",
    excerptLabel: "fictional excerpt",
    verdict: "T",
    model: "True. Because.",
    points: pts,
    source: "notes.md#b",
    ...extra,
  } as Item;
}
export function essay(id: string, topic = "beta"): Item {
  return { id, type: "essay", topic, stem: `Explain ${id}`, model: "Because.", points: pts, source: "notes.md#c" };
}
export function calc(id: string, topic = "beta", extra: Partial<Item> = {}): Item {
  return { id, type: "calc", topic, stem: `Compute ${id}`, answer: 3.92, tolerance: 0.05, model: "3.92. Because.", points: pts, source: "notes.md#d", ...extra } as Item;
}

export function file(name: string, items: unknown[]) {
  return { name, data: { schema: 1, items } };
}
