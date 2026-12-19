import { strToU8 } from "fflate";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_CHUNKS_PER_FILE } from "@/config/assistant";
import { EmbeddingError } from "@/lib/ai/embeddings";
import { fakeDb } from "./fake-db";
import { runIngestJobLocally } from "./local-runner";
import { processIngestJob } from "./worker";

const vectors = (n: number) => Array.from({ length: n }, () => Array(768).fill(0.01));
const okEmbed = vi.fn(async (_name: string, chunks: string[]) => vectors(chunks.length));
const text = (s: string) => strToU8(s);

/** Everything the worker wrote to the logs. */
function logged() {
  const calls = [...vi.mocked(process.stdout.write).mock.calls, ...vi.mocked(process.stderr.write).mock.calls];
  return calls.map((c) => String(c[0])).join("");
}

beforeEach(() => {
  vi.spyOn(process.stdout, "write").mockReturnValue(true);
  vi.spyOn(process.stderr, "write").mockReturnValue(true);
  okEmbed.mockClear();
});

describe("processIngestJob", () => {
  it("stores the chunks, marks the job done and deletes the raw upload", async () => {
    const { db, state } = fakeDb({ bytes: text("Made-up delivery policy. Parcels take 2 days.") });
    const out = await processIngestJob(state.job.id, 1, { db, embed: okEmbed });
    expect(out).toEqual({ result: "done", chunkCount: 1 });
    expect(state.job).toMatchObject({ status: "done", chunk_count: 1, error_code: null, lease_until: null });
    expect(state.stored?.[0].content).toBe("Made-up delivery policy. Parcels take 2 days.");
    expect(state.removed).toEqual([state.job.storage_path]);
  });

  it("over the chunk cap: fails with the chunk count, makes no embed calls, deletes the file", async () => {
    // 501 paragraphs of 899 characters: one chunk each.
    const big = Array.from({ length: MAX_CHUNKS_PER_FILE + 1 }, () => "a".repeat(898)).join("\n\n");
    const { db, state } = fakeDb({ bytes: text(big) });
    const out = await processIngestJob(state.job.id, 1, { db, embed: okEmbed });
    expect(out).toEqual({ result: "failed", errorCode: "too_many_chunks" });
    expect(state.job).toMatchObject({ status: "failed", error_code: "too_many_chunks", chunk_count: 501 });
    expect(okEmbed).not.toHaveBeenCalled();
    expect(state.removed).toHaveLength(1);
  });

  it("a permanent error on attempt 1 fails at once and deletes the file", async () => {
    const { db, state } = fakeDb({ file_name: "fake.pdf", bytes: text("not a pdf") });
    const out = await processIngestJob(state.job.id, 1, { db, embed: okEmbed });
    expect(out).toEqual({ result: "failed", errorCode: "wrong_type" });
    expect(state.job.status).toBe("failed");
    expect(state.removed).toHaveLength(1);
  });

  it("a temporary error with attempts left: retrying, and the file is kept", async () => {
    const { db, state } = fakeDb({ bytes: text("Made-up text.") });
    const embed = vi.fn().mockRejectedValue(new EmbeddingError("embedding_failed", 503));
    const out = await processIngestJob(state.job.id, 1, { db, embed });
    expect(out).toEqual({ result: "retry", errorCode: "embedding_failed" });
    expect(state.job).toMatchObject({ status: "retrying", error_code: "embedding_failed", lease_until: null });
    expect(state.removed).toEqual([]);
  });

  it("the same temporary error on the last attempt fails the job and deletes the file", async () => {
    const { db, state } = fakeDb({ bytes: text("Made-up text."), status: "retrying", attempt: 2 });
    const embed = vi.fn().mockRejectedValue(new EmbeddingError("embedding_failed", 503));
    const out = await processIngestJob(state.job.id, 3, { db, embed });
    expect(out).toEqual({ result: "failed", errorCode: "embedding_failed" });
    expect(state.removed).toHaveLength(1);
  });

  it("running out of time counts as a temporary error (fake timers)", async () => {
    vi.useFakeTimers();
    try {
      const { db, state } = fakeDb({ bytes: text("Made-up text.") });
      const never = vi.fn(() => new Promise<number[][]>(() => {}));
      const pending = processIngestJob(state.job.id, 1, { db, embed: never, budgetMs: 10 * 60_000 });
      await vi.advanceTimersByTimeAsync(10 * 60_000 + 1);
      expect(await pending).toEqual({ result: "retry", errorCode: "time_budget" });
      expect(state.job.status).toBe("retrying");
      expect(state.removed).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a database failure while storing is temporary", async () => {
    const { db, state } = fakeDb({ bytes: text("Made-up text.") });
    state.failReplace = true;
    expect(await processIngestJob(state.job.id, 1, { db, embed: okEmbed })).toEqual({
      result: "retry",
      errorCode: "database_failed",
    });
  });

  it("a missing upload is permanent", async () => {
    const { db, state } = fakeDb({ bytes: null });
    expect(await processIngestJob(state.job.id, 1, { db, embed: okEmbed })).toEqual({ result: "failed", errorCode: "file_missing" });
  });

  it("a job that is already finished or held by another delivery is skipped untouched", async () => {
    const { db, state } = fakeDb({ bytes: text("Made-up text."), status: "done", attempt: 1 });
    expect(await processIngestJob(state.job.id, 1, { db, embed: okEmbed })).toEqual({ result: "skipped" });
    expect(okEmbed).not.toHaveBeenCalled();
    expect(state.removed).toEqual([]);
  });

  it("logs ids, codes and counts, never the file name or the text", async () => {
    const { db, state } = fakeDb({ file_name: "Private Name.txt", bytes: text("Secret made-up words.") });
    await processIngestJob(state.job.id, 1, { db, embed: vi.fn().mockRejectedValue(new Error("made-up failure with Secret")) });
    expect(logged()).toContain("ingest.");
    expect(logged()).not.toMatch(/Private Name|Secret/);
  });
});

describe("runIngestJobLocally", () => {
  it("retries a temporary error after the delay, then succeeds", async () => {
    const { db, state } = fakeDb({ bytes: text("Made-up text.") });
    const embed = vi
      .fn()
      .mockRejectedValueOnce(new EmbeddingError("embedding_failed", 503))
      .mockImplementation(async (_n: string, chunks: string[]) => vectors(chunks.length));
    const wait = vi.fn(async () => {
      // Between attempts the file is still there.
      expect(state.file).not.toBeNull();
      expect(state.job.status).toBe("retrying");
    });
    const out = await runIngestJobLocally(state.job.id, { db, embed, wait, delaysMs: [5000, 15000] });
    expect(out).toEqual({ result: "done", chunkCount: 1 });
    expect(wait).toHaveBeenCalledExactlyOnceWith(5000);
    expect(state.job.attempt).toBe(2);
    expect(state.removed).toHaveLength(1);
  });

  it("gives up after 3 attempts, deleting the file only after the last", async () => {
    const { db, state } = fakeDb({ bytes: text("Made-up text.") });
    const embed = vi.fn().mockRejectedValue(new EmbeddingError("embedding_failed", 503));
    const removedAfter: number[] = [];
    const wait = vi.fn(async () => {
      removedAfter.push(state.removed.length);
    });
    const out = await runIngestJobLocally(state.job.id, { db, embed, wait, delaysMs: [1, 2] });
    expect(out).toEqual({ result: "failed", errorCode: "embedding_failed" });
    expect(embed).toHaveBeenCalledTimes(3);
    expect(removedAfter).toEqual([0, 0]);
    expect(state.removed).toHaveLength(1);
    expect(state.job).toMatchObject({ status: "failed", attempt: 3 });
  });
});
