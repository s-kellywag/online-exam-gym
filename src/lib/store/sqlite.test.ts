import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { SqliteStore } from "./sqlite.ts";

function tempDb() {
  const dir = mkdtempSync(path.join(tmpdir(), "gym-"));
  return { file: path.join(dir, "trainer.db"), done: () => rmSync(dir, { recursive: true, force: true }) };
}

const patch = (itemId: string, text: string, extra = {}) => ({
  itemId,
  verdict: null,
  text,
  num: "",
  checked: false,
  ticks: [],
  ...extra,
});

test("answers persist across a server restart", async () => {
  const t = tempDb();
  let s = new SqliteStore(t.file);
  await s.saveAnswers([patch("q1", "Typed before the restart", { verdict: "F", checked: true, ticks: [true, false, true] })], "2026-03-01T10:00:00.000Z");
  s.close();
  s = new SqliteStore(t.file);
  const a = (await s.getAnswers())["q1"];
  assert.equal(a.text, "Typed before the restart");
  assert.equal(a.verdict, "F");
  assert.deepEqual(a.ticks, [true, false, true]);
  assert.equal(a.updatedAt, "2026-03-01T10:00:00.000Z");
  s.close();
  t.done();
});

test("a save without tries keeps the stored attempts; with tries it replaces them", async () => {
  const s = new SqliteStore(":memory:");
  const tries = [{ text: "old", verdict: null, got: 1, of: 3, on: "2026-03-01" }];
  await s.saveAnswers([patch("q1", "new", { tries })], "2026-03-02T00:00:00.000Z");
  await s.saveAnswers([patch("q1", "newer")], "2026-03-02T00:01:00.000Z");
  assert.deepEqual((await s.getAnswers())["q1"].tries, tries);
  await s.saveAnswers([patch("q1", "newest", { tries: [] })], "2026-03-02T00:02:00.000Z");
  assert.deepEqual((await s.getAnswers())["q1"].tries, []);
  s.close();
});

test("an AI grade is kept when only ticks change and cleared when the answer changes", async () => {
  const s = new SqliteStore(":memory:");
  await s.saveAnswers([patch("q1", "answer")], "2026-03-02T00:00:00.000Z");
  const grade = { points: [{ met: true, evidence: "answer" }], verdictCorrect: null, feedback: "Good.", model: "m", gradedAt: "2026-03-02T00:00:01.000Z" };
  assert.equal(await s.setGrade("q1", grade, { text: "answer", verdict: null, num: "" }), true);
  await s.saveAnswers([patch("q1", "answer", { checked: true, ticks: [true] })], "2026-03-02T00:00:02.000Z");
  assert.deepEqual((await s.getAnswers())["q1"].grade, grade);
  await s.saveAnswers([patch("q1", "answer, edited", { checked: true, ticks: [true] })], "2026-03-02T00:00:03.000Z");
  assert.equal((await s.getAnswers())["q1"].grade, null);
  s.close();
});

test("starting a session marks its items seen; clearing answers keeps the seen log", async () => {
  const s = new SqliteStore(":memory:");
  const sess = await s.createSession({ kind: "mock", topic: null, itemIds: ["a", "b"], reviewIds: [], minutes: 20, startedAt: "2026-03-01T09:00:00.000Z" });
  assert.match(sess.id, /^m-[a-z0-9]+-[a-z0-9]+$/);
  assert.deepEqual([...(await s.getSeen())].sort(), ["a", "b"]);
  await s.saveAnswers([patch("a", "x")], "2026-03-01T09:01:00.000Z");
  await s.clearAnswers("all");
  assert.deepEqual(await s.getAnswers(), {});
  assert.deepEqual([...(await s.getSeen())].sort(), ["a", "b"]);
  s.close();
});

test("sessions: submit once, save results, list newest first", async () => {
  const s = new SqliteStore(":memory:");
  const a = await s.createSession({ kind: "drill", topic: "alpha", itemIds: ["a"], reviewIds: ["a"], minutes: null, startedAt: "2026-03-01T09:00:00.000Z" });
  const b = await s.createSession({ kind: "mock", topic: null, itemIds: ["b"], reviewIds: [], minutes: 20, startedAt: "2026-03-02T09:00:00.000Z" });
  await s.submitSession(b.id, "2026-03-02T09:10:00.000Z");
  await s.submitSession(b.id, "2026-03-02T09:30:00.000Z");
  const rows = [{ topic: "alpha", n: 1, done: 1, pts: 2, max: 3, vOk: 0, vN: 0, pct: 67, band: "review" as const }];
  await s.saveResults(b.id, rows, "2026-03-02");
  const got = await s.getSession(b.id);
  assert.equal(got?.submittedAt, "2026-03-02T09:10:00.000Z", "first submit wins");
  assert.deepEqual(got?.results, rows);
  assert.deepEqual((await s.listSessions()).map((x) => x.id), [b.id, a.id]);
  assert.deepEqual((await s.getSession(a.id))?.reviewIds, ["a"]);
  s.close();
});

test("reviews: put, replace, remove", async () => {
  const s = new SqliteStore(":memory:");
  await s.putReview("a", { itemId: "a", stage: 0, dueOn: "2026-03-02" });
  await s.putReview("a", { itemId: "a", stage: 1, dueOn: "2026-03-05" });
  assert.deepEqual(await s.getReviews(), [{ itemId: "a", stage: 1, dueOn: "2026-03-05" }]);
  await s.putReview("a", null);
  assert.deepEqual(await s.getReviews(), []);
  s.close();
});

test("a grade is attached only if the answer is unchanged since grading started", async () => {
  const s = new SqliteStore(":memory:");
  await s.saveAnswers([patch("q1", "as graded", { verdict: "T" })], "2026-03-02T00:00:00.000Z");
  const grade = { points: [], verdictCorrect: true, feedback: "ok", model: "m", gradedAt: "2026-03-02T00:00:01.000Z" };
  await s.saveAnswers([patch("q1", "typed on while grading", { verdict: "T" })], "2026-03-02T00:00:02.000Z");
  assert.equal(await s.setGrade("q1", grade, { text: "as graded", verdict: "T", num: "" }), false);
  assert.equal((await s.getAnswers())["q1"].grade, null);
  assert.equal(await s.setGrade("q1", grade, { text: "typed on while grading", verdict: "T", num: "" }), true);
  assert.deepEqual((await s.getAnswers())["q1"].grade, grade);
  s.close();
});
