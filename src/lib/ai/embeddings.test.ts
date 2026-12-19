import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createAiClient } from "./client";
import {
  EMBED_CONCURRENCY,
  EMBED_MAX_ATTEMPTS,
  EMBEDDING_DIM,
  EmbeddingError,
  backoffMs,
  documentText,
  embedDocument,
  embedQuery,
  queryText,
} from "./embeddings";
import { embeddingBody, fakeAuthClient, fakeGoogle, vector, VERTEX_ENV, type FakeReply } from "./fake-google";

function setup(replies: FakeReply[] = []) {
  const google = fakeGoogle(replies);
  const client = createAiClient(VERTEX_ENV, { fetch: google.fetch, authClient: fakeAuthClient });
  const sleep = vi.fn(async (_ms: number) => {});
  return { google, client, sleep };
}

const sentText = (body: Record<string, unknown>) => JSON.stringify(body);

describe("prefixes (gemini-embedding-2 takes the task in the text)", () => {
  it("documents: title and text", () => {
    expect(documentText("made-up-returns.pdf", "Returns within 30 days.")).toBe(
      "title: made-up-returns.pdf | text: Returns within 30 days.",
    );
  });
  it("questions: search query", () => {
    expect(queryText("How long do returns take?")).toBe("task: search result | query: How long do returns take?");
  });
  it("the prefixed text is what gets sent", async () => {
    const { google, client, sleep } = setup();
    await embedQuery("Made-up question?", { client, sleep });
    await embedDocument("made-up.txt", ["Made-up chunk."], { client, sleep });
    expect(sentText(google.requests[0].body)).toContain("task: search result | query: Made-up question?");
    expect(sentText(google.requests[1].body)).toContain("title: made-up.txt | text: Made-up chunk.");
  });
});

describe("embedDocument", () => {
  it("sends one request per chunk and keeps the chunk order", async () => {
    // Replies carry a marker in the first number so the order can be checked.
    const replies: FakeReply[] = [0, 1, 2].map((i) => (req) => ({ status: 200, json: embeddingBody(req.url, vector(768, i)) }));
    const { google, client, sleep } = setup(replies);
    const result = await embedDocument("made-up.txt", ["a", "b", "c"], { client, sleep });
    expect(google.requests).toHaveLength(3);
    expect(result.map((v) => v[0])).toEqual([0, 1, 2]);
    expect(result.every((v) => v.length === EMBEDDING_DIM)).toBe(true);
  });

  it(`never has more than ${EMBED_CONCURRENCY} requests in flight`, async () => {
    const { google, client, sleep } = setup();
    await embedDocument("made-up.txt", Array.from({ length: 30 }, (_, i) => `chunk ${i}`), { client, sleep });
    expect(google.requests).toHaveLength(30);
    expect(google.maxInFlight()).toBeLessThanOrEqual(EMBED_CONCURRENCY);
    expect(google.maxInFlight()).toBeGreaterThan(1);
  });

  it("returns nothing for no chunks, without calling Google", async () => {
    const { google, client, sleep } = setup();
    expect(await embedDocument("made-up.txt", [], { client, sleep })).toEqual([]);
    expect(google.requests).toHaveLength(0);
  });
});

describe("every result is checked for 768 numbers", () => {
  it.each([
    ["767 numbers", (u: URL) => embeddingBody(u, vector(767))],
    ["3,072 numbers (the size when none is requested)", (u: URL) => embeddingBody(u, vector(3072))],
    ["a missing number", (u: URL) => embeddingBody(u, [...vector(767), null as unknown as number])],
    ["no embedding at all", () => ({})],
  ])("%s throws embedding_wrong_size", async (_name, body) => {
    const { client, sleep } = setup([(req) => ({ status: 200, json: body(req.url) })]);
    await expect(embedQuery("Made-up?", { client, sleep })).rejects.toMatchObject({ code: "embedding_wrong_size" });
  });
});

describe("retries", () => {
  it("retries on 429 and 5xx with growing waits, then succeeds", async () => {
    const { google, client, sleep } = setup([{ status: 429 }, { status: 503 }, { networkError: true }, { status: 200 }]);
    const v = await embedQuery("Made-up?", { client, sleep });
    expect(v).toHaveLength(768);
    expect(google.requests).toHaveLength(4);
    const waits = sleep.mock.calls.map(([ms]) => ms);
    expect(waits).toHaveLength(3);
    expect(waits[0]).toBeGreaterThanOrEqual(500);
    expect(waits[1]).toBeGreaterThan(waits[0]);
  });

  it(`gives up after ${EMBED_MAX_ATTEMPTS} attempts with embedding_failed`, async () => {
    const { google, client, sleep } = setup(Array(10).fill({ status: 503 }));
    await expect(embedQuery("Made-up?", { client, sleep })).rejects.toMatchObject({
      code: "embedding_failed",
      httpStatus: 503,
    });
    expect(google.requests).toHaveLength(EMBED_MAX_ATTEMPTS);
  });

  it("does not retry a request Google rejects (e.g. 400)", async () => {
    const { google, client, sleep } = setup([{ status: 400 }]);
    await expect(embedQuery("Made-up?", { client, sleep })).rejects.toMatchObject({ code: "embedding_rejected" });
    expect(google.requests).toHaveLength(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("waits 0.5 s, 1 s, 2 s, … up to 8 s, plus a little randomness", () => {
    const none = () => 0;
    expect([1, 2, 3, 4, 5, 6].map((a) => backoffMs(a, none))).toEqual([500, 1000, 2000, 4000, 8000, 8000]);
    expect(backoffMs(1, () => 1)).toBe(625);
  });

  it("error messages never contain the text being embedded", async () => {
    const { client, sleep } = setup([{ status: 400 }]);
    const error = await embedDocument("Q3 layoffs.pdf", ["jane@example.com wrote this"], { client, sleep }).catch((e) => e);
    expect(error).toBeInstanceOf(EmbeddingError);
    expect(`${error.message} ${error.stack}`).not.toMatch(/layoffs|jane@example\.com/);
  });
});

describe("one size everywhere", () => {
  it("every vector column and parameter in the migrations is vector(768) = EMBEDDING_DIM", () => {
    const dir = "supabase/migrations";
    const sql = readdirSync(dir)
      .map((f) => readFileSync(`${dir}/${f}`, "utf8"))
      .join("\n");
    const sizes = [...sql.matchAll(/vector\((\d+)\)/g)].map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThan(0);
    expect(new Set(sizes)).toEqual(new Set([EMBEDDING_DIM]));
  });
});
