"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { gradeItem, saveResults, submitSession } from "@/app/actions.ts";
import type { Item } from "@/lib/bank.ts";
import { allMarked, formatTimer, overallPct, topicRows, type Answers, type TopicRow } from "@/lib/trainer.ts";
import { ItemCard } from "./ItemCard.tsx";
import { TopicChart } from "./TopicChart.tsx";
import { btnGhost, btnPrimary, card, eyebrow, LIMIT_STATEMENT } from "./ui.ts";
import { useAutosave } from "./useAutosave.ts";

export interface SessionProps {
  id: string;
  kind: "mock" | "drill";
  title: string;
  items: Item[];
  reviewIds: string[];
  topics: Record<string, string>;
  initialAnswers: Answers;
  startedAt: string;
  minutes: number | null;
  submittedAt: string | null;
  savedResults: TopicRow[] | null;
  today: string;
  answerChars: number;
  aiOn: boolean;
  storeName: string;
}

const STATUS_LABEL = { saved: "Saved on the server", saving: "Saving...", error: "Not saved yet, retrying" };

export function SessionView(p: SessionProps) {
  const router = useRouter();
  const knownItems = useMemo(() => new Set(p.items.map((i) => i.id)), [p.items]);
  const { answers, status, edit, setLocal, flushNow } = useAutosave(`gym-outbox:${p.id}`, p.initialAnswers, knownItems);
  const [submitted, setSubmitted] = useState(Boolean(p.submittedAt));
  const [results, setResults] = useState<TopicRow[] | null>(p.savedResults);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [grading, setGrading] = useState(false);

  const examMode = p.kind === "mock" && !submitted;
  const deadline = p.minutes ? Date.parse(p.startedAt) + p.minutes * 60_000 : null;
  const [left, setLeft] = useState<number | null>(null);
  const autoSubmitted = useRef(false);

  async function submit() {
    setBusy(true);
    setError(null);
    const saved = await flushNow();
    if (!saved) {
      setBusy(false);
      setError("Some answers have not reached the server yet. Check your connection; they are kept and will retry.");
      return;
    }
    const r = await submitSession(p.id);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setSubmitted(true);
    window.scrollTo({ top: 0 });
  }

  useEffect(() => {
    if (!examMode || !deadline) return;
    const tick = () => {
      const s = Math.round((deadline - Date.now()) / 1000);
      setLeft(s);
      if (s <= 0 && !autoSubmitted.current) {
        autoSubmitted.current = true;
        void submit();
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
    // submit is stable enough for this timer; re-arming on every render would reset it.
  }, [examMode, deadline]);

  const rows = topicRows(p.items, answers);
  const ready = allMarked(rows);

  async function save() {
    setBusy(true);
    setError(null);
    if (!(await flushNow())) {
      setBusy(false);
      return setError("Some marks have not reached the server yet; try again in a moment.");
    }
    const r = await saveResults(p.id);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setResults(r.rows);
    router.refresh();
  }

  async function grade(itemId: string): Promise<string | null> {
    if (!(await flushNow())) return "Your answer has not reached the server yet; try again in a moment.";
    const r = await gradeItem(itemId);
    if (!r.ok) return r.error;
    setLocal(itemId, { grade: r.grade });
    // Suggested ticks from the grade; the learner can change them.
    edit(itemId, { checked: true, ticks: r.grade.points.map((g) => g.met) });
    return null;
  }

  async function gradeAll() {
    setGrading(true);
    setError(null);
    for (const it of p.items) {
      const a = answers[it.id];
      if (a?.grade || !(a?.text.trim() || a?.num.trim())) continue;
      const err = await grade(it.id);
      if (err) {
        setError(err);
        break;
      }
    }
    setGrading(false);
  }

  const answered = p.items.filter((i) => (answers[i.id]?.text.trim() || answers[i.id]?.num.trim() || answers[i.id]?.verdict)).length;

  return (
    <div className="grid gap-4">
      <div className={`${card} ${examMode ? "sticky top-2 z-10 shadow-sm" : ""} flex flex-wrap items-center gap-x-4 gap-y-2`}>
        <div className="grid min-w-0 flex-1">
          <span className={eyebrow}>{p.kind === "mock" ? (examMode ? "Timed mock" : "Mock: marking") : "Drill"}</span>
          <span className="truncate font-semibold">{p.title}</span>
        </div>
        {examMode && left !== null ? (
          <span
            className={`font-mono text-2xl tabular-nums ${left < 60 ? "text-[#9B2C2C]" : "text-[#141A2B]"}`}
            aria-label="Time left"
          >
            {formatTimer(Math.max(left, 0))}
          </span>
        ) : null}
        <span className="font-mono text-[11px] text-[#5B6478]">
          {answered}/{p.items.length} answered ·{" "}
          <span className={status === "error" ? "text-[#9B2C2C]" : ""}>{STATUS_LABEL[status]}</span>
        </span>
        <div className="flex gap-2">
          {examMode ? (
            <button type="button" className={btnPrimary} disabled={busy} onClick={submit}>
              Submit mock
            </button>
          ) : (
            <Link href="/" className={btnGhost}>
              Home
            </Link>
          )}
        </div>
      </div>

      {examMode ? (
        <p className="text-sm text-[#5B6478]">
          Answer in the boxes; every keystroke is saved to the server ({p.storeName}). Model answers and marking
          points appear after you submit. The mock submits itself when the time runs out.
        </p>
      ) : (
        <div className={`${card} grid gap-2`}>
          <p className="text-sm text-[#2A3146]">
            {p.kind === "mock" ? "Submitted. " : ""}For each question: <b>Check</b>, read the model answer, then tick the
            marking points your answer made.
            {p.aiOn ? " Or let Claude suggest the ticks, then correct them." : " (AI grading is off: no API key on the server.)"}
          </p>
          {p.aiOn ? (
            <div>
              <button type="button" className={btnGhost} disabled={grading} onClick={gradeAll}>
                {grading ? "Grading..." : "Grade all with Claude"}
              </button>
            </div>
          ) : null}
          <p className="text-[13px] text-[#83570A]">{LIMIT_STATEMENT}</p>
        </div>
      )}

      {p.items.map((it, i) => (
        <ItemCard
          key={it.id}
          item={it}
          answer={answers[it.id] ?? { verdict: null, text: "", num: "", checked: false, ticks: [], tries: [], grade: null, updatedAt: null }}
          label={String(i + 1)}
          topic={p.topics[it.topic] ?? it.topic}
          mode={examMode ? "exam" : p.kind === "mock" ? "mark" : "drill"}
          today={p.today}
          answerChars={p.answerChars}
          aiOn={p.aiOn}
          review={p.reviewIds.includes(it.id)}
          onChange={(patch) => edit(it.id, patch)}
          onGrade={() => grade(it.id)}
        />
      ))}

      {examMode ? (
        <div className="flex justify-end">
          <button type="button" className={btnPrimary} disabled={busy} onClick={submit}>
            Submit mock
          </button>
        </div>
      ) : (
        <section className={`${card} grid gap-3`} aria-labelledby="results-h">
          <div className="flex flex-wrap items-baseline gap-3">
            <h2 id="results-h" className="text-lg font-semibold">
              Score by topic
            </h2>
            {ready ? <span className="font-mono text-sm text-[#2A3146]">Overall {overallPct(rows)}%</span> : null}
          </div>
          <TopicChart rows={rows} topics={p.topics} />
          {!ready ? <p className="text-sm text-[#5B6478]">Mark every question to see your full score.</p> : null}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={btnPrimary} disabled={!ready || busy} onClick={save}>
              {results ? "Save results again" : "Save results"}
            </button>
            {results ? (
              <span className="text-sm text-[#1B6B45]">
                Saved. Missed questions come back in drills after 1, 3 and 7 days.
              </span>
            ) : (
              <span className="text-sm text-[#5B6478]">Saving schedules your missed questions for spaced review.</span>
            )}
          </div>
          <p className="rounded-lg bg-[#FBF6EA] px-3 py-2 text-[13px] text-[#6B4A0A]">{LIMIT_STATEMENT}</p>
        </section>
      )}
      {error ? (
        <p role="alert" className="text-sm text-[#9B2C2C]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
