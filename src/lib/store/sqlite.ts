// SQLite store (default): one file on the local server, single user, zero setup.
// Uses Node's built-in node:sqlite, so there is no native module to compile.
// Tables mirror the Supabase migrations in supabase/migrations/.

import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { ReviewState } from "../memory.ts";
import { aiGradeSchema, topicRowSchema, triesFrom, type AiGrade, type Answer, type Answers, type SavePatch, type TopicRow } from "../trainer.ts";
import { newSessionId, type NewSession, type Session, type Store } from "./types.ts";

const SCHEMA = `
create table if not exists trainer_answers (
  item_id     text primary key check (length(item_id) between 1 and 80),
  verdict     text check (verdict in ('T', 'F', 'U')),
  answer_text text not null default '' check (length(answer_text) <= 2000),
  num_answer  text not null default '' check (length(num_answer) <= 40),
  checked     integer not null default 0,
  ticks       text not null default '[]',
  tries       text not null default '[]',
  ai_grade    text,
  updated_at  text not null
);
create table if not exists trainer_seen (
  item_id     text primary key,
  first_seen  text not null
);
create table if not exists trainer_reviews (
  item_id     text primary key,
  stage       integer not null check (stage >= 0),
  due_on      text not null
);
create table if not exists trainer_sessions (
  id           text primary key,
  kind         text not null check (kind in ('mock', 'drill')),
  topic        text,
  item_ids     text not null,
  review_ids   text not null default '[]',
  minutes      integer,
  started_at   text not null,
  submitted_at text
);
create table if not exists trainer_attempts (
  session_id  text primary key references trainer_sessions (id) on delete cascade,
  saved_on    text not null,
  result_rows text not null
);
`;

type Row = Record<string, unknown>;

