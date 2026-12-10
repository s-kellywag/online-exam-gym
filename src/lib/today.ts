import "server-only";
import { ymdInZone } from "./trainer.ts";

/** Today's date on the server, in GYM_TIMEZONE if set (spaced review counts days with it). */
export function today(nowMs = Date.now()): string {
  return ymdInZone(nowMs, process.env.GYM_TIMEZONE || Intl.DateTimeFormat().resolvedOptions().timeZone);
}
