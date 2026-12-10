import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { numberRight, validateBank } from "./bank.ts";
import { loadSubject } from "./subject.ts";
import { calc, essay, EXAM, file, quote, tfu } from "./testkit.ts";

function refused(files: ReturnType<typeof file>[], pattern: RegExp) {
  const v = validateBank(files, EXAM);
  assert.equal(v.ok, false, "bank should be refused");
  assert.ok(v.errors.some((e) => pattern.test(e)), `expected an error matching ${pattern}, got:\n${v.errors.join("\n")}`);
}

test("a well-formed bank passes", () => {
  const v = validateBank([file("a.json", [tfu("t1"), quote("q1"), essay("e1"), calc("c1")])], EXAM);
  assert.deepEqual(v.errors, []);
  assert.equal(v.bank.items.length, 4);
});

test("the sample statistics bank passes and covers every type", () => {
  const s = loadSubject(path.resolve("sample/statistics"));
  assert.equal(s.bank.items.length, 40);
  for (const t of ["tfu", "quote", "essay", "calc"]) assert.ok(s.bank.items.some((i) => i.type === t), t);
  for (const i of s.bank.items) if (i.type === "quote") assert.equal(i.excerptLabel, "fictional excerpt");
});

test("refuses duplicate ids, across files too", () => {
  refused([file("a.json", [tfu("x"), tfu("x")])], /duplicate id/);
  refused([file("a.json", [tfu("x")]), file("b.json", [essay("x")])], /duplicate id \(also in a\.json\)/);
});

test("refuses a model answer over the box", () => {
  refused([file("a.json", [tfu("t1", "alpha", { model: "x".repeat(501) })])], /501 characters, over the 500-character box/);
  const v = validateBank([file("a.json", [tfu("t1", "alpha", { model: "x".repeat(500) })])], EXAM);
  assert.equal(v.ok, true, "exactly the box is fine");
});

test("refuses a T/F/U item with no verdict", () => {
  const bad = tfu("t1") as Record<string, unknown>;
  delete bad.verdict;
  refused([file("a.json", [bad])], /has no verdict/);
});

test("refuses a calc item without answer or tolerance", () => {
  const noAns = calc("c1") as Record<string, unknown>;
  delete noAns.answer;
  refused([file("a.json", [noAns])], /numeric answer and a tolerance/);
  const noTol = calc("c2") as Record<string, unknown>;
  delete noTol.tolerance;
  refused([file("a.json", [noTol])], /numeric answer and a tolerance/);
});

test("refuses a missing or blank source reference", () => {
  const noSrc = essay("e1") as Record<string, unknown>;
  delete noSrc.source;
  refused([file("a.json", [noSrc])], /no source reference/);
  refused([file("a.json", [tfu("t1", "alpha", { source: "  " })])], /no source reference/);
});

test("refuses other broken shapes: point count, unknown topic, unlabeled excerpt, bad JSON, empty folder", () => {
  refused([file("a.json", [tfu("t1", "alpha", { points: ["only one"] })])], /1 marking points; use 3 to 6/);
  refused([file("a.json", [tfu("t1", "gamma")])], /topic "gamma" is not in exam.yaml/);
  refused([file("a.json", [quote("q1", "alpha", { excerptLabel: "news" } as never)])], /excerptLabel/);
  refused([{ name: "broken.json", data: { parseError: "Unexpected token" } } as never], /broken\.json/);
  assert.equal(validateBank([], EXAM).ok, false);
});

test("numberRight respects the tolerance and rejects junk", () => {
  const c = calc("c1");
  assert.equal(numberRight(c, "3.92"), true);
  assert.equal(numberRight(c, " 3.97 "), true);
  assert.equal(numberRight(c, "3.98"), false);
  assert.equal(numberRight(c, "abc"), false);
  assert.equal(numberRight(c, ""), false);
  assert.equal(numberRight(calc("c2", "beta", { answer: 1000, tolerance: 0 }), "1,000"), true);
  assert.equal(numberRight(tfu("t1"), "1"), false);
});
