// Storage adapter interface. The app talks only to this; `sqlite` (default,
// single user, zero setup) and `supabase` (optional, multi-user with RLS)
// implement it. Every answer lives here: the browser keeps no answer of its own.

import type { ReviewState } from "../memory.ts";
import type { AiGrade, Answer, Answers, SavePatch, TopicRow } from "../trainer.ts";

export type SessionKind = "mock" | "drill";

export interface Session {
  id: string;
  kind: SessionKind;
  /** Drill topic filter (null = all topics; always null for mocks). */
  topic: string | null;
  itemIds: string[];
  /** Due-review items in a drill (subset of itemIds). */
  reviewIds: string[];
  minutes: number | null;
  startedAt: string;
  submittedAt: string | null;
  /** Score by topic once the learner saves the marked results. */
  results: TopicRow[] | null;
  resultsOn: string | null;
}

export interface NewSession {
  kind: SessionKind;
  topic: string | null;
  itemIds: string[];
  reviewIds: string[];
  minutes: number | null;
  startedAt: string;
}

export interface Store {
  readonly name: "sqlite" | "supabase";
  getAnswers(itemIds?: string[]): Promise<Answers>;
  /** Upsert answers. A change to text, verdict or number clears a stale AI grade. */
  saveAnswers(patches: SavePatch[], savedAt: string): Promise<void>;
  /**
   * Attach a grade only if the stored answer still matches `gradedAnswer`
   * (text, verdict, number). Returns false if it changed meanwhile.
   */
  setGrade(itemId: string, grade: AiGrade, gradedAnswer: Pick<Answer, "text" | "verdict" | "num">): Promise<boolean>;
  /** Delete answers. The seen log is kept on purpose: a reset never re-opens seen items to mocks. */
  clearAnswers(itemIds: string[] | "all"): Promise<void>;
  getSeen(): Promise<Set<string>>;
  markSeen(itemIds: string[], at: string): Promise<void>;
  getReviews(): Promise<ReviewState[]>;
  /** Set (or with null, remove) an item's review state. */
  putReview(itemId: string, state: ReviewState | null): Promise<void>;
  /**
   * Record a new session AND mark its items seen, in one transaction where the
   * backend allows it: a mock is never shown without its items counted as seen.
   */
  createSession(s: NewSession): Promise<Session>;
  getSession(id: string): Promise<Session | null>;
  listSessions(limit?: number): Promise<Session[]>;
  submitSession(id: string, at: string): Promise<void>;
  saveResults(id: string, rows: TopicRow[], on: string): Promise<void>;
  close(): void;
}

export function newSessionId(kind: SessionKind, nowMs = Date.now()): string {
  const rand = Math.floor(Math.random() * 36 ** 4)
    .toString(36)
    .padStart(4, "0");
  return `${kind === "mock" ? "m" : "d"}-${nowMs.toString(36)}-${rand}`;
}
