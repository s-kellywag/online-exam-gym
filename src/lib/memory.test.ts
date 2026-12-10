import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { drawDrill, drawMock, dueReviews, nextReview, seededRng } from "./memory.ts";
import { SqliteStore } from "./store/sqlite.ts";
import { loadSubject } from "./subject.ts";
import { calc, essay, EXAM, quote, tfu } from "./testkit.ts";

const sample = loadSubject(path.resolve("sample/statistics"));

test("a mock never contains a seen item (sample bank, many draws)", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const rng = seededRng(seed);
    const seen = new Set(sample.bank.items.filter(() => rng() < 0.3).map((i) => i.id));
    const d = drawMock(sample.bank.items, seen, sample.exam, seededRng(seed * 7));
    if (!d.ok) continue;
    for (const it of d.items) assert.ok(!seen.has(it.id), `seed ${seed}: drew seen item ${it.id}`);
    assert.equal(new Set(d.items.map((i) => i.id)).size, d.items.length, "no duplicates within a mock");
  }
});

test("a mock follows the exam mix", () => {
  const d = drawMock(sample.bank.items, new Set(), sample.exam, seededRng(42));
  assert.ok(d.ok);
  const count = (t: string) => d.items.filter((i) => i.type === t).length;
  for (const [t, n] of Object.entries(sample.exam.mock.mix)) assert.equal(count(t), n, t);
});

test("a mock refuses with the 'generate more' message when the unseen pool is too small", () => {
  const items = [tfu("t1"), tfu("t2"), tfu("t3"), quote("q1"), calc("c1")];
  // The fixture mix needs 2 tfu, 1 quote, 1 calc. Seeing q1 leaves no unseen quote.
  const d = drawMock(items, new Set(["q1"]), EXAM, seededRng(1));
  assert.equal(d.ok, false);
  if (d.ok) return;
  assert.deepEqual(d.shortfalls, [{ type: "quote", need: 1, have: 0 }]);
  assert.match(d.message, /never repeat a question you have seen/);
  assert.match(d.message, /Generate more questions/);
  assert.match(d.message, /npx gym generate/);
});

test("mocks drain the pool and then refuse, never repeating (sample bank, store-backed)", async () => {
  const store = new SqliteStore(":memory:");
  const shown = new Set<string>();
  let mocks = 0;
  for (;;) {
    const d = drawMock(sample.bank.items, await store.getSeen(), sample.exam, seededRng(mocks + 1));
    if (!d.ok) {
      assert.match(d.message, /Generate more questions/);
      break;
    }
    for (const it of d.items) {
      assert.ok(!shown.has(it.id), `item ${it.id} repeated in mock ${mocks + 1}`);
      shown.add(it.id);
    }
    await store.createSession({ kind: "mock", topic: null, itemIds: d.items.map((i) => i.id), reviewIds: [], minutes: 20, startedAt: new Date().toISOString() });
    mocks++;
  }
  assert.ok(mocks >= 2, "the sample bank supports at least two mocks");
  store.close();
});

test("after a loss of answers (reset, or a crash mid-mock), the next mock is still drawn only from unseen items", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gym-"));
  const file = path.join(dir, "t.db");
  let store = new SqliteStore(file);
  const first = drawMock(sample.bank.items, await store.getSeen(), sample.exam, seededRng(5));
  assert.ok(first.ok);
  // Crash: the mock was started (items recorded as seen) but no answer was ever saved.
  await store.createSession({ kind: "mock", topic: null, itemIds: first.items.map((i) => i.id), reviewIds: [], minutes: 20, startedAt: "2026-12-01T10:00:00.000Z" });
  store.close();
  store = new SqliteStore(file); // server restart
  await store.clearAnswers("all"); // and a reset, for good measure
  const second = drawMock(sample.bank.items, await store.getSeen(), sample.exam, seededRng(5));
  assert.ok(second.ok);
  const firstIds = new Set(first.items.map((i) => i.id));
  for (const it of second.items) assert.ok(!firstIds.has(it.id), `${it.id} came back after the loss`);
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

test("spaced review: a miss comes back after 1, then 3, then 7 days, then retires", () => {
  let r = nextReview(null, "x", false, "2026-03-01");
  assert.deepEqual(r, { itemId: "x", stage: 0, dueOn: "2026-03-02" });
  r = nextReview(r, "x", true, "2026-03-02");
  assert.deepEqual(r, { itemId: "x", stage: 1, dueOn: "2026-03-05" });
  r = nextReview(r, "x", true, "2026-03-05");
  assert.deepEqual(r, { itemId: "x", stage: 2, dueOn: "2026-03-12" });
  assert.equal(nextReview(r, "x", true, "2026-03-12"), null, "retired after the 7-day review");
  assert.deepEqual(nextReview(r, "x", false, "2026-03-12"), { itemId: "x", stage: 0, dueOn: "2026-03-13" }, "a miss restarts the ladder");
  assert.equal(nextReview(null, "y", true, "2026-03-01"), null, "full marks first time: nothing to review");
});

test("drills: due reviews first, then unseen items in the topic; nothing not yet due", () => {
  const items = [tfu("a1", "alpha"), tfu("a2", "alpha"), tfu("a3", "alpha"), essay("b1", "beta"), tfu("a4", "alpha")];
  const reviews = [
    { itemId: "a1", stage: 0, dueOn: "2026-03-02" },
    { itemId: "a2", stage: 1, dueOn: "2026-03-09" },
    { itemId: "b1", stage: 0, dueOn: "2026-03-01" },
  ];
  const seen = new Set(["a1", "a2", "b1"]);
  const d = drawDrill(items, seen, reviews, "2026-03-02", "alpha", 2, seededRng(3));
  assert.deepEqual(d.review.map((i) => i.id), ["a1"]);
  assert.equal(d.fresh.length, 1);
  assert.ok(["a3", "a4"].includes(d.fresh[0].id));
  assert.deepEqual(dueReviews(reviews, "2026-03-02").map((r) => r.itemId), ["b1", "a1"]);
});
