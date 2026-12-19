// Node.js-only startup work, loaded from instrumentation.ts. Kept in its own
// file so the Edge bundle never includes process.exit or the Sentry Node SDK.
import { EnvError, getServerEnv } from "./lib/env";
import { installConsoleRedaction } from "./lib/observability/console-redaction";
import { logger } from "./lib/observability/logger";
import { initSentry } from "./lib/observability/sentry";

// 1. A bad environment stops the process, so Cloud Run sees a failed revision
//    instead of a "healthy" server that answers every request with 500.
let env;
try {
  env = getServerEnv();
} catch (e) {
  if (e instanceof EnvError) {
    console.error(e.message); // variable names only, never values
    process.exit(1);
  }
  throw e;
}

// 2. In test and prod, console output from Next.js and libraries is redacted
//    (Next prints unhandled errors with their raw message). Locally it is left
//    as is, to keep debugging easy with made-up data.
if (env.APP_ENV !== "local") installConsoleRedaction();

// 3. Sentry is set up when SENTRY_DSN is present (optional locally).
logger.info(initSentry(env) ? "sentry.enabled" : "sentry.disabled");

// 4. Gemini API key mode (local only; env.ts refuses it in test and prod) is
//    for made-up documents only. Say so at startup; the UI shows a banner too.
if (env.AI_MODE === "gemini-api-key") logger.warn("ai.api_key_mode.made_up_documents_only");
if (env.AI_MODE === "fake") logger.warn("ai.fake_mode.no_real_answers");

export { logger };
