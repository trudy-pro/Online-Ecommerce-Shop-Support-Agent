import "server-only";
import { ApiError, type GoogleGenAI } from "@google/genai";
import { getAiClient } from "./client";

/**
 * One embedding model and one size for the whole app: documents and questions
 * are embedded the same way, and the database column is vector(768)
 * (embeddings.test.ts checks the migrations match).
 */
export const EMBEDDING_MODEL = "gemini-embedding-2";
export const EMBEDDING_DIM = 768;

/** At most this many embedding requests at once, per call. */
export const EMBED_CONCURRENCY = 8;
/** Attempts per text, including the first, on 429, 5xx and network errors. */
export const EMBED_MAX_ATTEMPTS = 4;

// gemini-embedding-2 takes no taskType: the task goes into the text instead.
export const documentText = (fileName: string, chunk: string) => `title: ${fileName} | text: ${chunk}`;
export const queryText = (question: string) => `task: search result | query: ${question}`;

/** Error codes only: never the text that was being embedded. */
export class EmbeddingError extends Error {
  constructor(
    readonly code: "embedding_wrong_size" | "embedding_failed" | "embedding_rejected",
    readonly httpStatus?: number,
  ) {
    super(code);
    this.name = "EmbeddingError";
  }
}

export type EmbedOptions = {
  client?: GoogleGenAI;
  /** Waits between retries; tests pass a fake. */
  sleep?: (ms: number) => Promise<void>;
};

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function isRetryable(error: unknown): boolean {
  if (error instanceof ApiError) return error.status === 429 || error.status >= 500;
  // Network failures (no HTTP status) are worth another try.
  return error instanceof TypeError;
}

/** 0.5 s, 1 s, 2 s, … up to 8 s, with up to 25% random spread. */
export function backoffMs(attempt: number, random = Math.random): number {
  const base = Math.min(500 * 2 ** (attempt - 1), 8_000);
  return Math.round(base * (1 + 0.25 * random()));
}

function checkVector(values: unknown): number[] {
  if (!Array.isArray(values) || values.length !== EMBEDDING_DIM || !values.every(Number.isFinite)) {
    throw new EmbeddingError("embedding_wrong_size");
  }
  return values as number[];
}

async function embedOne(text: string, client: GoogleGenAI, sleep: (ms: number) => Promise<void>): Promise<number[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await client.models.embedContent({
        model: EMBEDDING_MODEL,
        contents: text, // one text per request: a list would come back as one combined vector
        config: { outputDimensionality: EMBEDDING_DIM },
      });
      if (res.embeddings?.length !== 1) throw new EmbeddingError("embedding_wrong_size");
      return checkVector(res.embeddings[0].values);
    } catch (error) {
      if (error instanceof EmbeddingError) throw error;
      if (!isRetryable(error)) {
        throw new EmbeddingError("embedding_rejected", error instanceof ApiError ? error.status : undefined);
      }
      if (attempt >= EMBED_MAX_ATTEMPTS) {
        throw new EmbeddingError("embedding_failed", error instanceof ApiError ? error.status : undefined);
      }
      await sleep(backoffMs(attempt));
    }
  }
}

/** Runs `work` on every item, at most `limit` at a time, keeping the order. */
async function mapLimited<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** Embeds the chunks of one file, in order. Fails as a whole if any chunk fails. */
export async function embedDocument(fileName: string, chunks: string[], options: EmbedOptions = {}): Promise<number[][]> {
  const client = options.client ?? getAiClient();
  const sleep = options.sleep ?? realSleep;
  return mapLimited(chunks, EMBED_CONCURRENCY, (chunk) => embedOne(documentText(fileName, chunk), client, sleep));
}

/** Embeds a question for searching. */
export async function embedQuery(question: string, options: EmbedOptions = {}): Promise<number[]> {
  return embedOne(queryText(question), options.client ?? getAiClient(), options.sleep ?? realSleep);
}
