import { createHash } from "node:crypto";

/**
 * AI_FAKE=1 (APP_ENV=local only, enforced in env.ts): the AI client talks to
 * this function instead of Google. It answers embedding requests with a
 * vector made from a hash of the request, the same for the same text, so
 * end-to-end tests run without a Google account. Nothing leaves the machine.
 */
const DIM = 768;

function fakeVector(seed: string): number[] {
  const values: number[] = [];
  for (let block = 0; values.length < DIM; block++) {
    const digest = createHash("sha256").update(`${block}:${seed}`).digest();
    for (const byte of digest) if (values.length < DIM) values.push(byte / 255 - 0.5);
  }
  const norm = Math.hypot(...values);
  return values.map((v) => v / norm);
}

export class FakeAiNotAllowedError extends Error {
  constructor() {
    super("fake_ai_not_allowed");
    this.name = "FakeAiNotAllowedError";
  }
}

export const fakeAiFetch: typeof fetch = async (input, init) => {
  // Second guard, after env.ts: never answer with made-up vectors outside local.
  if ((process.env.APP_ENV ?? "local") !== "local") throw new FakeAiNotAllowedError();
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (!/:(batchEmbedContents|embedContent)$/.test(url.pathname)) {
    return Response.json({ error: { code: 501, message: "fake AI mode answers embedding requests only" } }, { status: 501 });
  }
  const body = JSON.parse(String(init?.body ?? "{}")) as { requests?: unknown[] };
  const items = Array.isArray(body.requests) ? body.requests : [body];
  return Response.json({ embeddings: items.map((item) => ({ values: fakeVector(JSON.stringify(item)) })) });
};
