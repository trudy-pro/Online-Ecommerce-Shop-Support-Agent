import { createHash } from "node:crypto";

/**
 * AI_FAKE=1 (APP_ENV=local only, enforced in env.ts and again below): the AI
 * client talks to this function instead of Google. Nothing leaves the machine.
 *
 * - Embeddings: built from the words of the text (each word adds to a few
 *   fixed positions), so texts sharing most of their words are similar, and
 *   unrelated texts are not. Enough for search tests; not a real model.
 * - Answers: "Fake answer from the shop documents: " plus the first lines of
 *   the first document in the prompt.
 */
const DIM = 768;
export const FAKE_ANSWER_PREFIX = "Fake answer from the shop documents:";

export class FakeAiNotAllowedError extends Error {
  constructor() {
    super("fake_ai_not_allowed");
    this.name = "FakeAiNotAllowedError";
  }
}

/** The text the app wrote, without the "title: … | text:" or "task: … | query:" prefix. */
function stripPrefix(text: string): string {
  return text.replace(/^title: [\s\S]*? \| text: /, "").replace(/^task: [^|]*\| query: /, "");
}

function wordVector(text: string): number[] {
  const values = new Array<number>(DIM).fill(0);
  const words = stripPrefix(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  for (const word of new Set(words)) {
    const digest = createHash("sha256").update(word).digest();
    for (let k = 0; k < 3; k++) values[digest.readUInt16BE(k * 2) % DIM] += digest[6 + k] & 1 ? 1 : -1;
  }
  if (words.length === 0) values[0] = 1;
  const norm = Math.hypot(...values) || 1;
  return values.map((v) => v / norm);
}

/** Every "text" value inside a request body, in order. */
function texts(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => texts(v, out));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k === "text" && typeof v === "string") out.push(v);
      else texts(v, out);
    }
  }
  return out;
}

function fakeAnswer(body: { contents?: unknown[] }): string {
  const last = body.contents?.at(-1);
  const prompt = texts(last).join("\n");
  const doc = /<document[^>]*>\n([\s\S]*?)\n<\/document>/.exec(prompt)?.[1];
  if (!doc) return "NOT_FOUND";
  const excerpt = doc.split("\n").slice(0, 2).join(" ").slice(0, 200);
  return `${FAKE_ANSWER_PREFIX} ${excerpt}`;
}

export const fakeAiFetch: typeof fetch = async (input, init) => {
  // Second guard, after env.ts: never answer with made-up data outside local.
  if ((process.env.APP_ENV ?? "local") !== "local") throw new FakeAiNotAllowedError();
  const url = new URL(input instanceof Request ? input.url : String(input));
  const body = JSON.parse(String(init?.body ?? "{}")) as { requests?: unknown[]; contents?: unknown[] };

  if (/:(batchEmbedContents|embedContent)$/.test(url.pathname)) {
    const items = Array.isArray(body.requests) ? body.requests : [body];
    return Response.json({ embeddings: items.map((item) => ({ values: wordVector(texts(item).join(" ")) })) });
  }
  if (/:generateContent$/.test(url.pathname)) {
    return Response.json({
      candidates: [{ content: { role: "model", parts: [{ text: fakeAnswer(body) }] }, finishReason: "STOP", index: 0 }],
    });
  }
  return Response.json({ error: { code: 501, message: "fake AI mode answers embeddings and answers only" } }, { status: 501 });
};
