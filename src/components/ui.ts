// Shared Tailwind class strings (calm exam look: monospace for counters, eyebrows and the timer).

export const card = "rounded-2xl border border-[#E3E7EF] bg-white p-4 sm:p-5";
export const eyebrow = "font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#8A93A6]";
export const btnPrimary =
  "min-h-9 rounded-lg bg-[#2B4C9B] px-3 py-1.5 text-sm font-semibold text-white hover:bg-[#1F3A7A] disabled:opacity-50";
export const btnGhost =
  "min-h-9 rounded-lg border border-[#D3D9E6] bg-white px-3 py-1.5 text-sm text-[#141A2B] hover:border-[#2B4C9B] disabled:opacity-50";
export const link = "font-semibold text-[#2B4C9B] hover:underline";

export const bandChip: Record<string, string> = {
  solid: "bg-[#DDF0E6] text-[#1B6B45]",
  review: "bg-[#F6ECD6] text-[#83570A]",
  priority: "bg-[#F6E0E0] text-[#9B2C2C]",
  open: "bg-[#EDF0F5] text-[#5B6478]",
};
export const chip = "whitespace-nowrap rounded px-2 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.06em]";

export const LIMIT_STATEMENT =
  "LLM grading is a study aid, not an official grade. It can be wrong or inconsistent; check its reasons against the model answer and your notes.";
