"use client";

import { useRef, useState } from "react";
import { hasVerdict, numberRight, TYPE_LABEL, VERDICT_NAME, type Item, type Verdict } from "@/lib/bank.ts";
import { itemStatus, retryPatch, scoreLine, tryLine, verdictRight, type Answer } from "@/lib/trainer.ts";
import { btnGhost, btnPrimary, eyebrow } from "./ui.ts";

const VERDICTS: Verdict[] = ["T", "F", "U"];

export type CardMode = "exam" | "mark" | "drill";

export function ItemCard({
  item,
  answer,
  label,
  topic,
  mode,
  today,
  answerChars,
  aiOn,
  review,
  onChange,
  onGrade,
}: {
  item: Item;
  answer: Answer;
  label: string;
  topic: string;
  /** exam: answering a timed mock; mark: a submitted mock; drill: untimed practice. */
  mode: CardMode;
  today: string;
  answerChars: number;
  aiOn: boolean;
  /** A spaced-review item in a drill. */
  review?: boolean;
  onChange: (patch: Partial<Answer>) => void;
  onGrade: () => Promise<string | null>;
}) {
  const revealRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [grading, setGrading] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const locked = mode === "mark";
  const len = answer.text.length;
  const status = itemStatus(item, answer);
  const domId = `q-${item.id.replace(/[^A-Za-z0-9_-]/g, "_")}`;
  const verdictItem = item.type === "tfu" || (item.type === "quote" && hasVerdict(item));

  function check() {
    if (!answer.checked) onChange({ checked: true });
    setOpen(true);
    requestAnimationFrame(() => revealRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  }

  function tick(i: number, on: boolean) {
    const ticks = item.points.map((_, k) => Boolean(answer.ticks[k]));
    ticks[i] = on;
    onChange({ ticks });
  }

  async function grade() {
    setGrading(true);
    setGradeError(null);
    const err = await onGrade();
    setGrading(false);
    if (err) setGradeError(err);
  }

  return (
    <article id={domId} className="grid min-w-0 gap-3 rounded-2xl border border-[#E3E7EF] bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-mono text-xs font-semibold text-[#2B4C9B]">{label}</span>
        <span className={eyebrow}>{TYPE_LABEL[item.type]}</span>
        <span className={eyebrow}>{topic}</span>
        {review ? <span className={`${eyebrow} text-[#83570A]`}>Review: missed before</span> : null}
        {status ? (
          <span className={`ml-auto font-mono text-[11px] ${status === "right" ? "text-[#1B6B45]" : "text-[#9B2C2C]"}`}>
            {status === "right" ? "Full marks" : "Marked"}
          </span>
        ) : null}
      </div>

      {item.type === "quote" ? (
        <figure className="rounded-lg border-l-4 border-[#C9D3EA] bg-[#F6F8FC] px-3 py-2.5">
          <figcaption className={`${eyebrow} mb-1`}>{item.excerptLabel}</figcaption>
          <blockquote className="whitespace-pre-wrap text-[14.5px] italic leading-relaxed text-[#2A3146]">{item.excerpt}</blockquote>
        </figure>
      ) : null}

      <p className="whitespace-pre-wrap text-[15.5px] leading-relaxed text-[#141A2B]">{item.stem}</p>

      {verdictItem ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Verdict">
          {VERDICTS.map((v) => {
            const on = answer.verdict === v;
            return (
              <button
                key={v}
                type="button"
                aria-pressed={on}
                disabled={locked}
                onClick={() => onChange({ verdict: on ? null : v })}
                className={`min-h-[38px] min-w-[84px] rounded-lg border px-3 text-sm font-semibold ${
                  on ? "border-[#2B4C9B] bg-[#E8EEFA] text-[#2B4C9B]" : "border-[#D3D9E6] bg-white text-[#5B6478] hover:border-[#2B4C9B]"
                } disabled:cursor-default`}
              >
                {VERDICT_NAME[v]}
              </button>
            );
          })}
        </div>
      ) : null}

      {item.type === "calc" ? (
        <label className="flex flex-wrap items-center gap-2 text-sm text-[#2A3146]">
          <span className="font-semibold">Your number</span>
          <input
            inputMode="decimal"
            value={answer.num}
            readOnly={locked}
            maxLength={40}
            onChange={(e) => onChange({ num: e.target.value })}
            className="w-36 rounded-lg border border-[#D3D9E6] bg-[#FAFBFD] px-3 py-1.5 font-mono text-[15px] outline-none focus:border-[#2B4C9B]"
          />
          {item.unit ? <span className="text-[#5B6478]">{item.unit}</span> : null}
        </label>
      ) : null}

      <label className="sr-only" htmlFor={`${domId}-text`}>
        Your answer
      </label>
      <textarea
        id={`${domId}-text`}
        value={answer.text}
        readOnly={locked}
        maxLength={answerChars}
        onChange={(e) => onChange({ text: e.target.value })}
        placeholder={
          item.type === "calc"
            ? "Working in one line, then what the number means."
            : verdictItem
              ? "Verdict first, then the one mechanism that decides it."
              : "Lead with your answer, then explain the one mechanism."
        }
        className="min-h-[104px] w-full resize-y rounded-lg border border-[#D3D9E6] bg-[#FAFBFD] px-3 py-2 text-[15px] leading-normal text-[#141A2B] outline-none read-only:bg-[#F3F5F9] focus:border-[#2B4C9B]"
      />

      <div className="flex flex-wrap items-center gap-3">
        {mode !== "exam" && !answer.checked ? (
          <button type="button" className={btnPrimary} onClick={check}>
            Check
          </button>
        ) : null}
        {mode !== "exam" && answer.checked ? (
          <>
            <button type="button" className={btnPrimary} aria-expanded={open} onClick={() => (open ? setOpen(false) : check())}>
              {open ? "Hide answer" : "Show answer"}
            </button>
            {mode === "drill" ? (
              <button
                type="button"
                className={btnGhost}
                onClick={() => {
                  onChange(retryPatch(item, answer, today));
                  setOpen(false);
                }}
              >
                Try again (blank)
              </button>
            ) : null}
          </>
        ) : null}
        <span className={`ml-auto font-mono text-[11.5px] ${len > answerChars * 0.9 ? "text-[#83570A]" : "text-[#8A93A6]"}`}>
          {len} / {answerChars}
        </span>
      </div>

      {answer.checked && open ? (
        <div ref={revealRef} className="grid gap-2 border-t border-[#E3E7EF] pt-3">
          {hasVerdict(item) ? (
            <p className={`text-sm font-semibold ${verdictRight(item, answer.verdict) ? "text-[#1B6B45]" : "text-[#9B2C2C]"}`}>
              {answer.verdict ? `Your verdict: ${VERDICT_NAME[answer.verdict]}. ` : "No verdict picked. "}
              Key: {VERDICT_NAME[item.verdict!]}
              {item.alsoAccept ? ` (${VERDICT_NAME[item.alsoAccept]} also accepted)` : ""}
            </p>
          ) : null}
          {item.type === "calc" ? (
            <p className={`text-sm font-semibold ${numberRight(item, answer.num) ? "text-[#1B6B45]" : "text-[#9B2C2C]"}`}>
              {answer.num ? `Your number: ${answer.num}. ` : "No number given. "}
              Answer: {item.answer}
              {item.unit ? ` ${item.unit}` : ""} (within ±{item.tolerance})
            </p>
          ) : null}
          <div className="rounded-lg bg-[#F2F5FB] px-3 py-2.5 text-[14.5px] leading-relaxed text-[#1E2A4A]">
            <span className={`${eyebrow} mb-1 block`}>Model answer · {item.model.length} characters</span>
            {item.model}
          </div>

          {answer.grade ? (
            <div className="grid gap-1.5 rounded-lg border border-[#C9D3EA] bg-[#FBFCFE] px-3 py-2.5 text-[14px] leading-relaxed">
              <span className={eyebrow}>Claude&apos;s grade (a study aid, not an official grade)</span>
              <p className="text-[#1E2A4A]">{answer.grade.feedback}</p>
              <ul className="grid gap-1 text-[13.5px]">
                {item.points.map((p, i) => {
                  const g = answer.grade!.points[i];
                  return (
                    <li key={i} className={g?.met ? "text-[#1B6B45]" : "text-[#9B2C2C]"}>
                      {g?.met ? "Met" : "Missed"}: {p}
                      {g?.met && g.evidence ? <span className="text-[#5B6478]"> (you wrote: &ldquo;{g.evidence}&rdquo;)</span> : null}
                    </li>
                  );
                })}
              </ul>
              <span className="font-mono text-[11px] text-[#8A93A6]">The ticks below were set from this grade; change any you disagree with.</span>
            </div>
          ) : null}

          {answer.tries.map((t, i) => (
            <div key={i} className="rounded-lg border border-dashed border-[#D3D9E6] px-3 py-2.5 text-[14px] leading-relaxed text-[#5B6478]">
              <span className={`${eyebrow} mb-1 block`}>
                {i === 0 ? "Earlier attempt" : "Before that"} · {tryLine(t)}
              </span>
              <span className="whitespace-pre-wrap">{t.text.trim() || "(blank)"}</span>
            </div>
          ))}

          <div className="flex flex-wrap items-center gap-3">
            <p className={`${eyebrow} mt-1`}>Marking points: tick what your answer made</p>
            {aiOn ? (
              <button type="button" className={`${btnGhost} ml-auto`} disabled={grading} onClick={grade}>
                {grading ? "Grading..." : answer.grade ? "Grade again with Claude" : "Grade with Claude"}
              </button>
            ) : null}
          </div>
          {gradeError ? <p className="text-sm text-[#9B2C2C]">{gradeError}</p> : null}
          <ul className="grid gap-1.5">
            {item.points.map((p, i) => (
              <li key={i}>
                <label className="flex cursor-pointer items-start gap-2 text-sm text-[#141A2B]">
                  <input
                    type="checkbox"
                    checked={Boolean(answer.ticks[i])}
                    onChange={(e) => tick(i, e.target.checked)}
                    className="mt-1 h-4 w-4 accent-[#2B4C9B]"
                  />
                  <span>{p}</span>
                </label>
              </li>
            ))}
          </ul>
          <span className={`font-mono text-xs ${status === "right" ? "text-[#1B6B45]" : "text-[#5B6478]"}`}>
            {scoreLine(item, answer)}
            {item.type === "calc" ? (numberRight(item, answer.num) ? " · number right" : " · number wrong") : ""}
          </span>
          <span className="font-mono text-[11px] text-[#8A93A6]">Source: {item.source}</span>
          {item.more ? (
            <div className="rounded-lg bg-[#F2F5FB]/70 px-3 py-2.5 text-[14px] leading-relaxed text-[#5B6478]">
              <span className={`${eyebrow} mb-1 block`}>Extra, not needed for the marks</span>
              {item.more}
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
