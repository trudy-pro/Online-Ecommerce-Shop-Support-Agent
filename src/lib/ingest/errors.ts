/**
 * Why an upload failed, as a code. The code is stored on the job and shown to
 * the admin as a fixed message (src/config/messages). It never carries file
 * text or the file name.
 *
 * Permanent errors fail the job at once: trying again can't help. Temporary
 * ones are retried until INGEST.maxAttempts.
 */
export const PERMANENT_CODES = [
  "file_missing",
  "file_empty",
  "file_too_large",
  "wrong_type",
  "unreadable",
  "no_text",
  "too_many_chunks",
] as const;

export const TEMPORARY_CODES = [
  "storage_failed",
  "embedding_failed",
  "time_budget",
  "database_failed",
  "unexpected",
] as const;

/** Set by the sweeper on a job whose worker disappeared. */
export const STALE_CODE = "stale";

export type IngestErrorCode = (typeof PERMANENT_CODES)[number] | (typeof TEMPORARY_CODES)[number];

export class IngestError extends Error {
  readonly permanent: boolean;
  constructor(
    readonly code: IngestErrorCode,
    /** Only for too_many_chunks: how many chunks the file would make. */
    readonly chunkCount?: number,
  ) {
    super(code);
    this.name = "IngestError";
    this.permanent = (PERMANENT_CODES as readonly string[]).includes(code);
  }
}
