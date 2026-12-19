/**
 * Tunables in one place (docs/plan.md, "Shared config"). User-facing texts
 * live in src/config/messages/, the embedding model and size in
 * src/lib/ai/embeddings.ts.
 */

/** Largest upload: 10 MB. The `uploads` bucket enforces the same limit. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** A file that would make more chunks than this is refused, before any embedding. */
export const MAX_CHUNKS_PER_FILE = 500;

/** Chunks: at most 1,000 characters each, the last 100 of one repeated at the start of the next. */
export const CHUNK = { maxChars: 1000, overlap: 100 } as const;

/** File types we accept, with the content type the bucket allows. */
export const ACCEPTED_FILE_TYPES = {
  pdf: "application/pdf",
  txt: "text/plain",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
} as const;
export type FileKind = keyof typeof ACCEPTED_FILE_TYPES;

export const INGEST = {
  /** Attempts per upload, including the first (Cloud Tasks maxAttempts in PR 13). */
  maxAttempts: 3,
  /** Time one attempt may take before it counts as a temporary failure. */
  workerBudgetMs: 10 * 60_000,
  /** How long a claimed job is reserved for its worker. */
  leaseMinutes: 15,
  /**
   * Waits before attempt 2 and 3 in the local runner. Cloud Tasks will use
   * 30 s to 5 min in production (PR 13); locally shorter, so retries are
   * visible while trying it out.
   */
  localRetryDelaysMs: [5_000, 15_000],
  /** The sweeper marks a job stale this long after its lease ran out. */
  staleAfterMs: 2 * 60 * 60_000,
  /** The sweeper deletes uploads that never became a job after this long. */
  orphanAfterMs: 24 * 60 * 60_000,
} as const;

/** Times on screens are shown in the shop's time zone. */
export const TIME_ZONE = "Europe/Zurich";
