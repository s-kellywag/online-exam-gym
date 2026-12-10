#!/usr/bin/env node
// gym: build and check an item bank from your own notes.
//
//   npx gym validate [bank-or-subject-dir] [--exam exam.yaml]
//   npx gym generate --notes notes.md --exam exam.yaml [--out bank/] [--type tfu] [--count 8]
//
// generate needs ANTHROPIC_API_KEY. It writes a new file into the bank folder,
// then validates the whole folder; a refused file is renamed _rejected-*.json
// (ignored by the app) so you can fix it by hand.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { ITEM_TYPES, validateBank, type ItemType } from "../src/lib/bank.ts";
import { claudeClient } from "../src/lib/claude/client.ts";
import { generateItems, type Notes } from "../src/lib/claude/generate.ts";
import { loadExam, readBankFiles } from "../src/lib/subject.ts";

const USAGE = `Usage:
  gym validate [bank-or-subject-dir] [--exam exam.yaml]
  gym generate --notes <notes.md|notes.txt|notes.pdf> --exam <exam.yaml> [--out <bank-dir>] [--type tfu|quote|essay|calc] [--count N]`;

function findExam(dir: string, explicit?: string): string {
  if (explicit) return path.resolve(explicit);
  for (const d of [dir, path.dirname(dir)]) {
    const f = path.join(d, "exam.yaml");
    if (existsSync(f)) return f;
  }
  throw new Error(`No exam.yaml found in ${dir} or its parent; pass --exam`);
}

function bankDirOf(dir: string): string {
  return existsSync(path.join(dir, "bank")) ? path.join(dir, "bank") : dir;
}

export function validateCommand(target: string, examFile?: string): number {
  const dir = path.resolve(target);
  const exam = loadExam(findExam(dir, examFile));
  const bankDir = bankDirOf(dir);
  const v = validateBank(readBankFiles(bankDir), exam);
  if (!v.ok) {
    console.error(`BANK REFUSED (${v.errors.length} problem${v.errors.length === 1 ? "" : "s"}):\n  ` + v.errors.join("\n  "));
    return 1;
  }
  const by = Object.fromEntries(ITEM_TYPES.map((t) => [t, v.bank.items.filter((i) => i.type === t).length]));
  console.log(`Bank OK: ${v.bank.items.length} items (${ITEM_TYPES.map((t) => `${t} ${by[t]}`).join(", ")}) in ${bankDir}`);
  return 0;
}

async function generateCommand(opts: { notes?: string; exam?: string; out?: string; type?: string; count?: string }): Promise<number> {
  if (!opts.notes || !opts.exam) {
    console.error(USAGE);
    return 2;
  }
  const client = claudeClient();
  if (!client) {
    console.error("generate needs ANTHROPIC_API_KEY in the environment (never commit it). Self-marking works without one.");
    return 2;
  }
  const exam = loadExam(path.resolve(opts.exam));
  const notesPath = path.resolve(opts.notes);
  const notes: Notes = notesPath.toLowerCase().endsWith(".pdf")
    ? { name: path.basename(notesPath), pdfBase64: readFileSync(notesPath).toString("base64") }
    : { name: path.basename(notesPath), text: readFileSync(notesPath, "utf8") };
  const outDir = path.resolve(opts.out ?? path.join(path.dirname(path.resolve(opts.exam)), "bank"));
  const existing = validateBank(readBankFiles(outDir), exam).bank.items;
  const types: ItemType[] = opts.type ? [opts.type as ItemType] : [...ITEM_TYPES];
  if (types.some((t) => !ITEM_TYPES.includes(t))) {
    console.error(`--type must be one of ${ITEM_TYPES.join(", ")}`);
    return 2;
  }
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "");
  let status = 0;
  for (const type of types) {
    const count = opts.count ? Number(opts.count) : exam.generate.per_type[type];
    if (!count) continue;
    console.log(`Generating ${count} ${type} items...`);
    const items = await generateItems(client, notes, exam, type, count, existing);
    existing.push(...items);
    const file = path.join(outDir, `${type}.${stamp}.json`);
    if (existsSync(file)) throw new Error(`${file} already exists; not overwriting it`);
    writeFileSync(file, JSON.stringify({ schema: 1, items }, null, 2) + "\n");
    const all = validateBank(readBankFiles(outDir), exam);
    // Judge the new file on its own problems; earlier files' problems are reported, not blamed on it.
    const mine = all.errors.filter((e) => e.startsWith(`${path.basename(file)}`));
    const theirs = all.errors.filter((e) => !mine.includes(e));
    if (theirs.length) console.error(`Note: the existing bank has problems of its own:\n  ` + theirs.join("\n  "));
    const v = { ok: mine.length === 0, errors: mine };
    if (!v.ok) {
      const rejected = path.join(outDir, `_rejected-${type}.${stamp}.json`);
      renameSync(file, rejected);
      console.error(`Refused ${path.basename(file)}, kept as ${path.basename(rejected)} to fix by hand:\n  ` + v.errors.join("\n  "));
      status = 1;
    } else {
      console.log(`Wrote ${items.length} items to ${file}. Review and edit them before you practice.`);
    }
  }
  return status;
}

async function main(argv: string[]): Promise<number> {
  // Same place the app reads settings from; the shell environment wins.
  for (const f of [".env.local", ".env"]) if (existsSync(f)) process.loadEnvFile(f);
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      notes: { type: "string" },
      exam: { type: "string" },
      out: { type: "string" },
      type: { type: "string" },
      count: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [cmd, target] = positionals;
  if (values.help || !cmd) {
    console.log(USAGE);
    return cmd ? 0 : 2;
  }
  if (cmd === "validate") return validateCommand(target ?? process.env.SUBJECT_DIR ?? "sample/statistics", values.exam);
  if (cmd === "generate") return generateCommand(values);
  console.error(USAGE);
  return 2;
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e: unknown) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    },
  );
}
