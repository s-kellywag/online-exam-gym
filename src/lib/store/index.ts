// Store factory (server only). STORE=sqlite (default) or supabase.

import "server-only";
import path from "node:path";
import { SqliteStore } from "./sqlite.ts";
import type { Store } from "./types.ts";

let store: Store | null = null;

export function dbFile(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.GYM_DB || ".data/trainer.db");
}

export function getStore(): Store {
  if (store) return store;
  const kind = (process.env.STORE || "sqlite").toLowerCase();
  if (kind === "sqlite") {
    store = new SqliteStore(dbFile());
    return store;
  }
  if (kind === "supabase") {
    throw new Error(
      "STORE=supabase needs a signed-in Supabase client per request. This repo ships the adapter " +
        "(src/lib/store/supabase.ts) and the migration (supabase/migrations/), but no sign-in screen. " +
        "See the README, 'Multi-user with Supabase'.",
    );
  }
  throw new Error(`Unknown STORE "${kind}" (use sqlite or supabase)`);
}
