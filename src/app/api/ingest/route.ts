import { requireApiAdmin } from "@/lib/auth/session";
import { FILE_ERROR_STATUS, madeUpRequired, notJson, uploadError } from "@/lib/ingest/api";
import { checkFile } from "@/lib/ingest/check";
import { IngestError } from "@/lib/ingest/errors";
import { UPLOADS_BUCKET } from "@/lib/ingest/jobs";
import { enqueueIngestJob } from "@/lib/ingest/queue";
import { ingestRequestSchema } from "@/lib/ingest/requests";
import { logger } from "@/lib/observability/logger";
import { withRoute } from "@/lib/observability/with-route";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Processing runs after the response, inside this same function call, so on
 * Vercel it gets the plan's full limit (see DEMO_INGEST). A plain number:
 * Next reads it at build time. A test keeps it equal to VERCEL_MAX_DURATION_S.
 */
export const maxDuration = 300;

/**
 * POST {path, fileName, madeUp?} (admins only), after the browser uploaded
 * the file: checks the file's real content, creates an upload job and
 * answers 202 {jobId}. Processing runs in the background; the page polls
 * GET /api/ingest/{jobId}. A file that fails the check is deleted at once.
 */
export const POST = withRoute("/api/ingest", async (request: Request) => {
  const actor = await requireApiAdmin();
  const wrongType = notJson(request);
  if (wrongType) return wrongType;

  const parsed = ingestRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return uploadError("file_name", 400);
  const { path, fileName, madeUp } = parsed.data;
  if (madeUpRequired(madeUp)) return uploadError("not_made_up", 400);

  const db = createSupabaseAdminClient();
  const bucket = db.storage.from(UPLOADS_BUCKET);
  const { data: blob, error: downloadError } = await bucket.download(path);
  if (downloadError || !blob) return uploadError("file_missing", 400);

  try {
    checkFile(new Uint8Array(await blob.arrayBuffer()), fileName);
  } catch (error) {
    await bucket.remove([path]);
    if (!(error instanceof IngestError)) throw error;
    logger.info("upload.rejected", { userId: actor.id, errorCode: error.code });
    return uploadError(error.code, FILE_ERROR_STATUS[error.code] ?? 400);
  }

  const { data: job, error } = await db
    .from("ingest_jobs")
    .insert({ file_name: fileName, storage_path: path, created_by: actor.id })
    .select("id")
    .single();
  if (error || !job) {
    // 23505: this upload already has a job (the form was sent twice).
    if (error?.code === "23505") return uploadError("unexpected", 409);
    logger.warn("upload.job_create_failed", { userId: actor.id, errorCode: "database_failed" });
    return uploadError("database_failed", 502);
  }

  enqueueIngestJob(job.id);
  logger.info("upload.queued", { userId: actor.id, jobId: job.id });
  return Response.json({ jobId: job.id }, { status: 202 });
});
