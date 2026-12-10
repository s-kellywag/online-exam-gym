import assert from "node:assert/strict";
import { test } from "node:test";
import { itemIndex } from "./bank.ts";
import { calc, essay, quote, tfu } from "./testkit.ts";
import {
  allMarked,
  checkSavePayload,
  EMPTY_ANSWER,
  formatDay,
  formatTimer,
  itemStatus,
  mergePending,
  overallPct,
  parsePending,
  retryPatch,
  settlePending,
  topicRows,
  verdictRight,
  type Answer,
} from "./trainer.ts";

const A = (p: Partial<Answer>): Answer => ({ ...EMPTY_ANSWER, ...p });

test("verdicts: key or alsoAccept is right", () => {
  const t = tfu("t1", "alpha", { verdict: "U", alsoAccept: "F" } as never);
  assert.equal(verdictRight(t, "U"), true);
  assert.equal(verdictRight(t, "F"), true);
  assert.equal(verdictRight(t, "T"), false);
  assert.equal(verdictRight(t, null), false);
  assert.equal(verdictRight(essay("e1"), "T"), false);
});

test("itemStatus: needs check, verdict, number and every point", () => {
  const t = tfu("t1");
  assert.equal(itemStatus(t, A({ verdict: "F", ticks: [true, true, true] })), null, "unchecked is not done");
  assert.equal(itemStatus(t, A({ checked: true, verdict: "F", ticks: [true, true, true] })), "right");
  assert.equal(itemStatus(t, A({ checked: true, verdict: "T", ticks: [true, true, true] })), "miss");
  assert.equal(itemStatus(t, A({ checked: true, verdict: "F", ticks: [true, false, true] })), "miss");
  const c = calc("c1");
  assert.equal(itemStatus(c, A({ checked: true, num: "3.92", ticks: [true, true, true] })), "right");
  assert.equal(itemStatus(c, A({ checked: true, num: "4.5", ticks: [true, true, true] })), "miss");
  const q = quote("q1", "alpha", { verdict: undefined } as never);
  assert.equal(itemStatus(q, A({ checked: true, ticks: [true, true, true] })), "right", "a quote without a verdict needs none");
});

test("retryPatch archives the attempt (newest first, capped) and blanks the item", () => {
  const t = tfu("t1");
  const a = A({ checked: true, verdict: "T", text: "first", ticks: [true], tries: [] });
  const p = retryPatch(t, a, "2026-03-01");
  assert.equal(p.text, "");
  assert.equal(p.checked, false);
  assert.deepEqual(p.tries, [{ text: "first", verdict: "T", got: 1, of: 3, on: "2026-03-01" }]);
  const many = A({ text: "x", tries: Array.from({ length: 5 }, (_, i) => ({ text: String(i), verdict: null, got: 0, of: 3, on: "2026-02-01" })) });
  assert.equal(retryPatch(t, many, "2026-03-01").tries!.length, 5);
  assert.deepEqual(retryPatch(t, A({}), "2026-03-01").tries, [], "a blank item archives nothing");
});

test("checkSavePayload: known items, box length, verdict and number only where they belong", () => {
  const idx = itemIndex({ items: [tfu("t1"), essay("e1"), calc("c1")] });
  const ok = { itemId: "t1", verdict: "F", text: "hi", num: "", checked: false, ticks: [] };
  assert.equal(checkSavePayload(idx, 500, [ok]).ok, true);
  assert.equal(checkSavePayload(idx, 500, [{ ...ok, itemId: "zz" }]).ok, false);
  assert.equal(checkSavePayload(idx, 5, [{ ...ok, text: "123456" }]).ok, false);
  assert.equal(checkSavePayload(idx, 500, [{ ...ok, itemId: "e1" }]).ok, false, "essay takes no verdict");
  assert.equal(checkSavePayload(idx, 500, [{ ...ok, verdict: null, num: "3" }]).ok, false, "tfu takes no number");
  assert.equal(checkSavePayload(idx, 500, [{ ...ok, itemId: "c1", verdict: null, num: "3.9" }]).ok, true);
  assert.equal(checkSavePayload(idx, 500, [{ ...ok, ticks: [true, true, true, true] }]).ok, false);
  assert.equal(checkSavePayload(idx, 500, []).ok, false);
  assert.equal(checkSavePayload(idx, 500, "nope").ok, false);
});

test("outbox merge: a local edit wins unless the server copy is newer", () => {
  const server = { t1: A({ text: "server", updatedAt: "2026-03-01T10:00:00.000Z" }) };
  const known = new Set(["t1", "t2"]);
  const older = { t1: { answer: A({ text: "local-old" }), at: Date.parse("2026-03-01T09:00:00.000Z") } };
  assert.equal(mergePending(server, older, known).answers.t1.text, "server");
  const newer = { t1: { answer: A({ text: "local-new" }), at: Date.parse("2026-03-01T11:00:00.000Z") }, gone: { answer: A({}), at: 1 } };
  const m = mergePending(server, newer, known);
  assert.equal(m.answers.t1.text, "local-new");
  assert.deepEqual(Object.keys(m.pending), ["t1"], "unknown items are dropped");
  assert.deepEqual(settlePending(m.pending, m.pending), {});
  assert.deepEqual(parsePending("{not json"), {});
  assert.deepEqual(parsePending(JSON.stringify(newer)).t1.answer.text, "local-new");
});

test("topicRows: points by topic, calc number as an extra point, bands", () => {
  const items = [tfu("t1", "alpha"), calc("c1", "beta"), essay("e1", "beta")];
  const answers = {
    t1: A({ checked: true, verdict: "F", ticks: [true, true, true] }),
    c1: A({ checked: true, num: "3.92", ticks: [true, false, false] }),
  };
  const rows = topicRows(items, answers);
  const alpha = rows.find((r) => r.topic === "alpha")!;
  const beta = rows.find((r) => r.topic === "beta")!;
  assert.deepEqual([alpha.pts, alpha.max, alpha.pct, alpha.band], [3, 3, 100, "solid"]);
  assert.deepEqual([beta.pts, beta.max, beta.band], [2, 7, "open"]);
  assert.equal(allMarked(rows), false);
  assert.equal(overallPct(rows), 50);
});

test("dates and the timer", () => {
  assert.equal(formatDay("2026-12-09"), "Wed, Dec 9");
  assert.equal(formatTimer(605), "10:05");
  assert.equal(formatTimer(-5), "−0:05");
});
