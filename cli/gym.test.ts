import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

function gym(args: string[], env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", "cli/gym.ts", ...args], {
    encoding: "utf8",
    env: { ...process.env, ANTHROPIC_API_KEY: "", ...env },
  });
  return { code: r.status, out: r.stdout + r.stderr };
}

test("gym validate accepts the sample bank", () => {
  const r = gym(["validate", "sample/statistics"]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Bank OK: 40 items/);
});

test("gym validate refuses a broken bank and exits 1", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "gym-cli-"));
  cpSync("sample/statistics", dir, { recursive: true });
  const f = path.join(dir, "bank", "tfu.json");
  const data = JSON.parse(readFileSync(f, "utf8"));
  data.items[1].id = data.items[0].id;
  delete data.items[2].verdict;
  writeFileSync(f, JSON.stringify(data));
  const r = gym(["validate", path.join(dir, "bank")]);
  assert.equal(r.code, 1);
  assert.match(r.out, /BANK REFUSED \(2 problems\)/);
  assert.match(r.out, /duplicate id/);
  assert.match(r.out, /has no verdict/);
  rmSync(dir, { recursive: true, force: true });
});

test("gym generate without a key explains and exits 2 (no network call)", () => {
  const r = gym(["generate", "--notes", "sample/statistics/notes.md", "--exam", "sample/statistics/exam.yaml"]);
  assert.equal(r.code, 2);
  assert.match(r.out, /needs ANTHROPIC_API_KEY/);
});

test("the limit statement is on the results screen and in the README", () => {
  const statement =
    "LLM grading is a study aid, not an official grade. It can be wrong or inconsistent; check its reasons against the model answer and your notes.";
  assert.ok(readFileSync("src/components/ui.ts", "utf8").includes(statement));
  const view = readFileSync("src/components/SessionView.tsx", "utf8");
  const results = view.slice(view.indexOf('aria-labelledby="results-h"'));
  assert.match(results, /\{LIMIT_STATEMENT\}/);
  assert.ok(readFileSync("README.md", "utf8").replace(/\s+/g, " ").includes(statement));
});
