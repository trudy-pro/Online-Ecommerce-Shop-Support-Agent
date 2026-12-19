import "server-only";
import { after } from "next/server";
import { runIngestJobLocally } from "./local-runner";

/**
 * Starts processing an upload job after the response has been sent.
 *
 * Local version: the attempts run in this server process (local-runner.ts).
 * PR 13 replaces this with a Cloud Tasks task per attempt, so a job survives
 * a restart; until then a job cut off by a restart is marked stale by the
 * sweeper.
 */
export function enqueueIngestJob(jobId: string): void {
  after(() => runIngestJobLocally(jobId).then(() => undefined));
}
