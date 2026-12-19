import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { strToU8 } from "fflate";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EmbeddingError } from "@/lib/ai/embeddings";
import { UPLOADS_BUCKET, type IngestJob } from "./jobs";
import { runIngestJobLocally } from "./local-runner";
import { sweepUploads } from "./sweeper";
import { processIngestJob } from "./worker";

/**
 * Runs against the local Supabase stack (npm run test:integration): real
 * storage, real database functions. Embeddings are faked: nothing goes to
 * Google. Every file and document here is made up and removed afterwards.
 */
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const bucket = db.storage.from(UPLOADS_BUCKET);
const PREFIX = `it-ingest-${randomUUID().slice(0, 8)}`;
const paths = new Set<string>();

const vectors = (n: number) => Array.from({ length: n }, () => Array(768).fill(0.05));
const okEmbed = async (_name: string, chunks: string[]) => vectors(chunks.length);
const down = () => vi.fn().mockRejectedValue(new EmbeddingError("embedding_failed", 503));
const noWait = async () => {};

async function upload(fileName: string, content: string | Uint8Array) {
  const ext = fileName.split(".").pop()!;
  const path = `${randomUUID()}.${ext}`;
  const bytes = typeof content === "string" ? strToU8(content) : content;
  const contentType = ext === "pdf" ? "application/pdf" : "text/plain";
  const { error } = await bucket.upload(path, bytes, { contentType });
  if (error) throw error;
  paths.add(path);
  const { data, error: jobError } = await db
    .from("ingest_jobs")
    .insert({ file_name: `${PREFIX}-${fileName}`, storage_path: path })
    .select("*")
    .single();
  if (jobError) throw jobError;
  return data as IngestJob;
}

async function fileExists(path: string) {
  const { data } = await bucket.exists(path);
  return data;
}
const job = async (id: string) => (await db.from("ingest_jobs").select("*").eq("id", id).single()).data as IngestJob;
const chunksOf = async (fileName: string) =>
  ((await db.from("documents").select("content, chunk_index").eq("file_name", fileName).order("chunk_index")).data ?? []).map(
    (r) => r.content as string,
  );

beforeEach(() => {
  vi.spyOn(process.stdout, "write").mockReturnValue(true);
  vi.spyOn(process.stderr, "write").mockReturnValue(true);
});

afterAll(async () => {
  await bucket.remove([...paths]);
  await db.from("ingest_jobs").delete().like("file_name", `${PREFIX}-%`);
  await db.from("documents").delete().like("file_name", `${PREFIX}-%`);
});

describe("retries keep the raw upload until the job ends", () => {
  it("attempt 1 hits a 503: retrying, file kept; attempt 2 succeeds: done, file gone, chunks stored", async () => {
    const j = await upload("delivery.txt", "Made-up delivery policy. Parcels take 2 days.");
    const embed = down();

    expect(await processIngestJob(j.id, 1, { db, embed })).toEqual({ result: "retry", errorCode: "embedding_failed" });
    expect(await job(j.id)).toMatchObject({ status: "retrying", attempt: 1, error_code: "embedding_failed" });
    expect(await fileExists(j.storage_path)).toBe(true);

    expect(await processIngestJob(j.id, 2, { db, embed: okEmbed })).toEqual({ result: "done", chunkCount: 1 });
    expect(await job(j.id)).toMatchObject({ status: "done", attempt: 2, chunk_count: 1, error_code: null });
    expect(await fileExists(j.storage_path)).toBe(false);
    expect(await chunksOf(j.file_name)).toEqual(["Made-up delivery policy. Parcels take 2 days."]);
  });

  it("attempts 1–3 all fail: failed, and the file is deleted only after attempt 3", async () => {
    const j = await upload("returns.txt", "Made-up returns text.");
    const seen: boolean[] = [];
    const out = await runIngestJobLocally(j.id, {
      db,
      embed: down(),
      delaysMs: [0, 0],
      wait: async () => {
        seen.push(await fileExists(j.storage_path));
      },
    });
    expect(out).toEqual({ result: "failed", errorCode: "embedding_failed" });
    expect(seen).toEqual([true, true]);
    expect(await job(j.id)).toMatchObject({ status: "failed", attempt: 3 });
    expect(await fileExists(j.storage_path)).toBe(false);
  });

  it("a permanent error deletes the file on attempt 1, with no retry", async () => {
    const j = await upload("fake.pdf", "this is not a pdf");
    const embed = vi.fn(okEmbed);
    const out = await runIngestJobLocally(j.id, { db, embed, wait: noWait });
    expect(out).toEqual({ result: "failed", errorCode: "wrong_type" });
    expect(await job(j.id)).toMatchObject({ status: "failed", attempt: 1, error_code: "wrong_type" });
    expect(await fileExists(j.storage_path)).toBe(false);
    expect(embed).not.toHaveBeenCalled();
  });

  it("a duplicate delivery is refused while the lease is live", async () => {
    const j = await upload("dup.txt", "Made-up duplicate text.");
    const claimed = await db.rpc("claim_ingest_job", { p_job_id: j.id, p_attempt: 1 });
    expect(claimed.data).toHaveLength(1);
    expect(await processIngestJob(j.id, 1, { db, embed: okEmbed })).toEqual({ result: "skipped" });
    expect(await processIngestJob(j.id, 2, { db, embed: okEmbed })).toEqual({ result: "skipped" });
    expect(await fileExists(j.storage_path)).toBe(true);
  });
});

