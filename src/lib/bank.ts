// Item bank and exam profile: schemas plus the validator that refuses a bad bank.
//
// Pure module (no fs, no server-only): the app, the CLI and node:test all use it.
// The bank is a set of JSON files in the subject folder (bank/*.json). It is the
// user's file, reviewed and edited by hand; the app never changes it.

import { z } from "zod";

export const DEFAULT_ANSWER_CHARS = 500;
export const MIN_POINTS = 3;
export const MAX_POINTS = 6;
export const ITEM_TYPES = ["tfu", "quote", "essay", "calc"] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const TYPE_LABEL: Record<ItemType, string> = {
  tfu: "True / false / uncertain",
  quote: "Quote analysis",
  essay: "Short essay",
  calc: "Calculation",
};

export const ID_RE = /^[A-Za-z0-9._-]{1,80}$/;
export const verdictSchema = z.enum(["T", "F", "U"]);
export type Verdict = z.infer<typeof verdictSchema>;

// ---------------------------------------------------------------------------
// Exam profile (exam.yaml)
// ---------------------------------------------------------------------------
const topicSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
  name: z.string().min(1),
  weight: z.number().positive().default(1),
});

const mixSchema = z
  .object({
    tfu: z.number().int().min(0).default(0),
    quote: z.number().int().min(0).default(0),
    essay: z.number().int().min(0).default(0),
    calc: z.number().int().min(0).default(0),
  })
  .refine((m) => m.tfu + m.quote + m.essay + m.calc > 0, "The mock mix needs at least one item");

export const examSchema = z.object({
  title: z.string().min(1),
  answer_chars: z.number().int().min(50).max(2000).default(DEFAULT_ANSWER_CHARS),
  mock: z.object({
    minutes: z.number().int().min(1).max(300),
    mix: mixSchema,
  }),
  drill_size: z.number().int().min(1).max(20).default(5),
  topics: z.array(topicSchema).min(1),
  generate: z
    .object({
      per_type: z
        .object({
          tfu: z.number().int().min(0).default(0),
          quote: z.number().int().min(0).default(0),
          essay: z.number().int().min(0).default(0),
          calc: z.number().int().min(0).default(0),
        })
        .default({ tfu: 10, quote: 10, essay: 6, calc: 6 }),
      guidance: z.string().default(""),
    })
    .default({ per_type: { tfu: 10, quote: 10, essay: 6, calc: 6 }, guidance: "" }),
});
export type ExamProfile = z.infer<typeof examSchema>;
export type Mix = ExamProfile["mock"]["mix"];

// ---------------------------------------------------------------------------
// Items. Loose shape here; the validator applies the rules that need context
// (the answer box from exam.yaml, unique ids across files, known topics).
// ---------------------------------------------------------------------------
const base = {
  id: z.string().regex(ID_RE),
  topic: z.string().min(1),
  stem: z.string().min(1),
  /** "verdict + one mechanism" model answer; must fit the answer box. */
  model: z.string().min(1),
  points: z.array(z.string().min(1)),
  /** Where in the user's notes this comes from, e.g. "notes.md#confidence-intervals". */
  source: z.string().optional(),
  /** Optional extra explanation, not needed for the marks. */
  more: z.string().optional(),
};

const tfuSchema = z.object({
  ...base,
  type: z.literal("tfu"),
  verdict: verdictSchema.optional(),
  alsoAccept: verdictSchema.optional(),
});
const quoteSchema = z.object({
  ...base,
  type: z.literal("quote"),
  excerpt: z.string().min(1),
  /** "fictional excerpt" or "public domain: <where it is from>". */
  excerptLabel: z.string().min(1),
  verdict: verdictSchema.optional(),
  alsoAccept: verdictSchema.optional(),
});
const essaySchema = z.object({ ...base, type: z.literal("essay") });
const calcSchema = z.object({
  ...base,
  type: z.literal("calc"),
  answer: z.number().optional(),
  tolerance: z.number().min(0).optional(),
  unit: z.string().optional(),
});

export const itemSchema = z.discriminatedUnion("type", [tfuSchema, quoteSchema, essaySchema, calcSchema]);
export type Item = z.infer<typeof itemSchema>;

