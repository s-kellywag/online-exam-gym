// Answers, marking and results: pure logic.
//
// No server-only imports: the pages, the client components, the server actions
// and node:test all use this module.

import { z } from "zod";
import { hasVerdict, ID_RE, MAX_POINTS, numberRight, verdictSchema, type Item, type Verdict } from "./bank.ts";

/** Hard ceiling for any stored answer, whatever the exam's box (exam.yaml may set up to 2000). */
export const MAX_STORED_CHARS = 2000;
/** Most items one save may carry. */
export const MAX_SAVE_ITEMS = 100;
/** Earlier attempts kept by "Try again" (newest first). */
export const MAX_TRIES = 5;

// ---------------------------------------------------------------------------
// AI grade (structured output of lib/claude/grade.ts, stored with the answer)
// ---------------------------------------------------------------------------
export const aiGradeSchema = z.object({
  points: z.array(
    z.object({
      met: z.boolean(),
      /** The learner's own words that earn the point (empty when missed). */
      evidence: z.string(),
    }),
  ),
  verdictCorrect: z.boolean().nullable(),
  feedback: z.string(),
  model: z.string(),
  gradedAt: z.string(),
});
export type AiGrade = z.infer<typeof aiGradeSchema>;

// ---------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------
export interface Try {
  text: string;
  verdict: Verdict | null;
  got: number;
  of: number;
  /** YYYY-MM-DD */
  on: string;
}

