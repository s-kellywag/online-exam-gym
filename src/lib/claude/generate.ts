// Generate bank items from the user's own notes with the Claude API.
// One request per batch of one item type; the notes go in as a cached document
// block so later batches reuse them. Output is checked by the same validator as
// a hand-written bank before anything is written.

import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { MAX_POINTS, MIN_POINTS, TYPE_LABEL, type ExamProfile, type Item, type ItemType } from "../bank.ts";
import { ClaudeError, FALLBACK_BETA, modelId, parsedOrThrow, type ClaudeLike } from "./client.ts";

/** Items per request: small enough that thinking plus output fits in max_tokens. */
export const BATCH_SIZE = 4;

export interface Notes {
  /** File name, used in source references ("notes.md#heading"). */
  name: string;
  text?: string;
  /** A PDF the user owns, base64. */
  pdfBase64?: string;
}

const common = {
  topic: z.string(),
  stem: z.string(),
  model: z.string(),
  points: z.array(z.string()),
  source: z.string(),
};
const verdict = z.enum(["T", "F", "U"]);

export const genSchemas = {
  tfu: z.object({ items: z.array(z.object({ ...common, verdict })) }),
  quote: z.object({
    items: z.array(z.object({ ...common, excerpt: z.string(), verdict: verdict.nullable() })),
  }),
  essay: z.object({ items: z.array(z.object(common)) }),
  calc: z.object({
    items: z.array(z.object({ ...common, answer: z.number(), tolerance: z.number(), unit: z.string() })),
  }),
} as const;

const TYPE_RULES: Record<ItemType, string> = {
  tfu:
    'True / false / uncertain. The stem is one claim. "verdict" is T, F or U. Use U only when the ' +
    "answer genuinely depends on something the claim leaves open, and say what in the model answer.",
  quote:
    "Quote analysis. Write a short news-style excerpt (40-90 words) that you INVENT; it will be labeled " +
    '"fictional excerpt". Use invented outlets and invented people only (no real names, brands or ' +
    'organizations). The stem asks the learner to assess the excerpt with the notes\' ideas. "verdict" ' +
    "is T/F/U when the stem asks whether the excerpt's claim holds, otherwise null.",
  essay: "Short essay. The stem asks for an explanation or comparison that fits the answer box.",
  calc:
    'Calculation. The stem gives every number needed. "answer" is the numeric result, "tolerance" an ' +
    "absolute tolerance for rounding, \"unit\" a short unit or empty. The model answer shows the working " +
    "in one line and ends with one line interpreting the result in words.",
};

export function generatePrompt(exam: ExamProfile, type: ItemType, count: number, avoid: string[]): string {
  const topics = exam.topics.map((t) => `- ${t.id}: ${t.name} (weight ${t.weight})`).join("\n");
  return `Write ${count} exam items of type "${type}" (${TYPE_LABEL[type]}) from the notes above.

Exam: ${exam.title}. Answers are typed into a box of at most ${exam.answer_chars} characters.

Topics (use the id in "topic"; spread items roughly by weight):
${topics}

Rules for every item:
- Test only what the notes teach. Do not import facts the notes do not contain.
- "model": a model answer of at most ${exam.answer_chars} characters in the "verdict + one mechanism" style:
  lead with the verdict or the direct answer, then the single mechanism that justifies it. No lists,
  no hedging, no second mechanism.
- "points": ${MIN_POINTS} to ${MAX_POINTS} marking points, each one idea an examiner can tick, in the order a
  good answer makes them.
- "source": where in the notes the item comes from, as "<file>#<heading-slug>" for text notes or
  "<file> p.<page>" for a PDF, so the learner can check it.
- No real people, organizations or brands anywhere.
- ${TYPE_RULES[type]}
${exam.generate.guidance ? `\nThe learner's extra guidance:\n${exam.generate.guidance}\n` : ""}${
    avoid.length ? `\nDo not repeat these existing stems:\n${avoid.map((s) => `- ${s}`).join("\n")}\n` : ""
  }`;
}

export function buildGenerateRequest(notes: Notes, exam: ExamProfile, type: ItemType, count: number, avoid: string[] = []) {
  const doc = notes.pdfBase64
    ? {
        type: "document" as const,
        source: { type: "base64" as const, media_type: "application/pdf" as const, data: notes.pdfBase64 },
        title: notes.name,
        cache_control: { type: "ephemeral" as const },
      }
    : {
        type: "document" as const,
        source: { type: "text" as const, media_type: "text/plain" as const, data: notes.text ?? "" },
        title: notes.name,
        cache_control: { type: "ephemeral" as const },
      };
  return {
    model: modelId(),
    max_tokens: 16000,
    betas: [FALLBACK_BETA],
    fallbacks: "default" as const,
    output_config: { effort: "high" as const, format: betaZodOutputFormat(genSchemas[type]) },
    system:
      "You write exam practice items from a learner's own notes. You are exact about facts and " +
      "arithmetic, and every model answer fits the answer box.",
    messages: [{ role: "user" as const, content: [doc, { type: "text" as const, text: generatePrompt(exam, type, count, avoid) }] }],
  };
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "x";
}

/** Turn raw generated items into bank items with stable, unique ids. */
export function toBankItems(type: ItemType, raw: unknown[], takenIds: Set<string>): Item[] {
  const out: Item[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    const topic = String(r.topic ?? "");
    let n = 1;
    let id = `${type}.${slug(topic)}.${n}`;
    while (takenIds.has(id)) id = `${type}.${slug(topic)}.${++n}`;
    takenIds.add(id);
    const base = {
      id,
      topic,
      stem: String(r.stem ?? ""),
      model: String(r.model ?? ""),
      points: (r.points as string[]) ?? [],
      source: String(r.source ?? ""),
    };
    if (type === "tfu") out.push({ ...base, type, verdict: r.verdict as "T" | "F" | "U" });
    else if (type === "quote")
      out.push({
        ...base,
        type,
        excerpt: String(r.excerpt ?? ""),
        excerptLabel: "fictional excerpt",
        ...(r.verdict ? { verdict: r.verdict as "T" | "F" | "U" } : {}),
      });
    else if (type === "essay") out.push({ ...base, type });
    else
      out.push({
        ...base,
        type,
        answer: Number(r.answer),
        tolerance: Number(r.tolerance),
        ...(r.unit ? { unit: String(r.unit) } : {}),
      });
  }
  return out;
}

/** Generate `count` items of one type, in batches. */
export async function generateItems(
  client: ClaudeLike,
  notes: Notes,
  exam: ExamProfile,
  type: ItemType,
  count: number,
  existing: Item[] = [],
): Promise<Item[]> {
  const taken = new Set(existing.map((i) => i.id));
  const avoid = existing.filter((i) => i.type === type).map((i) => i.stem.slice(0, 120));
  const out: Item[] = [];
  while (out.length < count) {
    const n = Math.min(BATCH_SIZE, count - out.length);
    const reply = await client.beta.messages.parse(buildGenerateRequest(notes, exam, type, n, avoid) as never);
    const parsed = genSchemas[type].safeParse(parsedOrThrow(reply, `write ${type} items`));
    if (!parsed.success) throw new ClaudeError(`Claude's ${type} items did not match the expected shape.`);
    if (parsed.data.items.length === 0) throw new ClaudeError(`Claude returned no ${type} items.`);
    const items = toBankItems(type, parsed.data.items, taken);
    out.push(...items);
    avoid.push(...items.map((i) => i.stem.slice(0, 120)));
  }
  return out.slice(0, count);
}
