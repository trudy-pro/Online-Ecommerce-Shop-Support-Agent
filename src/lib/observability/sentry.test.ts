import * as Sentry from "@sentry/nextjs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { logger } from "./logger";
import { flushSentry, initSentry, isSentryEnabled } from "./sentry";

/**
 * Runs the real Sentry SDK with a transport that records envelopes instead of
 * sending them, so the test sees exactly what would leave the server.
 */
function recordingTransport() {
  const sent: string[] = [];
  const transport = (options: Parameters<typeof Sentry.createTransport>[0]) =>
    Sentry.createTransport(options, async (request) => {
      sent.push(typeof request.body === "string" ? request.body : new TextDecoder().decode(request.body));
      return { statusCode: 200 };
    });
  return { sent, transport };
}

const FAKE_DSN = "https://public@o0.ingest.de.sentry.io/0";
const JOB_ID = "3f2b8c1e-9d4a-4b6f-8e2d-7c1a5b9e0f34";

afterEach(async () => {
  await Sentry.close();
  vi.unstubAllEnvs();
});

/** Item types in an envelope: header line, then item header and payload pairs. */
function itemTypes(envelope: string): string[] {
  const lines = envelope.trim().split("\n").slice(1);
  return lines.filter((_, i) => i % 2 === 0).map((line) => JSON.parse(line).type);
}

describe("initSentry", () => {
  it("stays off without a DSN (allowed locally)", () => {
    expect(initSentry({ APP_ENV: "local", SENTRY_DSN: undefined })).toBe(false);
    expect(isSentryEnabled()).toBe(false);
    expect(Sentry.getClient()).toBeUndefined();
  });

  it("turns off session tracking, whose messages skip the scrubber", () => {
    const { transport } = recordingTransport();
    initSentry({ APP_ENV: "prod", SENTRY_DSN: FAKE_DSN }, { transport });
    expect(Sentry.getClient()!.getIntegrationByName("ProcessSession")).toBeUndefined();
    expect(Sentry.getClient()!.getOptions().sendClientReports).toBe(false);
  });

  it("turns on with a DSN and collects no personal data automatically", () => {
    const { transport } = recordingTransport();
    expect(initSentry({ APP_ENV: "prod", SENTRY_DSN: FAKE_DSN }, { transport })).toBe(true);
    expect(isSentryEnabled()).toBe(true);
    const options = Sentry.getClient()!.getOptions();
    expect(options.environment).toBe("prod");
    expect(options.tracesSampleRate).toBe(0);
    expect(options.dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
      frameContextLines: 0,
      genAI: { inputs: false, outputs: false },
    });
  });

  // GitHub Actions sets GITHUB_SHA and other variables that change what the
  // SDK sends (on CI it added session messages that skip the scrubber), so the
  // check runs both with and without them.
  it.each([
    ["a plain environment", {}],
    ["a CI environment", { CI: "true", GITHUB_ACTIONS: "true", GITHUB_SHA: "0123456789abcdef0123456789abcdef01234567" }],
  ])("sends an alert with personal data removed, end to end, in %s", async (_name, ciEnv: Record<string, string>) => {
    for (const [key, value] of Object.entries(ciEnv)) vi.stubEnv(key, value);
    const { sent, transport } = recordingTransport();
    initSentry({ APP_ENV: "test", SENTRY_DSN: FAKE_DSN }, { transport });

    Sentry.setUser({ id: "0b7c2d4e-1111-4222-8333-944455556666", email: "jane@example.com", ip_address: "203.0.113.42" });
    logger.error("ingest.failed", new Error('upload "Q3 layoffs.pdf" by jane@example.com failed'), {
      jobId: JOB_ID,
      errorCode: "parse_failed",
      question: "how do I report my manager",
    } as never);
    await flushSentry();

    // Exactly one envelope, holding only the error event: no sessions, client
    // reports or anything else that bypasses the scrubber.
    expect(sent).toHaveLength(1);
    expect(itemTypes(sent[0])).toEqual(["event"]);
    // The envelope is real SDK output: header, item header, event JSON.
    const event = JSON.parse(sent[0].trim().split("\n")[2]);
    expect(event.user).toEqual({ id: "0b7c2d4e-1111-4222-8333-944455556666" });
    expect(event.request).toBeUndefined();
    expect(event.server_name).toBeUndefined();
    expect(event.exception.values[0].value).toBe('upload "[redacted]" by [email] failed');
    const envelope = sent[0];
    expect(envelope).toContain("ingest.failed");
    expect(envelope).toContain("parse_failed");
    expect(envelope).toContain(JOB_ID);
    expect(envelope).toContain("0b7c2d4e-1111-4222-8333-944455556666");
    for (const leak of ["jane@example.com", "203.0.113.42", "layoffs", "manager"]) {
      expect(envelope).not.toContain(leak);
    }
  });
});
