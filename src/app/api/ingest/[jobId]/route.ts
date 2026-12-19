import { INGEST } from "@/config/assistant";
import { messages } from "@/config/messages";
import { requireApiAdmin } from "@/lib/auth/session";
import { uploadErrorMessage } from "@/lib/ingest/error-message";
import { UUID } from "@/lib/ingest/requests";
import { withRoute } from "@/lib/observability/with-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * GET (admins only): the state of one upload job, for the upload page to
 * poll. Read with the admin's own session, so row level security applies.
 */
export const GET = withRoute(
  "/api/ingest/[jobId]",
  async (_request: Request, ctx: RouteContext<"/api/ingest/[jobId]">) => {
    await requireApiAdmin();
    const { jobId } = await ctx.params;
    const notFound = () => Response.json({ error: "not_found", message: messages.errors.generic }, { status: 404 });
    if (!UUID.test(jobId)) return notFound();

    const supabase = await createSupabaseServerClient();
    const { data: job, error } = await supabase
      .from("ingest_jobs")
      .select("id, status, attempt, error_code, chunk_count")
      .eq("id", jobId)
      .maybeSingle();
    if (error) throw new Error(`ingest_status_failed:${error.code ?? "unknown"}`);
    if (!job) return notFound();

    return Response.json(
      {
        jobId: job.id,
        status: job.status,
        attempt: job.attempt,
        maxAttempts: INGEST.maxAttempts,
        chunkCount: job.status === "done" ? job.chunk_count : null,
        errorCode: job.status === "failed" ? job.error_code : null,
        message: job.status === "failed" ? uploadErrorMessage(job.error_code, job.chunk_count) : null,
      },
      { headers: { "cache-control": "no-store" } },
    );
  },
);
