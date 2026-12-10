// Load a subject folder from disk: exam.yaml + bank/*.json (+ the notes it cites).
// Used by the app (server side) and the CLI. No server-only import so the CLI
// and the tests can use it.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { examSchema, validateBank, type Bank, type ExamProfile } from "./bank.ts";

export const DEFAULT_SUBJECT_DIR = "sample/statistics";

export function subjectDir(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.SUBJECT_DIR || DEFAULT_SUBJECT_DIR);
}

export function loadExam(file: string): ExamProfile {
  const raw = parseYaml(readFileSync(file, "utf8"));
  const r = examSchema.safeParse(raw);
  if (!r.success) {
    throw new Error(
      `${file} is invalid: ` + r.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; "),
    );
  }
  return r.data;
}

export function readBankFiles(bankDir: string): { name: string; data: unknown }[] {
  if (!existsSync(bankDir)) return [];
  return readdirSync(bankDir)
    .filter((f) => f.endsWith(".json") && !f.startsWith("_"))
    .sort()
    .map((f) => {
      const text = readFileSync(path.join(bankDir, f), "utf8");
      try {
        return { name: f, data: JSON.parse(text) as unknown };
      } catch (e) {
        return { name: f, data: { parseError: String(e) } };
      }
    });
}

export interface Subject {
  dir: string;
  exam: ExamProfile;
  bank: Bank;
}

let cache: { dir: string; subject: Subject } | null = null;

/** Load and validate the subject; throws with every validation error listed. */
export function loadSubject(dir = subjectDir()): Subject {
  if (cache && cache.dir === dir && process.env.NODE_ENV === "production") return cache.subject;
  const exam = loadExam(path.join(dir, "exam.yaml"));
  const v = validateBank(readBankFiles(path.join(dir, "bank")), exam);
  if (!v.ok) throw new Error(`The bank in ${dir} was refused:\n  ` + v.errors.join("\n  "));
  const subject = { dir, exam, bank: v.bank };
  cache = { dir, subject };
  return subject;
}
