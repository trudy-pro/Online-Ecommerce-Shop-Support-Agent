import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CHUNK, INGEST, MAX_CHUNKS_PER_FILE } from "@/config/assistant";
import { EmbeddingError } from "@/lib/ai/embeddings";
import { logger } from "@/lib/observability/logger";
import { checkFile } from "./check";
import { chunkText } from "./chunk";
import { IngestError } from "./errors";
import { UPLOADS_BUCKET, type IngestJob } from "./jobs";
import { extractText } from "./parse";

/**
 * Runs one attempt of an upload job:
 *   claim > download > check > parse > chunk > embed > replace > done
 *
 * The raw upload is kept until the job succeeds or its last attempt fails,
 * so a retry always has the file. A permanent error (wrong type, too many
 * chunks, …) fails the job at once; a temporary one (AI service, storage,
 * database, time budget) is retried until INGEST.maxAttempts.
 *
 * Locally the attempts are run by local-runner.ts; in production Cloud Tasks
 * will call this through an internal route (PR 13).
 */

export type IngestDeps = {
  /** Supabase client with the secret key: only the server writes jobs and documents. */
  db: SupabaseClient;
  /** Embeds a file's chunks, in order. */
  embed: (fileName: string, chunks: string[]) => Promise<number[][]>;
  /** Time one attempt may take (default INGEST.workerBudgetMs). */
  budgetMs?: number;
  maxAttempts?: number;
};

export type AttemptOutcome =
  /** The job was finished, or another worker holds it: nothing done. */
  | { result: "skipped" }
  | { result: "done"; chunkCount: number }
  | { result: "failed"; errorCode: string }
  /** Temporary error with attempts left: run again later. */
  | { result: "retry"; errorCode: string };

/** Database or storage failures, as an error code with no details. */
class StepError extends IngestError {}

function toIngestError(error: unknown): IngestError {
  if (error instanceof IngestError) return error;
  if (error instanceof EmbeddingError) return new IngestError("embedding_failed");
  return new IngestError("unexpected");
}

function withBudget<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new IngestError("time_budget")), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

async function download(db: SupabaseClient, path: string): Promise<Uint8Array> {
  const { data, error } = await db.storage.from(UPLOADS_BUCKET).download(path);
  if (error || !data) {
    const status = (error as { status?: number; statusCode?: string } | null)?.status;
    const notFound = status === 400 || status === 404 || /not.?found/i.test(error?.message ?? "");
    throw new StepError(notFound ? "file_missing" : "storage_failed");
  }
  return new Uint8Array(await data.arrayBuffer());
}

async function deleteUpload(db: SupabaseClient, job: Pick<IngestJob, "id" | "storage_path">): Promise<void> {
  const { error } = await db.storage.from(UPLOADS_BUCKET).remove([job.storage_path]);
  // Not fatal: the sweeper removes files of finished jobs.
  if (error) logger.warn("ingest.delete_upload_failed", { jobId: job.id, errorCode: "storage_failed" });
}

/** Steps after the claim. Returns the number of chunks stored. */
async function run(job: IngestJob, deps: IngestDeps, deadline: number): Promise<number> {
  const bytes = await download(deps.db, job.storage_path);
  const kind = checkFile(bytes, job.file_name);
  const text = await extractText(bytes, kind);

  const chunks = chunkText(text, CHUNK);
  if (chunks.length === 0) throw new IngestError("no_text");
  if (chunks.length > MAX_CHUNKS_PER_FILE) throw new IngestError("too_many_chunks", chunks.length);

  const vectors = await withBudget(deps.embed(job.file_name, chunks), Math.max(0, deadline - Date.now()));
  // The budget may have run out while embedding finished at the same moment.
  if (Date.now() > deadline) throw new IngestError("time_budget");

  const { data, error } = await deps.db.rpc("replace_document_for_job", {
    p_job_id: job.id,
    p_chunks: chunks.map((content, i) => ({ content, embedding: vectors[i] })),
  });
  if (error) throw new StepError("database_failed");
  return data as number;
}

/** Sets the job's end state for this attempt, only if this attempt still holds it. */
async function settle(db: SupabaseClient, job: IngestJob, attempt: number, values: Partial<IngestJob>): Promise<boolean> {
  const { data, error } = await db
    .from("ingest_jobs")
    .update({ ...values, lease_until: null })
    .eq("id", job.id)
    .eq("status", "processing")
    .eq("attempt", attempt)
    .select("id");
  if (error) throw new StepError("database_failed");
  return (data ?? []).length === 1;
}

export async function processIngestJob(jobId: string, attempt: number, deps: IngestDeps): Promise<AttemptOutcome> {
  const maxAttempts = deps.maxAttempts ?? INGEST.maxAttempts;
  const started = Date.now();
  const deadline = started + (deps.budgetMs ?? INGEST.workerBudgetMs);

  const claim = await deps.db.rpc("claim_ingest_job", { p_job_id: jobId, p_attempt: attempt });
  if (claim.error) {
    // Couldn't even reach the job: try again later, the file stays.
    logger.warn("ingest.claim_failed", { jobId, attempt, errorCode: "database_failed" });
    return attempt < maxAttempts ? { result: "retry", errorCode: "database_failed" } : { result: "failed", errorCode: "database_failed" };
  }
  const job = (claim.data as IngestJob[] | null)?.[0];
  if (!job) {
    logger.info("ingest.claim_refused", { jobId, attempt });
    return { result: "skipped" };
  }

  try {
    const chunkCount = await run(job, deps, deadline);
    await settle(deps.db, job, attempt, { status: "done", chunk_count: chunkCount, error_code: null });
    await deleteUpload(deps.db, job);
    logger.info("ingest.done", { jobId, attempt, chunkCount, durationMs: Date.now() - started });
    return { result: "done", chunkCount };
  } catch (caught) {
    const error = toIngestError(caught);
    if (error.code === "unexpected") logger.error("ingest.unexpected_error", caught, { jobId, attempt });

    const last = error.permanent || attempt >= maxAttempts;
    const values: Partial<IngestJob> = last
      ? { status: "failed", error_code: error.code, chunk_count: error.chunkCount ?? null }
      : { status: "retrying", error_code: error.code };
    try {
      await settle(deps.db, job, attempt, values);
    } catch {
      // The job keeps its lease; the next attempt or the sweeper takes over.
      logger.warn("ingest.settle_failed", { jobId, attempt, errorCode: "database_failed" });
    }
    if (last) await deleteUpload(deps.db, job);

    logger.warn(last ? "ingest.failed" : "ingest.will_retry", {
      jobId,
      attempt,
      errorCode: error.code,
      durationMs: Date.now() - started,
    });
    return last ? { result: "failed", errorCode: error.code } : { result: "retry", errorCode: error.code };
  }
}