const trySchema = z.object({
  text: z.string().max(MAX_STORED_CHARS),
  verdict: verdictSchema.nullable(),
  got: z.number().int().min(0).max(MAX_POINTS),
  of: z.number().int().min(0).max(MAX_POINTS),
  on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export const triesSchema = z.array(trySchema).max(MAX_TRIES);

/** Stored tries → Try[], dropping anything that does not parse. */
export function triesFrom(raw: unknown): Try[] {
  const r = triesSchema.safeParse(raw);
  return r.success ? r.data : [];
}

export interface Answer {
  verdict: Verdict | null;
  text: string;
  /** calc items: the number typed, as text. */
  num: string;
  checked: boolean;
  ticks: boolean[];
  tries: Try[];
  grade: AiGrade | null;
  /** ISO timestamp from the server, or null for an unsaved local edit. */
  updatedAt: string | null;
}
export type Answers = Record<string, Answer>;

export const EMPTY_ANSWER: Answer = {
  verdict: null,
  text: "",
  num: "",
  checked: false,
  ticks: [],
  tries: [],
  grade: null,
  updatedAt: null,
};

export function answerOf(answers: Answers, itemId: string): Answer {
  return answers[itemId] ?? EMPTY_ANSWER;
}

export function tickCount(a: Answer): number {
  return a.ticks.filter(Boolean).length;
}

/** Right when v is the key or the alsoAccept verdict. */
export function verdictRight(item: Item, v: Verdict | null): boolean {
  if (!v || !hasVerdict(item)) return false;
  return v === item.verdict || (!!item.alsoAccept && v === item.alsoAccept);
}

export type ItemStatus = "right" | "miss" | null;

/**
 * Unchecked → null. Checked → "right" when the verdict (if any) is right, the
 * number (calc) is within tolerance, and every marking point is ticked.
 */
export function itemStatus(item: Item, a: Answer | undefined): ItemStatus {
  if (!a || !a.checked) return null;
  const vOk = !hasVerdict(item) || verdictRight(item, a.verdict);
  const nOk = item.type !== "calc" || numberRight(item, a.num);
  return vOk && nOk && tickCount(a) >= item.points.length ? "right" : "miss";
}

export function scoreLine(item: Item, a: Answer): string {
  const got = Math.min(tickCount(a), item.points.length);
  return `${got} of ${item.points.length} points${itemStatus(item, a) === "right" ? " · full marks" : ""}`;
}

/** "Try again (blank)": archive the current attempt into tries and start blank. */
export function retryPatch(item: Item, a: Answer, today: string): Partial<Answer> {
  const attempted = a.checked || a.text.trim() !== "" || a.verdict !== null || a.num.trim() !== "";
  const prior: Try[] = attempted
    ? [
        {
          text: a.text,
          verdict: a.verdict,
          got: a.checked ? Math.min(tickCount(a), item.points.length) : 0,
          of: item.points.length,
          on: today,
        },
      ]
    : [];
  return {
    verdict: null,
    text: "",
    num: "",
    checked: false,
    ticks: [],
    grade: null,
    tries: [...prior, ...a.tries].slice(0, MAX_TRIES),
  };
}

export function tryLine(t: Try): string {
  const v = t.verdict ? `${{ T: "True", F: "False", U: "Uncertain" }[t.verdict]} · ` : "";
  return `${formatDay(t.on)}: ${v}${t.got} of ${t.of} points`;
}

// ---------------------------------------------------------------------------
// Results by topic (ported from the per-session benchmark table)
// ---------------------------------------------------------------------------
export type Band = "solid" | "review" | "priority" | "open";
export const BAND_LABEL: Record<Band, string> = {
  solid: "Solid",
  review: "Review",
  priority: "Priority",
  open: "Not finished",
};

export interface TopicRow {
  topic: string;
  n: number;
  done: number;
  pts: number;
  max: number;
  vOk: number;
  vN: number;
  pct: number;
  band: Band;
}

export const topicRowSchema = z.object({
  topic: z.string().max(40),
  n: z.number().int().min(0),
  done: z.number().int().min(0),
  pts: z.number().int().min(0),
  max: z.number().int().min(0),
  vOk: z.number().int().min(0),
  vN: z.number().int().min(0),
  pct: z.number().int().min(0).max(100),
  band: z.enum(["solid", "review", "priority", "open"]),
});

/** Not finished if any item is unmarked; Solid at ≥80% with every verdict right; Review at ≥50%; else Priority. */
export function bandOf(r: Pick<TopicRow, "n" | "done" | "pct" | "vOk" | "vN">): Band {
  if (r.done < r.n) return "open";
  if (r.pct >= 80 && r.vOk === r.vN) return "solid";
  if (r.pct >= 50) return "review";
  return "priority";
}

/**
 * Score by topic. A calc item's number counts as one extra point, so a right
 * method with a wrong number still loses marks.
 */
export function topicRows(items: Item[], answers: Answers): TopicRow[] {
  const by = new Map<string, TopicRow>();
  for (const it of items) {
    let r = by.get(it.topic);
    if (!r) {
      r = { topic: it.topic, n: 0, done: 0, pts: 0, max: 0, vOk: 0, vN: 0, pct: 0, band: "open" };
      by.set(it.topic, r);
    }
    const a = answers[it.id];
    const calcPt = it.type === "calc" ? 1 : 0;
    r.n++;
    r.max += it.points.length + calcPt;
    if (a?.checked) {
      r.done++;
      r.pts += Math.min(tickCount(a), it.points.length);
      if (calcPt && numberRight(it, a.num)) r.pts++;
      if (hasVerdict(it)) {
        r.vN++;
        if (verdictRight(it, a.verdict)) r.vOk++;
      }
    }
  }
  return [...by.values()]
    .sort((a, b) => a.topic.localeCompare(b.topic))
    .map((r) => {
      const pct = r.max ? Math.round((100 * r.pts) / r.max) : 0;
      return { ...r, pct, band: bandOf({ ...r, pct }) };
    });
}

export function allMarked(rows: TopicRow[]): boolean {
  return rows.length > 0 && rows.every((r) => r.band !== "open");
}

export function overallPct(rows: Pick<TopicRow, "pts" | "max">[]): number {
  const max = rows.reduce((s, r) => s + r.max, 0);
  return max ? Math.round((100 * rows.reduce((s, r) => s + r.pts, 0)) / max) : 0;
}

// ---------------------------------------------------------------------------
// Saving: payload validation (server) + the unsent-edit outbox merge (client)
// ---------------------------------------------------------------------------
const savePatchSchema = z.object({
  itemId: z.string().regex(ID_RE),
  verdict: verdictSchema.nullable(),
  text: z.string().max(MAX_STORED_CHARS),
  num: z.string().max(40),
  checked: z.boolean(),
  ticks: z.array(z.boolean()).max(MAX_POINTS),
  // Optional: a save without `tries` leaves the stored attempts alone.
  tries: triesSchema.optional(),
});
export const savePayloadSchema = z.array(savePatchSchema).min(1).max(MAX_SAVE_ITEMS);
export type SavePatch = z.infer<typeof savePatchSchema>;
export type SaveCheck = { ok: true; patches: SavePatch[] } | { ok: false; error: string };

/**
 * Validate a save against the bank and the exam's box: known item, a verdict
 * only on verdict items, a number only on calc items, no more ticks than points.
 */
export function checkSavePayload(items: Map<string, Item>, answerChars: number, raw: unknown): SaveCheck {
  const r = savePayloadSchema.safeParse(raw);
  if (!r.success) return { ok: false, error: "Invalid answers payload" };
  const byId = new Map<string, SavePatch>();
  for (const p of r.data) {
    const item = items.get(p.itemId);
    if (!item) return { ok: false, error: `Unknown question ${p.itemId}` };
    if (p.text.length > answerChars) return { ok: false, error: `Answer to ${p.itemId} is over the box` };
    if (p.verdict && !hasVerdict(item)) return { ok: false, error: `Question ${p.itemId} takes no verdict` };
    if (p.num && item.type !== "calc") return { ok: false, error: `Question ${p.itemId} takes no number` };
    if (p.ticks.length > item.points.length) return { ok: false, error: `Too many ticks for ${p.itemId}` };
    if (p.tries?.some((t) => t.got > t.of)) return { ok: false, error: `Bad earlier attempt for ${p.itemId}` };
    byId.set(p.itemId, p);
  }
  return { ok: true, patches: [...byId.values()] };
}

export function toPatch(itemId: string, a: Answer): SavePatch {
  return { itemId, verdict: a.verdict, text: a.text, num: a.num, checked: a.checked, ticks: a.ticks, tries: a.tries };
}

/** An edit the server has not confirmed yet (the outbox, in localStorage until confirmed). */
export interface PendingEdit {
  answer: Answer;
  /** Client clock (ms) when the edit was made. */
  at: number;
}
export type Pending = Record<string, PendingEdit>;

const pendingSchema = z.record(
  z.string().regex(ID_RE),
  z.object({
    answer: z.object({
      verdict: verdictSchema.nullable(),
      text: z.string().max(MAX_STORED_CHARS),
      num: z.string().max(40).default(""),
      checked: z.boolean(),
      ticks: z.array(z.boolean()).max(MAX_POINTS),
      tries: triesSchema.default([]),
      grade: aiGradeSchema.nullable().default(null),
      updatedAt: z.string().nullable(),
    }),
    at: z.number(),
  }),
);

export function parsePending(raw: string | null): Pending {
  if (!raw) return {};
  try {
    const r = pendingSchema.safeParse(JSON.parse(raw));
    return r.success ? r.data : {};
  } catch {
    return {};
  }
}

/**
 * Replay unsent edits over the server's answers. A local edit wins unless the
 * server copy was saved after it. Returns the merged answers and edits still to send.
 */
export function mergePending(
  server: Answers,
  pending: Pending,
  knownItems: Set<string>,
): { answers: Answers; pending: Pending } {
  const answers: Answers = { ...server };
  const keep: Pending = {};
  for (const [id, edit] of Object.entries(pending)) {
    if (!knownItems.has(id)) continue;
    const s = server[id];
    const serverMs = s?.updatedAt ? Date.parse(s.updatedAt) : NaN;
    if (!Number.isNaN(serverMs) && serverMs > edit.at) continue;
    answers[id] = { ...edit.answer, grade: s?.grade ?? edit.answer.grade, updatedAt: s?.updatedAt ?? null };
    keep[id] = edit;
  }
  return { answers, pending: keep };
}

/** After a save: drop the edits that were sent and not changed since. */
export function settlePending(pending: Pending, sent: Pending): Pending {
  const out: Pending = {};
  for (const [id, edit] of Object.entries(pending)) {
    if (sent[id] && sent[id].at === edit.at) continue;
    out[id] = edit;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Dates and the timer
// ---------------------------------------------------------------------------
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function ymdToUtc(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDays(ymd: string, days: number): string {
  return new Date(ymdToUtc(ymd) + days * 86_400_000).toISOString().slice(0, 10);
}

/** "2026-10-31" → "Sat, Oct 31" */
export function formatDay(ymd: string): string {
  const t = new Date(ymdToUtc(ymd));
  return `${DOW[t.getUTCDay()]}, ${MON[t.getUTCMonth()]} ${t.getUTCDate()}`;
}

/** Today's date (YYYY-MM-DD) in an IANA zone; falls back to UTC for a bad zone. */
export function ymdInZone(nowMs: number, zone: string | null | undefined): string {
  const fmt = (tz: string) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(
      new Date(nowMs),
    );
  try {
    return fmt(zone || "UTC");
  } catch {
    return fmt("UTC");
  }
}

/** Countdown "29:59", "−0:05" past zero. */
export function formatTimer(seconds: number): string {
  const neg = seconds < 0;
  const s = Math.abs(seconds);
  return `${neg ? "−" : ""}${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