export const bankFileSchema = z.object({
  schema: z.literal(1),
  items: z.array(itemSchema),
});
export type BankFile = z.infer<typeof bankFileSchema>;

export interface Bank {
  items: Item[];
}

/** Items that take a T/F/U verdict. */
export function hasVerdict(item: Item): item is Extract<Item, { type: "tfu" | "quote" }> {
  return (item.type === "tfu" || item.type === "quote") && !!item.verdict;
}

export const VERDICT_NAME: Record<Verdict, string> = { T: "True", F: "False", U: "Uncertain" };

// ---------------------------------------------------------------------------
// Validator (the port of the original build script's refusal rules)
// ---------------------------------------------------------------------------
export interface ValidationResult {
  ok: boolean;
  errors: string[];
  bank: Bank;
}

/**
 * Validate every bank file against the exam profile. Refuses (ok: false) on:
 * a file that does not parse, a duplicate id (across all files), a model answer
 * longer than the answer box, a T/F/U item without a verdict, a calc item
 * without answer and tolerance, a missing source reference, a marking-point
 * count outside 3-6, an unknown topic, or a quote item whose excerpt is not
 * labeled as fictional or public domain.
 */
export function validateBank(files: { name: string; data: unknown }[], exam: ExamProfile): ValidationResult {
  const errors: string[] = [];
  const items: Item[] = [];
  const seen = new Map<string, string>();
  const topics = new Set(exam.topics.map((t) => t.id));

  for (const f of files) {
    const r = bankFileSchema.safeParse(f.data);
    if (!r.success) {
      for (const i of r.error.issues) errors.push(`${f.name}: ${i.path.join(".") || "(root)"}: ${i.message}`);
      continue;
    }
    for (const it of r.data.items) {
      const tag = `${f.name}/${it.id}`;
      const prev = seen.get(it.id);
      if (prev) errors.push(`${tag}: duplicate id (also in ${prev}); it would share another item's saved answer`);
      seen.set(it.id, f.name);
      if (it.model.length > exam.answer_chars)
        errors.push(`${tag}: model answer is ${it.model.length} characters, over the ${exam.answer_chars}-character box`);
      if (it.type === "tfu" && !it.verdict) errors.push(`${tag}: T/F/U item has no verdict`);
      if (it.type === "calc" && (typeof it.answer !== "number" || typeof it.tolerance !== "number"))
        errors.push(`${tag}: calc item needs a numeric answer and a tolerance`);
      if (!it.source || !it.source.trim()) errors.push(`${tag}: no source reference (where in your notes is this from?)`);
      if (it.points.length < MIN_POINTS || it.points.length > MAX_POINTS)
        errors.push(`${tag}: ${it.points.length} marking points; use ${MIN_POINTS} to ${MAX_POINTS}`);
      if (!topics.has(it.topic)) errors.push(`${tag}: topic "${it.topic}" is not in exam.yaml`);
      if ("alsoAccept" in it && it.alsoAccept && !it.verdict) errors.push(`${tag}: alsoAccept without a verdict`);
      if (it.type === "quote" && !/^(fictional excerpt|public domain: .+)$/i.test(it.excerptLabel.trim()))
        errors.push(`${tag}: excerptLabel must be "fictional excerpt" or "public domain: <source>"`);
      items.push(it);
    }
  }
  if (files.length === 0) errors.push("no bank files found");
  return { ok: errors.length === 0, errors, bank: { items } };
}

export function itemIndex(bank: Bank): Map<string, Item> {
  return new Map(bank.items.map((i) => [i.id, i]));
}

export function topicName(exam: ExamProfile, id: string): string {
  return exam.topics.find((t) => t.id === id)?.name ?? id;
}

export function mixTotal(mix: Mix): number {
  return mix.tfu + mix.quote + mix.essay + mix.calc;
}

/** Numeric answer check for calc items: within the item's tolerance. */
export function numberRight(item: Item, raw: string | null | undefined): boolean {
  if (item.type !== "calc" || typeof item.answer !== "number" || typeof item.tolerance !== "number") return false;
  if (raw == null) return false;
  const cleaned = raw.replace(/[,\s%$]/g, "");
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(cleaned)) return false;
  return Math.abs(Number(cleaned) - item.answer) <= item.tolerance + 1e-12;
}