function json<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string") return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class SqliteStore implements Store {
  readonly name = "sqlite" as const;
  private db: DatabaseSync;

  constructor(file: string) {
    if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec("pragma journal_mode = wal; pragma foreign_keys = on;");
    this.db.exec(SCHEMA);
  }

  async getAnswers(itemIds?: string[]): Promise<Answers> {
    const rows = this.db.prepare("select * from trainer_answers").all() as Row[];
    const want = itemIds ? new Set(itemIds) : null;
    const out: Answers = {};
    for (const r of rows) {
      const id = String(r.item_id);
      if (want && !want.has(id)) continue;
      const g = aiGradeSchema.safeParse(json(r.ai_grade, null));
      out[id] = {
        verdict: (r.verdict as "T" | "F" | "U" | null) ?? null,
        text: String(r.answer_text ?? ""),
        num: String(r.num_answer ?? ""),
        checked: Boolean(r.checked),
        ticks: json<unknown[]>(r.ticks, []).map(Boolean),
        tries: triesFrom(json(r.tries, [])),
        grade: g.success ? g.data : null,
        updatedAt: String(r.updated_at),
      };
    }
    return out;
  }

  async saveAnswers(patches: SavePatch[], savedAt: string): Promise<void> {
    const get = this.db.prepare("select verdict, answer_text, num_answer from trainer_answers where item_id = ?");
    const upsert = this.db.prepare(`
      insert into trainer_answers (item_id, verdict, answer_text, num_answer, checked, ticks, tries, ai_grade, updated_at)
      values (?, ?, ?, ?, ?, ?, ?, null, ?)
      on conflict (item_id) do update set
        verdict = excluded.verdict, answer_text = excluded.answer_text, num_answer = excluded.num_answer,
        checked = excluded.checked, ticks = excluded.ticks,
        tries = case when ?9 then excluded.tries else trainer_answers.tries end,
        ai_grade = case when ?10 then null else trainer_answers.ai_grade end,
        updated_at = excluded.updated_at`);
    this.db.exec("begin");
    try {
      for (const p of patches) {
        const prev = get.get(p.itemId) as Row | undefined;
        const changed =
          !prev ||
          prev.verdict !== p.verdict ||
          prev.answer_text !== p.text ||
          prev.num_answer !== p.num;
        upsert.run(
          p.itemId,
          p.verdict,
          p.text,
          p.num,
          p.checked ? 1 : 0,
          JSON.stringify(p.ticks),
          JSON.stringify(p.tries ?? []),
          savedAt,
          p.tries !== undefined ? 1 : 0,
          changed ? 1 : 0,
        );
      }
      this.db.exec("commit");
    } catch (e) {
      this.db.exec("rollback");
      throw e;
    }
  }

  async setGrade(itemId: string, grade: AiGrade, a: Pick<Answer, "text" | "verdict" | "num">): Promise<boolean> {
    const r = this.db
      .prepare(
        `update trainer_answers set ai_grade = ?
         where item_id = ? and answer_text = ? and verdict is ? and num_answer = ?`,
      )
      .run(JSON.stringify(grade), itemId, a.text, a.verdict, a.num);
    return Number(r.changes) === 1;
  }

  async clearAnswers(itemIds: string[] | "all"): Promise<void> {
    if (itemIds === "all") {
      this.db.exec("delete from trainer_answers");
      return;
    }
    const del = this.db.prepare("delete from trainer_answers where item_id = ?");
    for (const id of itemIds) del.run(id);
  }

  async getSeen(): Promise<Set<string>> {
    const rows = this.db.prepare("select item_id from trainer_seen").all() as Row[];
    return new Set(rows.map((r) => String(r.item_id)));
  }

  async markSeen(itemIds: string[], at: string): Promise<void> {
    const ins = this.db.prepare("insert into trainer_seen (item_id, first_seen) values (?, ?) on conflict do nothing");
    for (const id of itemIds) ins.run(id, at);
  }

  async getReviews(): Promise<ReviewState[]> {
    const rows = this.db.prepare("select * from trainer_reviews").all() as Row[];
    return rows.map((r) => ({ itemId: String(r.item_id), stage: Number(r.stage), dueOn: String(r.due_on) }));
  }

  async putReview(itemId: string, state: ReviewState | null): Promise<void> {
    if (!state) {
      this.db.prepare("delete from trainer_reviews where item_id = ?").run(itemId);
      return;
    }
    this.db
      .prepare(
        `insert into trainer_reviews (item_id, stage, due_on) values (?, ?, ?)
         on conflict (item_id) do update set stage = excluded.stage, due_on = excluded.due_on`,
      )
      .run(itemId, state.stage, state.dueOn);
  }

  async createSession(s: NewSession): Promise<Session> {
    const id = newSessionId(s.kind);
    this.db.exec("begin");
    try {
      this.db
        .prepare(
          `insert into trainer_sessions (id, kind, topic, item_ids, review_ids, minutes, started_at)
           values (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, s.kind, s.topic, JSON.stringify(s.itemIds), JSON.stringify(s.reviewIds), s.minutes, s.startedAt);
      const ins = this.db.prepare("insert into trainer_seen (item_id, first_seen) values (?, ?) on conflict do nothing");
      for (const itemId of s.itemIds) ins.run(itemId, s.startedAt);
      this.db.exec("commit");
    } catch (e) {
      this.db.exec("rollback");
      throw e;
    }
    return (await this.getSession(id))!;
  }

  private toSession(r: Row, attempt: Row | undefined): Session {
    const rows = attempt ? topicRowSchema.array().safeParse(json(attempt.result_rows, null)) : null;
    return {
      id: String(r.id),
      kind: r.kind as Session["kind"],
      topic: (r.topic as string | null) ?? null,
      itemIds: json<string[]>(r.item_ids, []),
      reviewIds: json<string[]>(r.review_ids, []),
      minutes: r.minutes == null ? null : Number(r.minutes),
      startedAt: String(r.started_at),
      submittedAt: (r.submitted_at as string | null) ?? null,
      results: rows?.success ? rows.data : null,
      resultsOn: attempt ? String(attempt.saved_on) : null,
    };
  }

  async getSession(id: string): Promise<Session | null> {
    const r = this.db.prepare("select * from trainer_sessions where id = ?").get(id) as Row | undefined;
    if (!r) return null;
    const a = this.db.prepare("select * from trainer_attempts where session_id = ?").get(id) as Row | undefined;
    return this.toSession(r, a);
  }

  async listSessions(limit = 50): Promise<Session[]> {
    const rows = this.db.prepare("select * from trainer_sessions order by started_at desc limit ?").all(limit) as Row[];
    const att = this.db.prepare("select * from trainer_attempts where session_id = ?");
    return rows.map((r) => this.toSession(r, att.get(String(r.id)) as Row | undefined));
  }

  async submitSession(id: string, at: string): Promise<void> {
    this.db.prepare("update trainer_sessions set submitted_at = coalesce(submitted_at, ?) where id = ?").run(at, id);
  }

  async saveResults(id: string, rows: TopicRow[], on: string): Promise<void> {
    this.db
      .prepare(
        `insert into trainer_attempts (session_id, saved_on, result_rows) values (?, ?, ?)
         on conflict (session_id) do update set saved_on = excluded.saved_on, result_rows = excluded.result_rows`,
      )
      .run(id, on, JSON.stringify(rows));
  }

  close(): void {
    this.db.close();
  }
}
