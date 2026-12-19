import { Suspense } from "react";
import { TIME_ZONE } from "@/config/assistant";
import { messages } from "@/config/messages";
import { ui } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { madeUpConfirmationNeeded } from "@/lib/ingest/api";
import { uploadErrorMessage } from "@/lib/ingest/error-message";
import type { IngestJob } from "@/lib/ingest/jobs";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { UploadForm } from "./upload-form";

const RECENT = 10;
const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE });

async function RecentUploads() {
  const m = messages.upload;
  // The admin's own session: row level security lets only admins read jobs.
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("ingest_jobs")
    .select("id, file_name, status, attempt, error_code, chunk_count, created_at")
    .order("created_at", { ascending: false })
    .limit(RECENT);
  if (error) throw new Error(`list_ingest_jobs_failed:${error.code ?? "unknown"}`);
  const jobs = (data ?? []) as Pick<IngestJob, "id" | "file_name" | "status" | "attempt" | "error_code" | "chunk_count" | "created_at">[];
  if (jobs.length === 0) return <p className={ui.muted}>{m.recentEmpty}</p>;
  return (
    <table className="w-full text-left text-sm" aria-label={m.recentTitle}>
      <thead className="text-zinc-600 dark:text-zinc-400">
        <tr>
          <th className="py-2 font-medium">{m.fileName}</th>
          <th className="py-2 font-medium">{m.statusColumn}</th>
          <th className="py-2 font-medium">{m.when}</th>
        </tr>
      </thead>
      <tbody>
        {jobs.map((job) => (
          <tr key={job.id} className="border-t border-zinc-200 align-top dark:border-zinc-800">
            <td className="py-2 pr-4 break-all">{job.file_name}</td>
            <td className="py-2 pr-4">
              <span className={job.status === "failed" ? "font-medium text-red-700 dark:text-red-300" : ""}>
                {m.statusShort[job.status]}
              </span>
              {job.status === "done" && job.chunk_count !== null && (
                <span className={`block ${ui.muted}`}>{m.chunks(job.chunk_count)}</span>
              )}
              {job.status === "failed" && (
                <span className={`block ${ui.muted}`}>{uploadErrorMessage(job.error_code, job.chunk_count)}</span>
              )}
            </td>
            <td className="py-2 whitespace-nowrap">{dateFormat.format(new Date(job.created_at))}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

async function UploadAdmin() {
  await requireAdmin();
  const m = messages.upload;
  return (
    <>
      <section className={ui.card}>
        <h1 className={ui.title}>{m.title}</h1>
        <p className={`mt-1 mb-6 ${ui.muted}`}>{m.intro}</p>
        <UploadForm requireMadeUp={madeUpConfirmationNeeded()} />
      </section>
      <section className={ui.card}>
        <h2 className={`${ui.subtitle} mb-4`}>{m.recentTitle}</h2>
        <RecentUploads />
      </section>
    </>
  );
}

export default function UploadPage() {
  return (
    <main className={ui.widePage}>
      <Suspense fallback={null}>
        <UploadAdmin />
      </Suspense>
    </main>
  );
}
