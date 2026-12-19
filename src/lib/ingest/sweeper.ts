import type { SupabaseClient } from "@supabase/supabase-js";
import { INGEST } from "@/config/assistant";
import { STALE_CODE } from "./errors";
import { ACTIVE_STATUSES, UPLOADS_BUCKET, type IngestJob } from "./jobs";

/**
 * Cleans up raw uploads. Run by `npm run uploads:sweep` locally; hourly by
 * Cloud Scheduler in production (PR 13).
 *
 * - Never deletes the file of an active job (queued, processing, retrying).
 * - Deletes files whose job is done or failed (in case the worker's own
 *   delete failed).
 * - Marks an active job failed ("stale") when nothing has happened to it for
 *   INGEST.staleAfterMs after its lease ran out, then deletes its file.
 * - Deletes files with no job once they are INGEST.orphanAfterMs old
 *   (uploads that were never submitted).
 */

export type SweepResult = { kept: number; deleted: number; staleJobs: number };

type StorageFile = { name: string; created_at: string | null };

async function listUploads(db: SupabaseClient): Promise<StorageFile[]> {
  const files: StorageFile[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.storage.from(UPLOADS_BUCKET).list("", { limit: 1000, offset });
    if (error) throw new Error("sweep_list_failed");
    // Folders come back with a null id; uploads are files at the top level.
    files.push(...data.filter((f) => f.id !== null).map((f) => ({ name: f.name, created_at: f.created_at })));
    if (data.length < 1000) return files;
  }
}

/** When an active job last showed signs of life. */
function lastActivity(job: Pick<IngestJob, "lease_until" | "updated_at">): number {
  return Math.max(Date.parse(job.updated_at), job.lease_until ? Date.parse(job.lease_until) : 0);
}

export type SweepOptions = {
  now?: number;
  /** Limits the sweep to some files and jobs (tests use it to touch only their own). */
  only?: (storagePath: string) => boolean;
};

export async function sweepUploads(db: SupabaseClient, { now = Date.now(), only = () => true }: SweepOptions = {}): Promise<SweepResult> {
  const result: SweepResult = { kept: 0, deleted: 0, staleJobs: 0 };

  // 1. Stale jobs: active, but untouched for too long after their lease.
  const { data: active, error: activeError } = await db
    .from("ingest_jobs")
    .select("id, storage_path, status, lease_until, updated_at")
    .in("status", ACTIVE_STATUSES);
  if (activeError) throw new Error("sweep_jobs_failed");
  for (const job of (active ?? []).filter((j) => only(j.storage_path))) {
    if (now - lastActivity(job) <= INGEST.staleAfterMs) continue;
    const { data, error } = await db
      .from("ingest_jobs")
      .update({ status: "failed", error_code: STALE_CODE, lease_until: null })
      .eq("id", job.id)
      .eq("updated_at", job.updated_at) // unchanged since we looked
      .select("id");
    if (error) throw new Error("sweep_jobs_failed");
    result.staleJobs += (data ?? []).length;
  }

  // 2. Files: keep those of active jobs, delete the rest when due.
  const files = (await listUploads(db)).filter((f) => only(f.name));
  const toDelete: string[] = [];
  for (let i = 0; i < files.length; i += 200) {
    const batch = files.slice(i, i + 200);
    const { data: jobs, error } = await db
      .from("ingest_jobs")
      .select("storage_path, status")
      .in("storage_path", batch.map((f) => f.name));
    if (error) throw new Error("sweep_jobs_failed");
    const statusByPath = new Map((jobs ?? []).map((j) => [j.storage_path as string, j.status as string]));

    for (const file of batch) {
      const status = statusByPath.get(file.name);
      const age = file.created_at ? now - Date.parse(file.created_at) : 0;
      const remove =
        status === undefined ? age > INGEST.orphanAfterMs : !(ACTIVE_STATUSES as string[]).includes(status);
      if (remove) toDelete.push(file.name);
      else result.kept++;
    }
  }
  for (let i = 0; i < toDelete.length; i += 100) {
    const { data, error } = await db.storage.from(UPLOADS_BUCKET).remove(toDelete.slice(i, i + 100));
    if (error) throw new Error("sweep_delete_failed");
    result.deleted += (data ?? []).length;
  }
  return result;
}
