"use server";

// Server actions. Every read and write of an answer goes through here to the
// store; the browser never holds the only copy of anything.

import { aiEnabled, claudeClient, ClaudeError } from "@/lib/claude/client.ts";
import { gradeAnswer } from "@/lib/claude/grade.ts";
import { itemIndex } from "@/lib/bank.ts";
import { drawDrill, drawMock, nextReview, seededRng } from "@/lib/memory.ts";
import { getStore } from "@/lib/store/index.ts";
import { loadSubject } from "@/lib/subject.ts";
import { answerOf, checkSavePayload, itemStatus, retryPatch, toPatch, topicRows, type AiGrade, type TopicRow } from "@/lib/trainer.ts";
import { today } from "@/lib/today.ts";

export type SaveResult = { ok: true; savedAt: string } | { ok: false; error: string };
export type StartResult = { ok: true; id: string } | { ok: false; error: string };
export type ActionResult = { ok: true } | { ok: false; error: string };
export type ResultsResult = { ok: true; rows: TopicRow[] } | { ok: false; error: string };
export type GradeResult = { ok: true; grade: AiGrade } | { ok: false; error: string };

/** The debounced autosave: upsert one or more answers. */
export async function saveAnswers(raw: unknown): Promise<SaveResult> {
  const { bank, exam } = loadSubject();
  const check = checkSavePayload(itemIndex(bank), exam.answer_chars, raw);
  if (!check.ok) return check;
  const savedAt = new Date().toISOString();
  try {
    await getStore().saveAnswers(check.patches, savedAt);
  } catch {
    return { ok: false, error: "Couldn't save" };
  }
  return { ok: true, savedAt };
}

/** Start a timed mock from unseen items only. Refuses rather than repeat. */
export async function startMock(): Promise<StartResult> {
  const { bank, exam } = loadSubject();
  const store = getStore();
  const draw = drawMock(bank.items, await store.getSeen(), exam, seededRng(Date.now()));
  if (!draw.ok) return { ok: false, error: draw.message };
  const s = await store.createSession({
    kind: "mock",
    topic: null,
    itemIds: draw.items.map((i) => i.id),
    reviewIds: [],
    minutes: exam.mock.minutes,
    startedAt: new Date().toISOString(),
  });
  return { ok: true, id: s.id };
}

/** Start a drill: due reviews first (restarted blank), then unseen items. */
export async function startDrill(topic: string | null): Promise<StartResult> {
  const { bank, exam } = loadSubject();
  if (topic && !exam.topics.some((t) => t.id === topic)) return { ok: false, error: "Unknown topic" };
  const store = getStore();
  const day = today();
  const { review, fresh } = drawDrill(
    bank.items,
    await store.getSeen(),
    await store.getReviews(),
    day,
    topic,
    exam.drill_size,
    seededRng(Date.now()),
  );
  if (!review.length && !fresh.length)
    return {
      ok: false,
      error:
        "Nothing to drill here: no reviews are due and every question in this topic has been seen. " +
        "Generate more questions from your notes (npx gym generate).",
    };
  // A due review starts blank; the last attempt is kept under "Earlier attempt".
  const answers = await store.getAnswers(review.map((i) => i.id));
  const patches = review.map((i) => toPatch(i.id, { ...answerOf(answers, i.id), ...retryPatch(i, answerOf(answers, i.id), day) }));
  if (patches.length) await store.saveAnswers(patches, new Date().toISOString());
  const s = await store.createSession({
    kind: "drill",
    topic,
    itemIds: [...review, ...fresh].map((i) => i.id),
    reviewIds: review.map((i) => i.id),
    minutes: null,
    startedAt: new Date().toISOString(),
  });
  return { ok: true, id: s.id };
}

export async function submitSession(id: string): Promise<ActionResult> {
  const store = getStore();
  const s = await store.getSession(id);
  if (!s) return { ok: false, error: "Unknown session" };
  await store.submitSession(id, new Date().toISOString());
  return { ok: true };
}

/**
 * Save the score by topic, computed here from the SAVED answers (the client
 * flushes first), and move each item's spaced-review state.
 */
export async function saveResults(id: string): Promise<ResultsResult> {
  const { bank } = loadSubject();
  const store = getStore();
  const s = await store.getSession(id);
  if (!s) return { ok: false, error: "Unknown session" };
  if (s.kind === "mock" && !s.submittedAt) return { ok: false, error: "Submit the mock first" };
  const idx = itemIndex(bank);
  const items = s.itemIds.map((i) => idx.get(i)).filter((i) => !!i);
  const answers = await store.getAnswers(s.itemIds);
  const rows = topicRows(items, answers);
  if (rows.some((r) => r.band === "open")) return { ok: false, error: "Mark every question first (Check, then tick)" };
  const day = today();
  if (!s.results) {
    // First save only: re-saving the same session must not move reviews twice.
    const reviews = new Map((await store.getReviews()).map((r) => [r.itemId, r]));
    for (const it of items) {
      const prev = reviews.get(it.id) ?? null;
      // An item already moved today by another session is not due: leave it.
      if (prev && prev.dueOn > day) continue;
      const right = itemStatus(it, answers[it.id]) === "right";
      await store.putReview(it.id, nextReview(prev, it.id, right, day));
    }
  }
  await store.saveResults(id, rows, day);
  return { ok: true, rows };
}

/** Grade one answer with the Claude API. Self-marking works without this. */
export async function gradeItem(itemId: string): Promise<GradeResult> {
  if (!aiEnabled()) return { ok: false, error: "AI grading is off: no ANTHROPIC_API_KEY on the server." };
  const { bank, exam } = loadSubject();
  const item = itemIndex(bank).get(itemId);
  if (!item) return { ok: false, error: "Unknown question" };
  const store = getStore();
  const answer = answerOf(await store.getAnswers([itemId]), itemId);
  try {
    const grade = await gradeAnswer(claudeClient()!, item, answer, exam);
    // Only attach the grade if the answer is still the one Claude read.
    if (!(await store.setGrade(itemId, grade, answer)))
      return { ok: false, error: "Your answer changed while it was being graded. Grade it again." };
    return { ok: true, grade };
  } catch (e) {
    return { ok: false, error: e instanceof ClaudeError ? e.message : "Grading failed. Self-mark this one, or try again." };
  }
}

/** Clear every answer. The seen log stays, so mocks still never repeat a question. */
export async function clearAllAnswers(): Promise<ActionResult> {
  await getStore().clearAnswers("all");
  return { ok: true };
}
