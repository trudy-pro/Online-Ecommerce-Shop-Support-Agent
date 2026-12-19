/** Upload job rows, as the database stores them (supabase/migrations/*_ingest_jobs.sql). */
export const UPLOADS_BUCKET = "uploads";

export type IngestStatus = "queued" | "processing" | "retrying" | "done" | "failed";
export const ACTIVE_STATUSES: IngestStatus[] = ["queued", "processing", "retrying"];

export type IngestJob = {
  id: string;
  file_name: string;
  storage_path: string;
  status: IngestStatus;
  attempt: number;
  error_code: string | null;
  chunk_count: number | null;
  lease_until: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

/** Storage paths are made by the server: a random id and the extension. */
export const STORAGE_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|txt|docx|pptx)$/;
