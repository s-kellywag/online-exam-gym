import assert from "node:assert/strict";
import { test } from "node:test";
import { SupabaseStore, type SupabaseLike } from "./supabase.ts";

// A fake query builder that records the chain and resolves to canned data.
function fakeClient(data: Record<string, unknown[]> = {}) {
  const calls: { table: string; chain: [string, unknown[]][] }[] = [];
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const client: SupabaseLike = {
    from(table: string) {
      const rec = { table, chain: [] as [string, unknown[]][] };
      calls.push(rec);
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "is", "upsert", "update", "delete", "order", "limit"]) {
        q[m] = (...args: unknown[]) => {
          rec.chain.push([m, args]);
          return q;
        };
      }
      q.then = (res: (v: unknown) => unknown) => res({ data: data[table] ?? [], error: null });
      return q;
    },
    rpc(fn, args) {
      rpcs.push({ fn, args });
      return Promise.resolve({ data: null, error: null });
    },
  };
  return { client, calls, rpcs };
}

test("every query is scoped to the bank (RLS scopes it to the learner)", async () => {
  const f = fakeClient({ trainer_seen: [{ item_id: "a" }] });
  const s = new SupabaseStore(f.client, "statistics");
  assert.deepEqual([...(await s.getSeen())], ["a"]);
  await s.getAnswers(["a"]);
  await s.clearAnswers("all");
  for (const c of f.calls) assert.ok(c.chain.some(([m, a]) => m === "eq" && a[0] === "bank" && a[1] === "statistics"), c.table);
});

test("saves without tries never name the tries column", async () => {
  const f = fakeClient();
  const s = new SupabaseStore(f.client, "statistics");
  await s.saveAnswers([{ itemId: "a", verdict: null, text: "x", num: "", checked: false, ticks: [] }], "2026-03-01T00:00:00.000Z");
  const up = f.calls.find((c) => c.table === "trainer_answers" && c.chain.some(([m]) => m === "upsert"))!;
  const rows = up.chain.find(([m]) => m === "upsert")![1][0] as Record<string, unknown>[];
  assert.ok(!("tries" in rows[0]));
  assert.equal(rows[0].ai_grade, null, "a new answer starts ungraded");
});

test("starting a session uses the one-transaction RPC", async () => {
  const f = fakeClient({ trainer_sessions: [{ id: "m-x-1", kind: "mock", item_ids: ["a"], review_ids: [], started_at: "t" }] });
  const s = new SupabaseStore(f.client, "statistics");
  await s.createSession({ kind: "mock", topic: null, itemIds: ["a"], reviewIds: [], minutes: 20, startedAt: "t" });
  assert.equal(f.rpcs[0].fn, "trainer_start_session");
  assert.deepEqual(f.rpcs[0].args.p_item_ids, ["a"]);
});

test("rejects a bad bank slug", () => {
  assert.throws(() => new SupabaseStore(fakeClient().client, "Bad Slug!"));
});
