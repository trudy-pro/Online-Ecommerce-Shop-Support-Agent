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

/** Vercel Hobby's limit for one function call, in seconds (the demo runs uploads inside it). */
export const VERCEL_MAX_DURATION_S = 300;

/**
 * Upload timing in the demo: every attempt and the waits between them run in
 * the one function call that received the upload, so together they must end
 * well before VERCEL_MAX_DURATION_S (a test checks this). With the 500-part
 * cap, one attempt normally needs well under a minute.
 */
export const DEMO_INGEST = {
  workerBudgetMs: 75_000,
  retryDelaysMs: [5_000, 15_000],
  /** Left for the upload check before processing starts, and for the response. */
  marginMs: 40_000,
} as const;

/** Times on screens are shown in the shop's time zone. */
export const TIME_ZONE = "Europe/Zurich";

/**
 * Languages questions may be asked in. Others get the fixed language reply,
 * with no search and no model call. Adding a language means adding its
 * messages file (src/config/messages/) and its code here.
 */
export const LANGUAGE_POLICY = {
  supported: ["en"] as readonly string[],
  /** Shorter questions are too short to tell the language reliably: treated as supported. */
  minWords: 4,
};

/** How many document chunks a question is answered from. */
export const TOP_K = 5;

/**
 * Least similarity a chunk needs to count as a match. Measure with
 * `npm run eval:threshold` (eval/README.md); still 0.6 until agreed on the owner's questions.
 */
export const MATCH_THRESHOLD = 0.6;

export const CHAT = {
  /** Earlier question-and-answer pairs of the same conversation sent with a question. */
  historyTurns: 6,
  maxQuestionChars: 2000,
  /** Answer model settings: low temperature, short answers, no tools. */
  temperature: 0.2,
  maxOutputTokens: 1024,
  /** Attempts for an answer, including the first, on 429, 5xx and network errors. */
  answerAttempts: 2,
} as const;

/**
 * Per-person limits: at most `max` actions per `windowSeconds`. The database
 * enforces them (rate_limit_rules, supabase/migrations/*_rate_limits.sql);
 * these are the same numbers for the app, and a test keeps the two in step.
 */
export const RATE_LIMITS = {
  chat: [
    { max: 20, windowSeconds: 60 },
    { max: 300, windowSeconds: 86_400 },
  ],
  upload: [{ max: 20, windowSeconds: 3_600 }],
} as const;
export type RateLimitBucket = keyof typeof RATE_LIMITS;

/**
 * Lower limits and a shorter chat retention for the demo (Vercel Hobby +
 * Supabase Free, made-up data only). Applied once to the demo database with
 * supabase/demo/demo-settings.sql; `npm run deploy:check` and a test keep the
 * two in step. Bounds Gemini cost: at most chat × invited people per day.
 */
export const DEMO_SETTINGS = {
  rateLimits: {
    chat: [
      { max: 10, windowSeconds: 60 },
      { max: 50, windowSeconds: 86_400 },
    ],
    upload: [{ max: 5, windowSeconds: 86_400 }],
  },
  chatRetentionDays: 7,
} as const satisfies { rateLimits: Record<RateLimitBucket, readonly { max: number; windowSeconds: number }[]>; chatRetentionDays: number };
