import "server-only";
import { INGEST } from "@/config/assistant";
import { embedDocument } from "@/lib/ai/embeddings";
import { logger } from "@/lib/observability/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { processIngestJob, type AttemptOutcome, type IngestDeps } from "./worker";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs a job's attempts in this server process, waiting between them like a
 * task queue would. Local version only: in production Cloud Tasks delivers
 * each attempt instead (PR 13), with the same worker and the same rules.
 */
export async function runIngestJobLocally(
  jobId: string,
  deps: Partial<IngestDeps> & { delaysMs?: readonly number[]; wait?: (ms: number) => Promise<void> } = {},
): Promise<AttemptOutcome> {
  const full: IngestDeps = {
    db: deps.db ?? createSupabaseAdminClient(),
    embed: deps.embed ?? ((fileName, chunks) => embedDocument(fileName, chunks)),
    budgetMs: deps.budgetMs,
    maxAttempts: deps.maxAttempts,
  };
  const maxAttempts = full.maxAttempts ?? INGEST.maxAttempts;
  const delays = deps.delaysMs ?? INGEST.localRetryDelaysMs;
  const wait = deps.wait ?? sleep;

  let outcome: AttemptOutcome = { result: "skipped" };
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      outcome = await processIngestJob(jobId, attempt, full);
    } catch (error) {
      logger.error("ingest.runner_failed", error, { jobId, attempt });
      return { result: "failed", errorCode: "unexpected" };
    }
    if (outcome.result !== "retry") return outcome;
    if (attempt < maxAttempts) await wait(delays[Math.min(attempt - 1, delays.length - 1)] ?? 0);
  }
  return outcome;
}
