import * as Sentry from "@sentry/nextjs";
import { EVENT_NAME, filterFields, type LogFields } from "./fields";
import { isSentryEnabled } from "./sentry";

/**
 * The only way app code should log. Writes one JSON line per entry, which Cloud
 * Logging reads (`severity`, `message`). Only allowlisted fields with valid
 * values are written (see fields.ts). Question text, document text, file names
 * and emails can never be logged, because there is no field that accepts them.
 *
 * `logger.error` also sends the error to Sentry, when Sentry is set up.
 */

type Severity = "INFO" | "WARNING" | "ERROR";

function line(severity: Severity, event: string, input?: Record<string, unknown>) {
  const { fields, dropped } = filterFields(input);
  return {
    severity,
    message: EVENT_NAME.test(event) ? event : "invalid-event-name",
    ...fields,
    ...(dropped.length ? { droppedFields: dropped } : {}),
    time: new Date().toISOString(),
  };
}

// Writes straight to the streams, not through console: the console redaction
// safety net (console-redaction.ts) would mangle these already-safe JSON lines.
function write(entry: ReturnType<typeof line> & Record<string, unknown>) {
  const out = JSON.stringify(entry) + "\n";
  if (entry.severity === "ERROR") process.stderr.write(out);
  else process.stdout.write(out);
}

export const logger = {
  info(event: string, fields?: LogFields) {
    write(line("INFO", event, fields));
  },

  warn(event: string, fields?: LogFields) {
    write(line("WARNING", event, fields));
  },

  /**
   * Logs an error and alerts through Sentry. The console line carries the error
   * type and an error code only, never the message, which may quote user input.
   * Sentry gets the stack trace and a redacted message (see scrub.ts).
   */
  error(event: string, error: unknown, fields?: LogFields): string | undefined {
    const entry = line("ERROR", event, fields);
    const errorType = error instanceof Error ? error.name : typeof error;
    write({ ...entry, errorType });

    if (!isSentryEnabled()) return undefined;
    return Sentry.captureException(error, {
      tags: {
        event: entry.message,
        ...(entry.errorCode ? { errorCode: String(entry.errorCode) } : {}),
      },
      extra: filterFields(fields).fields,
    });
  },
};
