import Link from "next/link";
import { ClearAnswers, StartDrill, StartMock } from "@/components/StartControls.tsx";
import { TopicChart } from "@/components/TopicChart.tsx";
import { bandChip, card, chip, eyebrow, link, LIMIT_STATEMENT } from "@/components/ui.ts";
import { ITEM_TYPES, mixTotal, TYPE_LABEL } from "@/lib/bank.ts";
import { aiEnabled } from "@/lib/claude/client.ts";
import { drawMock, dueReviews, seededRng, unseenByType } from "@/lib/memory.ts";
import { getStore } from "@/lib/store/index.ts";
import { loadSubject } from "@/lib/subject.ts";
import { BAND_LABEL, formatDay, overallPct } from "@/lib/trainer.ts";
import { today } from "@/lib/today.ts";

export const dynamic = "force-dynamic";

export default async function Home() {
  const { bank, exam } = loadSubject();
  const store = getStore();
  const [seen, reviews, sessions] = await Promise.all([store.getSeen(), store.getReviews(), store.listSessions(20)]);
  const day = today();
  const unseen = unseenByType(bank.items, seen);
  const probe = drawMock(bank.items, seen, exam, seededRng(1));
  const due = dueReviews(reviews, day);
  const topicNames = Object.fromEntries(exam.topics.map((t) => [t.id, t.name]));
  const latestMock = sessions.find((s) => s.kind === "mock" && s.results);
  const ai = aiEnabled();

  return (
    <div className="grid gap-5">
      <section className="grid gap-2">
        <span className={eyebrow}>Subject</span>
        <h1 className="text-2xl font-semibold tracking-tight">{exam.title}</h1>
        <p className="text-sm text-[#5B6478]">
          {bank.items.length} questions in your bank · {seen.size} seen · answer box {exam.answer_chars} characters
        </p>
        <div className="flex flex-wrap gap-2">
          <span className={`${chip} ${ai ? "bg-[#E8EEFA] text-[#2B4C9B]" : "bg-[#EDF0F5] text-[#5B6478]"}`}>
            {ai ? "AI grading on (Claude API)" : "Self-mark mode (no API key)"}
          </span>
          <span className={`${chip} bg-[#EDF0F5] text-[#5B6478]`}>
            Answers saved on the server ({store.name === "sqlite" ? "SQLite" : "Supabase"})
          </span>
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className={`${card} grid content-start gap-3`}>
          <h2 className="font-semibold">Timed mock</h2>
          <p className="text-sm text-[#2A3146]">
            {mixTotal(exam.mock.mix)} questions in {exam.mock.minutes} minutes, drawn only from questions you have never
            seen.
          </p>
          <ul className="grid gap-1 text-sm">
            {ITEM_TYPES.filter((t) => exam.mock.mix[t] > 0).map((t) => (
              <li key={t} className="flex justify-between gap-3">
                <span>
                  {exam.mock.mix[t]} × {TYPE_LABEL[t]}
                </span>
                <span className={`font-mono text-xs ${unseen[t] < exam.mock.mix[t] ? "text-[#9B2C2C]" : "text-[#5B6478]"}`}>
                  {unseen[t]} unseen
                </span>
              </li>
            ))}
          </ul>
          <StartMock blocked={probe.ok ? null : probe.message} />
        </section>

        <section className={`${card} grid content-start gap-3`}>
          <h2 className="font-semibold">Drill</h2>
          <p className="text-sm text-[#2A3146]">
            {exam.drill_size} questions, untimed. Missed questions come back first, after 1, 3 and 7 days.
          </p>
          <p className="text-sm">
            <span className="font-mono text-xs text-[#5B6478]">Due for review today:</span>{" "}
            <b>{due.length}</b>
            {reviews.length > due.length ? (
              <span className="text-[#5B6478]"> · {reviews.length - due.length} scheduled later</span>
            ) : null}
          </p>
          <StartDrill
            topics={exam.topics.map((t) => ({
              id: t.id,
              label: `${t.name} (${bank.items.filter((i) => i.topic === t.id && !seen.has(i.id)).length} unseen)`,
            }))}
          />
        </section>
      </div>

      {latestMock?.results ? (
        <section className={`${card} grid gap-3`}>
          <div className="flex flex-wrap items-baseline gap-3">
            <h2 className="font-semibold">Latest mock by topic</h2>
            <span className="font-mono text-xs text-[#5B6478]">
              {formatDay(latestMock.resultsOn!)} · overall {overallPct(latestMock.results)}%
            </span>
          </div>
          <TopicChart rows={latestMock.results} topics={topicNames} />
          <p className="text-[13px] text-[#83570A]">{LIMIT_STATEMENT}</p>
        </section>
      ) : null}

      <section className={`${card} grid gap-3`}>
        <h2 className="font-semibold">History</h2>
        {sessions.length === 0 ? (
          <p className="text-sm text-[#5B6478]">No sessions yet. Start a drill or a mock.</p>
        ) : (
          <ul className="grid gap-1.5 text-sm">
            {sessions.map((s) => {
              const worst = s.results?.reduce((w, r) => (r.pct < w.pct ? r : w), s.results[0]);
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Link href={`/session/${s.id}`} className={link}>
                    {s.kind === "mock" ? "Mock" : `Drill: ${s.topic ? topicNames[s.topic] : "all topics"}`}
                  </Link>
                  <span className="font-mono text-xs text-[#5B6478]">
                    {formatDay(today(Date.parse(s.startedAt)))} · {s.itemIds.length} questions
                  </span>
                  {s.results ? (
                    <>
                      <span className="font-mono text-xs">{overallPct(s.results)}%</span>
                      {worst ? (
                        <span className={`${chip} ${bandChip[worst.band]}`}>
                          weakest: {topicNames[worst.topic]} · {BAND_LABEL[worst.band]}
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <span className="font-mono text-xs text-[#8A93A6]">
                      {s.kind === "mock" && !s.submittedAt ? "in progress" : "not marked yet"}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="flex flex-wrap items-center gap-3 text-sm text-[#5B6478]">
        <ClearAnswers />
        <span>Clearing answers never re-opens seen questions to mocks.</span>
      </section>
    </div>
  );
}
