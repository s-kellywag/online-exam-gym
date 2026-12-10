import assert from "node:assert/strict";
import { test } from "node:test";
import { validateBank } from "../bank.ts";
import { EXAM, tfu } from "../testkit.ts";
import { ClaudeError } from "./client.ts";
import { BATCH_SIZE, buildGenerateRequest, generateItems, generatePrompt, toBankItems } from "./generate.ts";
import { mockClaude } from "./mock.ts";

const notes = { name: "notes.md", text: "# Alpha\nSome notes.\n# Beta\nMore notes." };

function rawTfu(n: number, start = 0) {
  return Array.from({ length: n }, (_, k) => ({
    topic: k % 2 ? "beta" : "alpha",
    stem: `Generated claim ${start + k}`,
    verdict: "F",
    model: "False. One mechanism.",
    points: ["Verdict: false", "Mechanism", "Consequence"],
    source: "notes.md#alpha",
  }));
}

test("request shape: notes as a cached document, schema per type, effort, fallbacks", () => {
  const req = buildGenerateRequest(notes, EXAM, "calc", 4) as Record<string, unknown> & {
    messages: { content: { type: string; cache_control?: unknown; source?: { type: string; media_type: string } ; text?: string }[] }[];
    output_config: { effort: string; format: { type: string; schema: Record<string, unknown> } };
  };
  assert.equal(req.model, "claude-opus-5-5");
  assert.equal(req.max_tokens, 16000);
  assert.equal(req.output_config.effort, "high");
  assert.equal(req.output_config.format.type, "json_schema");
  assert.match(JSON.stringify(req.output_config.format.schema), /tolerance/);
  assert.equal(req.fallbacks, "default");
  const [doc, prompt] = req.messages[0].content;
  assert.equal(doc.type, "document");
  assert.deepEqual(doc.cache_control, { type: "ephemeral" });
  assert.equal(doc.source!.media_type, "text/plain");
  assert.match(prompt.text!, /Write 4 exam items of type "calc"/);
  assert.match(prompt.text!, /at most 500 characters/);
  assert.match(prompt.text!, /verdict \+ one mechanism/);
  const pdf = buildGenerateRequest({ name: "notes.pdf", pdfBase64: "JVBERi0=" }, EXAM, "tfu", 2) as typeof req;
  assert.equal(pdf.messages[0].content[0].source!.media_type, "application/pdf");
});

test("the prompt asks for invented excerpts with no real names for quote items", () => {
  const p = generatePrompt(EXAM, "quote", 3, ["Old stem"]);
  assert.match(p, /INVENT/);
  assert.match(p, /no real names/);
  assert.match(p, /Do not repeat these existing stems:\n- Old stem/);
});

test("generateItems batches, assigns unique ids, and its output passes the validator", async () => {
  const count = BATCH_SIZE + 2;
  const { client, requests } = mockClaude((params) => {
    const n = Number(/Write (\d+) exam items/.exec(JSON.stringify(params))![1]);
    return { stop_reason: "end_turn", parsed_output: { items: rawTfu(n, requests.length * 100) } };
  });
  const existing = [tfu("tfu.alpha.1")];
  const items = await generateItems(client, notes, EXAM, "tfu", count, existing);
  assert.equal(requests.length, 2);
  assert.equal(items.length, count);
  assert.equal(new Set(items.map((i) => i.id)).size, count);
  assert.ok(!items.some((i) => i.id === "tfu.alpha.1"), "ids avoid the existing bank");
  const v = validateBank([{ name: "tfu.json", data: { schema: 1, items: [...existing, ...items] } }], EXAM);
  assert.deepEqual(v.errors, []);
});

test("quote items are always labeled fictional; calc items keep answer and tolerance", () => {
  const taken = new Set<string>();
  const [q] = toBankItems("quote", [{ topic: "alpha", stem: "s", excerpt: "e", verdict: null, model: "m", points: [], source: "x" }], taken);
  assert.equal(q.type === "quote" && q.excerptLabel, "fictional excerpt");
  assert.equal("verdict" in q, false);
  const [c] = toBankItems("calc", [{ topic: "beta", stem: "s", answer: 2, tolerance: 0.1, unit: "", model: "m", points: [], source: "x" }], taken);
  assert.equal(c.type === "calc" && c.answer, 2);
});

test("a refusal or a wrong shape stops generation with a readable error", async () => {
  await assert.rejects(generateItems(mockClaude([{ stop_reason: "refusal" }]).client, notes, EXAM, "tfu", 2), ClaudeError);
  await assert.rejects(generateItems(mockClaude([{ stop_reason: "end_turn", parsed_output: { items: [{ nope: 1 }] } }]).client, notes, EXAM, "tfu", 2), /expected shape/);
  await assert.rejects(generateItems(mockClaude([{ stop_reason: "end_turn", parsed_output: { items: [] } }]).client, notes, EXAM, "tfu", 2), /no tfu items/);
});
