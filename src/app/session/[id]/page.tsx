import { notFound } from "next/navigation";
import { SessionView } from "@/components/SessionView.tsx";
import { itemIndex, topicName } from "@/lib/bank.ts";
import { aiEnabled } from "@/lib/claude/client.ts";
import { getStore } from "@/lib/store/index.ts";
import { loadSubject } from "@/lib/subject.ts";
import { today } from "@/lib/today.ts";

export const dynamic = "force-dynamic";

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { bank, exam } = loadSubject();
  const store = getStore();
  const s = await store.getSession(id);
  if (!s) notFound();
  const idx = itemIndex(bank);
  const items = s.itemIds.map((i) => idx.get(i)).filter((i) => !!i);
  const answers = await store.getAnswers(s.itemIds);
  const title =
    s.kind === "mock"
      ? `${exam.title}: ${items.length} questions, ${s.minutes} minutes`
      : `${s.topic ? topicName(exam, s.topic) : "All topics"}: ${items.length} questions`;
  return (
    <SessionView
      id={s.id}
      kind={s.kind}
      title={title}
      items={items}
      reviewIds={s.reviewIds}
      topics={Object.fromEntries(exam.topics.map((t) => [t.id, t.name]))}
      initialAnswers={answers}
      startedAt={s.startedAt}
      minutes={s.minutes}
      submittedAt={s.submittedAt}
      savedResults={s.results}
      today={today()}
      answerChars={exam.answer_chars}
      aiOn={aiEnabled()}
      storeName={store.name === "sqlite" ? "SQLite" : "Supabase"}
    />
  );
}
