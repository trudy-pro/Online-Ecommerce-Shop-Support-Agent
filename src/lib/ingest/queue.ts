import "server-only";
import { after } from "next/server";
import { DEMO_INGEST, INGEST } from "@/config/assistant";
import { getServerEnv, type AppEnv } from "@/lib/env";
import { runIngestJobLocally } from "./local-runner";

/** Per-attempt budget and waits between attempts for this environment. */
export function ingestTiming(appEnv: AppEnv): { budgetMs: number; delaysMs: readonly number[] } {
  return appEnv === "demo"
    ? { budgetMs: DEMO_INGEST.workerBudgetMs, delaysMs: DEMO_INGEST.retryDelaysMs }
    : { budgetMs: INGEST.workerBudgetMs, delaysMs: INGEST.localRetryDelaysMs };
}

/**
 * Starts processing an upload job after the response has been sent.
 *
 * The attempts run in this server process (local-runner.ts), inside the
 * request that created the job. Locally that has no time limit. In the demo
 * (Vercel Hobby) the whole run must fit in one function call, so attempts
 * get a shorter budget (DEMO_INGEST) and the route sets maxDuration. A job
 * cut off anyway is marked stale by the daily sweeper. Google Cloud (plan PR
 * 13, later) replaces this with a Cloud Tasks task per attempt.
 */
export function enqueueIngestJob(jobId: string): void {
  const timing = ingestTiming(getServerEnv().APP_ENV);
  after(() => runIngestJobLocally(jobId, timing).then(() => undefined));
}
