import { BAND_LABEL, type TopicRow } from "@/lib/trainer.ts";
import { bandChip, chip } from "./ui.ts";

const BAR: Record<string, string> = {
  solid: "bg-[#3C8D64]",
  review: "bg-[#C9932E]",
  priority: "bg-[#C0504D]",
  open: "bg-[#AEB6C6]",
};

/** Score by topic: one bar per topic, points earned out of points possible. */
export function TopicChart({ rows, topics }: { rows: TopicRow[]; topics: Record<string, string> }) {
  return (
    <ul className="grid gap-2.5">
      {rows.map((r) => (
        <li key={r.topic} className="grid grid-cols-[minmax(8rem,12rem)_1fr_auto] items-center gap-3">
          <span className="truncate text-sm text-[#2A3146]">{topics[r.topic] ?? r.topic}</span>
          <span className="relative h-3 overflow-hidden rounded-full bg-[#EDF0F5]" aria-hidden>
            <span className={`absolute inset-y-0 left-0 rounded-full ${BAR[r.band]}`} style={{ width: `${r.pct}%` }} />
          </span>
          <span className="flex items-center gap-2">
            <span className="w-32 whitespace-nowrap text-right font-mono text-xs tabular-nums text-[#2A3146]">
              {r.pts}/{r.max} pts · {r.pct}%
            </span>
            <span className={`${chip} ${bandChip[r.band]}`}>{BAND_LABEL[r.band]}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
