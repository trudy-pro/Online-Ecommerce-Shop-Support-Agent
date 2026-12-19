/**
 * The only fields that may appear in logs and Sentry "extra" data. Each one has
 * a strict format, so free text (questions, document text, file names, emails)
 * can't slip in under an allowed name.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[a-z][a-z0-9_.-]{0,63}$/i;
const ROUTE = /^\/[\w/[\].-]{0,200}$/;

const isUuid = (v: unknown) => typeof v === "string" && UUID.test(v);
const isCode = (v: unknown) => typeof v === "string" && CODE.test(v);
const isCount = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0;
const isDuration = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;

export const FIELD_RULES = {
  userId: isUuid,
  documentId: isUuid,
  jobId: isUuid,
  conversationId: isUuid,
  /** How a chat question ended, e.g. answered, not_found, language. */
  outcome: isCode,
  chunkCount: isCount,
  /** Upload sweeper counts. */
  kept: isCount,
  deleted: isCount,
  staleJobs: isCount,
  attempt: isCount,
  durationMs: isDuration,
  httpStatus: (v: unknown) => isCount(v) && (v as number) >= 100 && (v as number) < 600,
  errorCode: isCode,
  // A route template such as /api/chat or /admin/[id], never a filled-in URL.
  routePath: (v: unknown) => typeof v === "string" && ROUTE.test(v),
} as const;

export type LogField = keyof typeof FIELD_RULES;
export type LogFields = Partial<Record<LogField, string | number>>;

export const EVENT_NAME = CODE;

/**
 * Keeps allowed fields with valid values. Everything else is dropped. Only the
 * names of dropped fields are reported, never their values.
 */
export function filterFields(input: Record<string, unknown> | undefined): {
  fields: LogFields;
  dropped: string[];
} {
  const fields: Record<string, string | number> = {};
  const dropped: string[] = [];
  for (const [key, value] of Object.entries(input ?? {})) {
    const rule = (FIELD_RULES as Record<string, (v: unknown) => boolean>)[key];
    if (rule && rule(value)) fields[key] = value as string | number;
    else dropped.push(CODE.test(key) ? key : "[invalid-key]");
  }
  return { fields: fields as LogFields, dropped };
}