describe("replacing a document", () => {
  it("a re-upload replaces the old chunks; a failed re-upload leaves the old version intact", async () => {
    const v1 = await upload("policy.txt", "Made-up policy, version one.");
    await processIngestJob(v1.id, 1, { db, embed: okEmbed });
    expect(await chunksOf(v1.file_name)).toEqual(["Made-up policy, version one."]);

    const v2 = await upload("policy.txt", "Made-up policy, version two.");
    await processIngestJob(v2.id, 1, { db, embed: okEmbed });
    expect(await chunksOf(v1.file_name)).toEqual(["Made-up policy, version two."]);

    const broken = await upload("policy.txt", "Made-up policy, version three.");
    await runIngestJobLocally(broken.id, { db, embed: down(), delaysMs: [0, 0], wait: noWait });
    expect((await job(broken.id)).status).toBe("failed");
    expect(await chunksOf(v1.file_name)).toEqual(["Made-up policy, version two."]);
  });
});

describe("sweepUploads", () => {
  it("keeps files of active jobs, deletes the rest when due, marks stale jobs failed", async () => {
    const queued = await upload("queued.txt", "Made-up queued.");
    const done = await upload("done.txt", "Made-up done.");
    const failed = await upload("failed.txt", "Made-up failed.");
    await db.from("ingest_jobs").update({ status: "done" }).eq("id", done.id);
    await db.from("ingest_jobs").update({ status: "failed", error_code: "unexpected" }).eq("id", failed.id);
    const orphan = `${randomUUID()}.txt`;
    await bucket.upload(orphan, strToU8("Made-up orphan."), { contentType: "text/plain" });
    paths.add(orphan);
    const mine = new Set([queued.storage_path, done.storage_path, failed.storage_path, orphan]);
    const ours = (p: string) => mine.has(p);

    // Now: done and failed files go; the active job and the fresh orphan stay.
    expect(await sweepUploads(db, { only: ours })).toEqual({ kept: 2, deleted: 2, staleJobs: 0 });
    expect(await fileExists(queued.storage_path)).toBe(true);
    expect(await fileExists(done.storage_path)).toBe(false);
    expect(await fileExists(failed.storage_path)).toBe(false);
    expect(await fileExists(orphan)).toBe(true);

    // 25 hours later: the job is stale and the orphan too old.
    const later = Date.now() + 25 * 60 * 60_000;
    expect(await sweepUploads(db, { now: later, only: ours })).toEqual({ kept: 0, deleted: 2, staleJobs: 1 });
    expect(await job(queued.id)).toMatchObject({ status: "failed", error_code: "stale" });
    expect(await fileExists(queued.storage_path)).toBe(false);
    expect(await fileExists(orphan)).toBe(false);
  });

  it("never touches a job processing under a live lease", async () => {
    const busy = await upload("busy.txt", "Made-up busy.");
    await db.rpc("claim_ingest_job", { p_job_id: busy.id, p_attempt: 1 });
    expect(await sweepUploads(db, { only: (p) => p === busy.storage_path })).toEqual({ kept: 1, deleted: 0, staleJobs: 0 });
    expect((await job(busy.id)).status).toBe("processing");
    expect(await fileExists(busy.storage_path)).toBe(true);
  });
});
