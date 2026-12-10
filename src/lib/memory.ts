// Memory rules: never repeat a seen item in a mock, and bring missed items back
// in drills after 1, 3 and 7 days. Pure logic; the store persists the inputs.

import { ITEM_TYPES, mixTotal, TYPE_LABEL, type ExamProfile, type Item, type ItemType, type Mix } from "./bank.ts";
import { addDays } from "./trainer.ts";

// ---------------------------------------------------------------------------
// Spaced review
// ---------------------------------------------------------------------------
/** Days until a missed item comes back, by review stage. */
export const REVIEW_STEPS = [1, 3, 7] as const;

export interface ReviewState {
  itemId: string;
  /** Index into REVIEW_STEPS of the wait that is running now. */
  stage: number;
  /** YYYY-MM-DD the item is due back in drills. */
  dueOn: string;
}

/**
 * Next review state after an item is marked.
 * - A miss (re)starts the ladder: back in 1 day.
 * - A full-marks answer to an item under review moves it up: 3 days, then 7.
 *   Full marks after the 7-day wait retires it (null).
 * - Full marks on an item never missed: nothing to schedule (null).
 */
export function nextReview(prev: ReviewState | null, itemId: string, right: boolean, today: string): ReviewState | null {
  if (!right) return { itemId, stage: 0, dueOn: addDays(today, REVIEW_STEPS[0]) };
  if (!prev) return null;
  const stage = prev.stage + 1;
  if (stage >= REVIEW_STEPS.length) return null;
  return { itemId, stage, dueOn: addDays(today, REVIEW_STEPS[stage]) };
}

export function dueReviews(reviews: ReviewState[], today: string): ReviewState[] {
  return reviews.filter((r) => r.dueOn <= today).sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.itemId.localeCompare(b.itemId));
}

// ---------------------------------------------------------------------------
// Random numbers (seedable, so tests and screenshots are repeatable)
// ---------------------------------------------------------------------------
export type Rng = () => number;

/** mulberry32 */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Weighted sample without replacement (Efraimidis-Spirakis keys). */
export function weightedSample<T>(pool: T[], k: number, weight: (x: T) => number, rng: Rng): T[] {
  return pool
    .map((x) => ({ x, key: Math.pow(rng(), 1 / Math.max(weight(x), 1e-9)) }))
    .sort((a, b) => b.key - a.key)
    .slice(0, k)
    .map((e) => e.x);
}

// ---------------------------------------------------------------------------
// Mocks: only unseen items, in the exam's mix
// ---------------------------------------------------------------------------
export interface Shortfall {
  type: ItemType;
  need: number;
  have: number;
}

export type MockDraw = { ok: true; items: Item[] } | { ok: false; shortfalls: Shortfall[]; message: string };

export function unseenPool(items: Item[], seen: Set<string>): Item[] {
  return items.filter((i) => !seen.has(i.id));
}

export function unseenByType(items: Item[], seen: Set<string>): Record<ItemType, number> {
  const out = { tfu: 0, quote: 0, essay: 0, calc: 0 };
  for (const i of unseenPool(items, seen)) out[i.type]++;
  return out;
}

export function shortfallMessage(shortfalls: Shortfall[]): string {
  const parts = shortfalls.map((s) => `${TYPE_LABEL[s.type].toLowerCase()}: ${s.have} unseen, the mix needs ${s.need}`);
  return (
    `Not enough unseen questions for this mock (${parts.join("; ")}). ` +
    "Mocks never repeat a question you have seen. Generate more questions from your notes " +
    "(npx gym generate), or lower the mix in exam.yaml."
  );
}

/**
 * Draw a mock from items the learner has never seen, in the exam's mix, with
 * topics weighted by exam.yaml. Refuses (with the "generate more" message)
 * rather than repeat anything.
 */
export function drawMock(items: Item[], seen: Set<string>, exam: ExamProfile, rng: Rng, mix: Mix = exam.mock.mix): MockDraw {
  const pool = unseenPool(items, seen);
  const weight = new Map(exam.topics.map((t) => [t.id, t.weight]));
  const shortfalls: Shortfall[] = [];
  const picked: Item[] = [];
  for (const type of ITEM_TYPES) {
    const need = mix[type];
    if (!need) continue;
    const ofType = pool.filter((i) => i.type === type);
    if (ofType.length < need) {
      shortfalls.push({ type, need, have: ofType.length });
      continue;
    }
    picked.push(...weightedSample(ofType, need, (i) => weight.get(i.topic) ?? 1, rng));
  }
  if (shortfalls.length) return { ok: false, shortfalls, message: shortfallMessage(shortfalls) };
  if (picked.length !== mixTotal(mix)) throw new Error("mock draw size mismatch");
  // Exam order: by type as listed in ITEM_TYPES (T/F/U first), stable within type.
  return { ok: true, items: picked };
}

// ---------------------------------------------------------------------------
// Drills: due reviews first, then unseen items, in one topic (or all topics)
// ---------------------------------------------------------------------------
export function drawDrill(
  items: Item[],
  seen: Set<string>,
  reviews: ReviewState[],
  today: string,
  topic: string | null,
  size: number,
  rng: Rng,
): { review: Item[]; fresh: Item[] } {
  const inTopic = (i: Item) => !topic || i.topic === topic;
  const byId = new Map(items.map((i) => [i.id, i]));
  const review = dueReviews(reviews, today)
    .map((r) => byId.get(r.itemId))
    .filter((i): i is Item => !!i && inTopic(i))
    .slice(0, size);
  const room = size - review.length;
  const fresh = room > 0 ? weightedSample(unseenPool(items, seen).filter(inTopic), room, () => 1, rng) : [];
  return { review, fresh };
}
