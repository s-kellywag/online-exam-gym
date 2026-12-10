// A mock of the Anthropic SDK's beta.messages.parse for tests. No network.
import type { ClaudeLike, ParsedReply } from "./client.ts";

export function mockClaude(replies: ParsedReply[] | ((params: Record<string, unknown>) => ParsedReply)) {
  const requests: Record<string, unknown>[] = [];
  let i = 0;
  const client: ClaudeLike = {
    beta: {
      messages: {
        parse(params: never) {
          requests.push(params as Record<string, unknown>);
          const r = typeof replies === "function" ? replies(params) : replies[i++];
          if (!r) throw new Error("mockClaude: no reply left");
          return Promise.resolve(r);
        },
      },
    },
  };
  return { client, requests };
}
