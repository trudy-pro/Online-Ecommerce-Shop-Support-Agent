import * as Sentry from "@sentry/nextjs";
import type { ExhaustiveDataCollection } from "@sentry/nextjs";
import type { ServerEnv } from "@/lib/env";
import { scrubBreadcrumb, scrubEvent } from "./scrub";

/**
 * What Sentry may collect automatically: nothing that can hold personal data.
 * `satisfies ExhaustiveDataCollection` makes the build fail when a Sentry update
 * adds a new category, so each one is decided here before it is ever collected.
 */
export const DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: false, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  // No source lines around stack frames: file and line number are enough, and a
  // line of source can hold a literal value. Found by sentry.test.ts.
  frameContextLines: 0,
} satisfies ExhaustiveDataCollection;

let enabled = false;

/** True once Sentry is set up. Without a DSN (allowed locally) it stays false. */
export function isSentryEnabled(): boolean {
  return enabled;
}

type SentryEnv = Pick<ServerEnv, "SENTRY_DSN" | "APP_ENV">;

/**
 * Sets up Sentry on the server if a DSN is configured. `transport` exists for
 * tests and the dry-run alert script, which inspect events instead of sending.
 */
export function initSentry(
  env: SentryEnv,
  overrides: { dsn?: string; transport?: Parameters<typeof Sentry.init>[0]["transport"] } = {},
): boolean {
  const dsn = overrides.dsn ?? env.SENTRY_DSN;
  if (!dsn) {
    enabled = false;
    return false;
  }
  Sentry.init({
    dsn,
    environment: env.APP_ENV,
    // Cloud Run sets K_REVISION, so every event shows which deploy it came from.
    release: process.env.K_REVISION,
    dataCollection: DATA_COLLECTION,
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb),
    // Errors only: no performance traces, logs or session replays, which could
    // carry URLs, query text or screen contents.
    tracesSampleRate: 0,
    beforeSendLog: () => null,
    // No session tracking. Session messages skip beforeSend, so the scrubber
    // never sees them, and they carry the user and IP address. Found by
    // sentry.test.ts on CI, where GitHub's environment switched them on.
    integrations: (defaults) => defaults.filter((i) => i.name !== "ProcessSession"),
    // Client reports (counts of dropped events) aren't needed for alerts.
    sendClientReports: false,
    ...(overrides.transport ? { transport: overrides.transport } : {}),
  });
  enabled = true;
  return true;
}

/** Waits for queued events to be sent, e.g. before a script exits. */
export async function flushSentry(timeoutMs = 2000): Promise<void> {
  if (enabled) await Sentry.flush(timeoutMs);
}
