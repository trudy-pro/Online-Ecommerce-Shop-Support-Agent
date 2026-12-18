/**
 * npm run alert:test
 *
 * Raises a test error full of made-up personal data and pushes it through the
 * same logger and Sentry setup the app uses.
 *
 * - With SENTRY_DSN set: sends it to Sentry and prints the event id.
 * - Without SENTRY_DSN (normal locally): sends nothing and prints exactly what
 *   would have been sent, so you can check the personal data is gone.
 */
import { loadEnvConfig } from "@next/env";
import * as Sentry from "@sentry/nextjs";
import { getServerEnv } from "../src/lib/env";
import { logger } from "../src/lib/observability/logger";
import { flushSentry, initSentry } from "../src/lib/observability/sentry";

loadEnvConfig(process.cwd());

async function main() {
  const env = getServerEnv();
  const dryRun = !env.SENTRY_DSN;
  const captured: string[] = [];

  initSentry(env, dryRun
    ? {
        // A placeholder DSN and a transport that records instead of sending.
        dsn: "https://public@o0.ingest.de.sentry.io/0",
        transport: (options: Parameters<typeof Sentry.createTransport>[0]) =>
          Sentry.createTransport(options, async (req) => {
            captured.push(typeof req.body === "string" ? req.body : new TextDecoder().decode(req.body));
            return { statusCode: 200 };
          }),
      }
    : {});

  // Made-up personal data, all of which must be removed.
  const fake = {
    email: "test.person@example.com",
    question: "How do I report my manager for harassment?",
    file: "Q3 layoffs (draft).pdf",
  };
  Sentry.setUser({ id: "00000000-0000-4000-8000-000000000001", email: fake.email, ip_address: "203.0.113.7" });

  console.log("\nInput (made up):");
  console.log(`  error message: upload "${fake.file}" by ${fake.email} failed`);
  console.log(`  extra fields:  jobId, errorCode, question="${fake.question}"`);
  console.log(`  user:          id, email=${fake.email}, ip=203.0.113.7\n`);
  console.log("Log line written to the console:");

  const eventId = logger.error(
    "alert.test",
    new Error(`upload "${fake.file}" by ${fake.email} failed`),
    { jobId: "00000000-0000-4000-8000-0000000000aa", errorCode: "alert_test", question: fake.question } as never,
  );
  await flushSentry();

  if (dryRun) {
    const event = JSON.parse(captured[0].trim().split("\n")[2]);
    console.log("\nSENTRY_DSN is not set, so nothing was sent. This is what Sentry would receive:");
    console.log(
      JSON.stringify(
        {
          message: event.exception?.values?.[0]?.value,
          type: event.exception?.values?.[0]?.type,
          user: event.user,
          tags: event.tags,
          extra: event.extra,
          request: event.request ?? "(none)",
          server_name: event.server_name ?? "(none)",
          stackFrames: event.exception?.values?.[0]?.stacktrace?.frames?.length,
        },
        null,
        2,
      ),
    );
    const leaked = [fake.email, "203.0.113.7", "harassment", "layoffs"].filter((s) => captured[0].includes(s));
    console.log(leaked.length ? `\nLEAK FOUND: ${leaked.join(", ")}` : "\nCheck passed: no personal data in the event.");
    process.exitCode = leaked.length ? 1 : 0;
  } else {
    console.log(`\nSent to Sentry (${env.APP_ENV}). Event id: ${eventId}`);
    console.log("Look it up under Issues in your Sentry project.");
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
