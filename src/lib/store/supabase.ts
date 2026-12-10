// Supabase store (optional, multi-user). Pass it a Supabase client that is
// already signed in as the learner: every table has row-level security that
// limits a learner to their own rows (supabase/migrations/). Never construct it
// with a service-role key.
//
// The app has no sign-in screen; wiring one up (and creating a per-request
// client from the learner's session) is left to whoever deploys it. See the
// README, "Multi-user with Supabase".
//
// Typed against the small slice of the supabase-js query builder it uses, so
// the package is not a dependency of the default (SQLite) install.

import type { ReviewState } from "../memory.ts";
import { aiGradeSchema, topicRowSchema, triesFrom, type AiGrade, type Answer, type Answers, type SavePatch, type TopicRow } from "../trainer.ts";
import { newSessionId, type NewSession, type Session, type Store } from "./types.ts";

type Result<T = unknown> = PromiseLike<{ data: T | null; error: { message: string } | null }>;

type Query = any;
export interface SupabaseLike {
  from(table: string): Query;
  rpc(fn: string, args: Record<string, unknown>): Result;
}

type Row = Record<string, unknown>;

async function run<T = Row[]>(q: Result<T>): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(`Supabase: ${error.message}`);
  return data as T;
}

/** `bank` namespaces item ids per subject, so two subjects can reuse an id. */
export class SupabaseStore implements Store {
  readonly name = "supabase" as const;
  private db: SupabaseLike;
  private bank: string;
  constructor(db: SupabaseLike, bank: string) {
    this.db = db;
    this.bank = bank;
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(bank)) throw new Error("bank must be a short lowercase slug");
  }

  async getAnswers(itemIds?: string[]): Promise<Answers> {
    let q = this.db.from("trainer_answers").select("*").eq("bank", this.bank);
    if (itemIds) q = q.in("item_id", itemIds);
    const rows = (await run<Row[]>(q)) ?? [];
    const out: Answers = {};
    for (const r of rows) {
      const g = aiGradeSchema.safeParse(r.ai_grade);
      out[String(r.item_id)] = {
        verdict: (r.verdict as "T" | "F" | "U" | null) ?? null,
        text: String(r.answer_text ?? ""),
        num: String(r.num_answer ?? ""),
        checked: Boolean(r.checked),
        ticks: ((r.ticks as unknown[]) ?? []).map(Boolean),
        tries: triesFrom(r.tries),
        grade: g.success ? g.data : null,
        updatedAt: String(r.updated_at),
      };
    }
    return out;
  }

  async saveAnswers(patches: SavePatch[], savedAt: string): Promise<void> {
    const prev = await this.getAnswers(patches.map((p) => p.itemId));
    const row = (p: SavePatch) => {
      const o = prev[p.itemId];
      const changed = !o || o.verdict !== p.verdict || o.text !== p.text || o.num !== p.num;
      return {
        bank: this.bank,
        item_id: p.itemId,
        verdict: p.verdict,
        answer_text: p.text,
        num_answer: p.num,
        checked: p.checked,
        ticks: p.ticks,
        // Always name ai_grade: in a mixed batch PostgREST would fill a missing key with null.
        ai_grade: changed ? null : (o?.grade ?? null),
        updated_at: savedAt,
      };
    };
    // Patches without `tries` go in their own upsert that never names the
    // column, so stored attempts survive (PostgREST fills a missing key in a
    // mixed batch with the column default).
    const withTries = patches.filter((p) => p.tries !== undefined).map((p) => ({ ...row(p), tries: p.tries }));
    const without = patches.filter((p) => p.tries === undefined).map(row);
    for (const rows of [withTries, without]) {
      if (rows.length) await run(this.db.from("trainer_answers").upsert(rows, { onConflict: "member_id,bank,item_id" }));
    }
  }

  async setGrade(itemId: string, grade: AiGrade, a: Pick<Answer, "text" | "verdict" | "num">): Promise<boolean> {
    let q = this.db
      .from("trainer_answers")
      .update({ ai_grade: grade })
      .eq("bank", this.bank)
      .eq("item_id", itemId)
      .eq("answer_text", a.text)
      .eq("num_answer", a.num);
    q = a.verdict === null ? q.is("verdict", null) : q.eq("verdict", a.verdict);
    const rows = (await run<Row[]>(q.select("item_id"))) ?? [];
    return rows.length === 1;
  }

  async clearAnswers(itemIds: string[] | "all"): Promise<void> {
    let q = this.db.from("trainer_answers").delete().eq("bank", this.bank);
    if (itemIds !== "all") q = q.in("item_id", itemIds);
    await run(q);
  }

  async getSeen(): Promise<Set<string>> {
    const rows = (await run<Row[]>(this.db.from("trainer_seen").select("item_id").eq("bank", this.bank))) ?? [];
    return new Set(rows.map((r) => String(r.item_id)));
  }

  async markSeen(itemIds: string[], at: string): Promise<void> {
    if (!itemIds.length) return;
    await run(
      this.db
        .from("trainer_seen")
        .upsert(itemIds.map((item_id) => ({ bank: this.bank, item_id, first_seen: at })), {
          onConflict: "member_id,bank,item_id",
          ignoreDuplicates: true,
        }),
    );
  }

  async getReviews(): Promise<ReviewState[]> {
    const rows = (await run<Row[]>(this.db.from("trainer_reviews").select("*").eq("bank", this.bank))) ?? [];
    return rows.map((r) => ({ itemId: String(r.item_id), stage: Number(r.stage), dueOn: String(r.due_on) }));
  }

  async putReview(itemId: string, state: ReviewState | null): Promise<void> {
    if (!state) {
      await run(this.db.from("trainer_reviews").delete().eq("bank", this.bank).eq("item_id", itemId));
      return;
    }
    await run(
      this.db
        .from("trainer_reviews")
        .upsert({ bank: this.bank, item_id: itemId, stage: state.stage, due_on: state.dueOn }, { onConflict: "member_id,bank,item_id" }),
    );
  }

  async createSession(s: NewSession): Promise<Session> {
    const id = newSessionId(s.kind);
    // One transaction in Postgres: the session row and its seen rows.
    await run(
      this.db.rpc("trainer_start_session", {
        p_id: id,
        p_bank: this.bank,
        p_kind: s.kind,
        p_topic: s.topic,
        p_item_ids: s.itemIds,
        p_review_ids: s.reviewIds,
        p_minutes: s.minutes,
        p_started_at: s.startedAt,
      }),
    );
    return (await this.getSession(id))!;
  }

  private toSession(r: Row): Session {
    const parsed = r.result_rows ? topicRowSchema.array().safeParse(r.result_rows) : null;
    return {
      id: String(r.id),
      kind: r.kind as Session["kind"],
      topic: (r.topic as string | null) ?? null,
      itemIds: (r.item_ids as string[]) ?? [],
      reviewIds: (r.review_ids as string[]) ?? [],
      minutes: r.minutes == null ? null : Number(r.minutes),
      startedAt: String(r.started_at),
      submittedAt: (r.submitted_at as string | null) ?? null,
      results: parsed?.success ? parsed.data : null,
      resultsOn: (r.results_on as string | null) ?? null,
    };
  }

  async getSession(id: string): Promise<Session | null> {
    const rows = (await run<Row[]>(this.db.from("trainer_sessions").select("*").eq("bank", this.bank).eq("id", id))) ?? [];
    return rows[0] ? this.toSession(rows[0]) : null;
  }

  async listSessions(limit = 50): Promise<Session[]> {
    const rows =
      (await run<Row[]>(
        this.db.from("trainer_sessions").select("*").eq("bank", this.bank).order("started_at", { ascending: false }).limit(limit),
      )) ?? [];
    return rows.map((r) => this.toSession(r));
  }

  async submitSession(id: string, at: string): Promise<void> {
    await run(
      this.db.from("trainer_sessions").update({ submitted_at: at }).eq("bank", this.bank).eq("id", id).is("submitted_at", null),
    );
  }

  async saveResults(id: string, rows: TopicRow[], on: string): Promise<void> {
    await run(
      this.db.from("trainer_sessions").update({ result_rows: rows, results_on: on }).eq("bank", this.bank).eq("id", id),
    );
  }

  close(): void {}
}
