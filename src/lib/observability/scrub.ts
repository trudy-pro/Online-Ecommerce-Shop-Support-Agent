import type { Breadcrumb, ErrorEvent } from "@sentry/nextjs";
import { filterFields } from "./fields";
import { redactText, stripQuery } from "./redact";

/**
 * Last check on every Sentry event before it leaves the server (beforeSend).
 * Keeps what helps debugging (error type, redacted message, stack trace, route,
 * ids) and drops anything that can carry personal data.
 */
const KEEP_CONTEXTS = new Set(["runtime", "os", "app", "trace", "cloud_resource"]);

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  const out: ErrorEvent = { ...event };

  // User: the id only. No email, IP address, username or geo.
  out.user = event.user?.id !== undefined ? { id: String(event.user.id) } : undefined;

  // Request: method and URL path only. No body, cookies, headers or query.
  if (event.request) {
    out.request = {
      method: event.request.method,
      url: event.request.url ? stripQuery(event.request.url) : undefined,
    };
  }

  if (out.message) out.message = redactText(out.message);
  if (event.logentry) {
    out.logentry = {
      message: event.logentry.message ? redactText(event.logentry.message) : undefined,
    };
  }

  if (event.exception?.values) {
    out.exception = {
      ...event.exception,
      values: event.exception.values.map((ex) => ({
        ...ex,
        value: ex.value ? redactText(ex.value) : ex.value,
        stacktrace: ex.stacktrace && {
          ...ex.stacktrace,
          // Local variables can hold question or document text, and source
          // lines can hold literal values. Keep file, function and line only.
          frames: ex.stacktrace.frames?.map(
            ({ vars: _v, pre_context: _pre, context_line: _line, post_context: _post, ...frame }) => frame,
          ),
        },
      })),
    };
  }

  // Extra data: allowlisted fields only, same rules as the logger.
  if (event.extra) out.extra = filterFields(event.extra).fields;

  // Tags are short labels; redact them anyway in case something slipped in.
  if (event.tags) {
    out.tags = Object.fromEntries(
      Object.entries(event.tags).map(([k, v]) => [k, typeof v === "string" ? redactText(v) : v]),
    );
  }

  // Contexts: keep runtime facts only (allowlist). Drops request/response data,
  // device details and locale.
  if (event.contexts) {
    out.contexts = Object.fromEntries(
      Object.entries(event.contexts).filter(([key]) => KEEP_CONTEXTS.has(key)),
    );
  }

  // The machine's hostname: a laptop name locally, an instance id on Cloud Run.
  delete out.server_name;

  if (event.breadcrumbs) {
    out.breadcrumbs = event.breadcrumbs
      .map((b) => scrubBreadcrumb(b))
      .filter((b): b is Breadcrumb => b !== null);
  }

  return out;
}

/**
 * Breadcrumbs are the trail of events leading up to an error. Console output is
 * dropped entirely, because libraries may print anything there. HTTP
 * breadcrumbs keep method, path and status only.
 */
export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.category === "console") return null;

  const out: Breadcrumb = { ...breadcrumb };
  if (out.message) out.message = redactText(out.message);

  if (breadcrumb.data) {
    const { url, method, status_code } = breadcrumb.data as Record<string, unknown>;
    out.data = {
      ...(typeof url === "string" ? { url: stripQuery(url) } : {}),
      ...(typeof method === "string" ? { method } : {}),
      ...(typeof status_code === "number" ? { status_code } : {}),
    };
  }
  return out;
}
