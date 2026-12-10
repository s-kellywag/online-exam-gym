// Claude API client for the server and the CLI. The key comes from
// ANTHROPIC_API_KEY and never reaches the browser: only server actions and the
// CLI import this folder. With no key, the app runs in self-mark-only mode.

import Anthropic from "@anthropic-ai/sdk";

if (typeof window !== "undefined") throw new Error("lib/claude is server-only");

/** Model for generating and grading. Override with GYM_MODEL. */
export const DEFAULT_MODEL = "claude-opus-5-5";
export function modelId(): string {
  return process.env.GYM_MODEL || DEFAULT_MODEL;
}

/** Server-side fallback on a policy decline (the API re-runs on a fallback model). */
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

/** The slice of the SDK this app calls, so tests can pass a mock. */
export interface ClaudeLike {
  beta: { messages: { parse(params: never): PromiseLike<ParsedReply> } };
}
export interface ParsedReply {
  stop_reason: string | null;
  parsed_output?: unknown;
  model?: string;
}

export function aiEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export function claudeClient(): ClaudeLike | null {
  if (!aiEnabled()) return null;
  return new Anthropic() as unknown as ClaudeLike;
}

export class ClaudeError extends Error {}

/** Shared reply checks: a refusal or an unparsable reply is an error, never a grade. */
export function parsedOrThrow(reply: ParsedReply, what: string): unknown {
  if (reply.stop_reason === "refusal") throw new ClaudeError(`Claude declined to ${what}.`);
  if (reply.stop_reason === "max_tokens") throw new ClaudeError(`Claude ran out of room while trying to ${what}.`);
  if (reply.parsed_output == null) throw new ClaudeError(`Claude's reply could not be read while trying to ${what}.`);
  return reply.parsed_output;
}
