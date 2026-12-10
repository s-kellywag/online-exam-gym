"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { clearAllAnswers, startDrill, startMock } from "@/app/actions.ts";
import { btnGhost, btnPrimary } from "./ui.ts";

export function StartMock({ blocked }: { blocked: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="grid gap-2">
      <div>
        <button
          type="button"
          className={btnPrimary}
          disabled={busy || !!blocked}
          onClick={async () => {
            setBusy(true);
            const r = await startMock();
            if (r.ok) return router.push(`/session/${r.id}`);
            setBusy(false);
            setError(r.error);
          }}
        >
          Start timed mock
        </button>
      </div>
      {error || blocked ? (
        <p role="alert" className="rounded-lg bg-[#FBF6EA] px-3 py-2 text-sm text-[#6B4A0A]">
          {error ?? blocked}
        </p>
      ) : null}
    </div>
  );
}

export function StartDrill({ topics }: { topics: { id: string; label: string }[] }) {
  const router = useRouter();
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="drill-topic">
          Topic
        </label>
        <select
          id="drill-topic"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          className="min-h-9 rounded-lg border border-[#D3D9E6] bg-white px-2 text-sm"
        >
          <option value="">All topics</option>
          {topics.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={btnPrimary}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const r = await startDrill(topic || null);
            if (r.ok) return router.push(`/session/${r.id}`);
            setBusy(false);
            setError(r.error);
          }}
        >
          Start drill
        </button>
      </div>
      {error ? (
        <p role="alert" className="rounded-lg bg-[#FBF6EA] px-3 py-2 text-sm text-[#6B4A0A]">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ClearAnswers() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={btnGhost}
      disabled={busy}
      onClick={async () => {
        if (!window.confirm("Delete every saved answer? Questions you have seen stay out of future mocks.")) return;
        setBusy(true);
        await clearAllAnswers();
        setBusy(false);
        router.refresh();
      }}
    >
      Clear all answers
    </button>
  );
}
