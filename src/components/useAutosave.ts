"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  answerOf,
  mergePending,
  parsePending,
  settlePending,
  toPatch,
  type Answer,
  type Answers,
  type Pending,
} from "@/lib/trainer.ts";
import { saveAnswers } from "@/app/actions.ts";

export type SaveStatus = "saved" | "saving" | "error";

const DEBOUNCE_MS = 700;
const MAX_RETRY_MS = 30_000;

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, pending: Pending) {
  try {
    if (Object.keys(pending).length) window.localStorage.setItem(key, JSON.stringify(pending));
    else window.localStorage.removeItem(key);
  } catch {
    // Private mode / storage blocked: the server save still runs; we just lose
    // the offline safety net.
  }
}

/**
 * Answers state with server autosave: every keystroke reaches the server.
 *
 * - Every edit is queued and sent after ~700 ms of quiet. Until the server
 *   confirms it, the edit also sits in a localStorage outbox (so a crash or a
 *   dropped connection cannot lose it); the outbox entry is deleted on confirm.
 *   The server is the only store of answers.
 * - The queue flushes immediately when the tab is hidden or the page unloads,
 *   and the browser warns before leaving while anything is unsaved.
 * - Failed saves retry with backoff; the status says "Not saved" meanwhile.
 * - On the next visit, cached edits newer than the server copy are replayed.
 */
export function useAutosave(storageKey: string, initialAnswers: Answers, knownItems: Set<string>) {
  const [answers, setAnswers] = useState<Answers>(initialAnswers);
  const [status, setStatus] = useState<SaveStatus>("saved");

  const answersRef = useRef<Answers>(initialAnswers);
  const pendingRef = useRef<Pending>({});
  const inflightRef = useRef<Promise<void> | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retriesRef = useRef(0);
  const flushRef = useRef<() => Promise<void>>(async () => {});

  const commit = useCallback((next: Answers) => {
    answersRef.current = next;
    setAnswers(next);
  }, []);

  const schedule = useCallback((ms: number) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void flushRef.current(), ms);
  }, []);

  const flush = useCallback(async (): Promise<void> => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    if (inflightRef.current) {
      // One save at a time; whatever changed meanwhile goes in the next one.
      await inflightRef.current;
      return flushRef.current();
    }
    const sent = { ...pendingRef.current };
    const ids = Object.keys(sent);
    if (ids.length === 0) {
      setStatus("saved");
      return;
    }
    setStatus("saving");
    const run = (async () => {
      let res: Awaited<ReturnType<typeof saveAnswers>>;
      try {
        res = await saveAnswers(ids.map((id) => toPatch(id, sent[id].answer)));
      } catch {
        res = { ok: false, error: "Network error" };
      }
      if (res.ok) {
        retriesRef.current = 0;
        pendingRef.current = settlePending(pendingRef.current, sent);
        writeStorage(storageKey, pendingRef.current);
        const next = { ...answersRef.current };
        for (const id of ids) if (!pendingRef.current[id] && next[id]) next[id] = { ...next[id], updatedAt: res.savedAt };
        commit(next);
        if (Object.keys(pendingRef.current).length) schedule(0);
        else setStatus("saved");
      } else {
        retriesRef.current += 1;
        setStatus("error");
        schedule(Math.min(MAX_RETRY_MS, 2000 * 2 ** (retriesRef.current - 1)));
      }
    })();
    inflightRef.current = run;
    try {
      await run;
    } finally {
      inflightRef.current = null;
    }
  }, [commit, schedule, storageKey]);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  /** Apply a change to one item and queue it for saving. */
  const edit = useCallback(
    (itemId: string, patch: Partial<Answer>) => {
      const nextAnswer: Answer = { ...answerOf(answersRef.current, itemId), ...patch };
      commit({ ...answersRef.current, [itemId]: nextAnswer });
      pendingRef.current = { ...pendingRef.current, [itemId]: { answer: nextAnswer, at: Date.now() } };
      writeStorage(storageKey, pendingRef.current);
      setStatus("saving");
      schedule(DEBOUNCE_MS);
    },
    [commit, schedule, storageKey],
  );

  /** Apply a change that the server already holds (an AI grade): no save queued. */
  const setLocal = useCallback(
    (itemId: string, patch: Partial<Answer>) => {
      commit({ ...answersRef.current, [itemId]: { ...answerOf(answersRef.current, itemId), ...patch } });
    },
    [commit],
  );

  /** Save everything now and wait. Resolves true when nothing is left unsaved. */
  const flushNow = useCallback(async (): Promise<boolean> => {
    await flush();
    return Object.keys(pendingRef.current).length === 0;
  }, [flush]);

  /**
   * Forget items locally (after "Clear answers"): drop their queued edits, wait
   * for any save in flight, then remove them from state. The caller deletes
   * the server rows.
   */
  const forget = useCallback(
    async (itemIds: string[] | "all") => {
      const drop = (id: string) => itemIds === "all" || itemIds.includes(id);
      const keep: Pending = {};
      for (const [id, e] of Object.entries(pendingRef.current)) if (!drop(id)) keep[id] = e;
      pendingRef.current = keep;
      writeStorage(storageKey, keep);
      if (inflightRef.current) await inflightRef.current;
    },
    [storageKey],
  );

  const removeLocal = useCallback(
    (itemIds: string[] | "all") => {
      if (itemIds === "all") return commit({});
      const next = { ...answersRef.current };
      for (const id of itemIds) delete next[id];
      commit(next);
    },
    [commit],
  );

  // On mount: replay edits cached by an earlier visit that never reached the
  // server. Deferred to a task so the first render matches the server HTML.
  useEffect(() => {
    const t = setTimeout(() => {
      const merged = mergePending(answersRef.current, parsePending(readStorage(storageKey)), knownItems);
      pendingRef.current = merged.pending;
      writeStorage(storageKey, merged.pending);
      if (Object.keys(merged.pending).length) {
        commit(merged.answers);
        void flushRef.current();
      }
    }, 0);
    return () => clearTimeout(t);
    // knownItems is derived from the static bank; run once per storage key.
  }, [storageKey, commit]);

  // Flush when the tab is hidden or the page goes away; warn while unsaved.
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") void flushRef.current();
    };
    const onPageHide = () => void flushRef.current();
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (Object.keys(pendingRef.current).length) {
        void flushRef.current();
        e.preventDefault();
      }
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return { answers, status, edit, setLocal, flushNow, forget, removeLocal, answersRef };
}
