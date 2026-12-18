import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(() => "event-id-1") }));
vi.mock("./sentry", () => ({ isSentryEnabled: vi.fn(() => false) }));

import * as Sentry from "@sentry/nextjs";
import { logger } from "./logger";
import { isSentryEnabled } from "./sentry";

const JOB_ID = "3f2b8c1e-9d4a-4b6f-8e2d-7c1a5b9e0f34";

let out: string[];
beforeEach(() => {
  out = [];
  const capture = (s: string | Uint8Array) => {
    out.push(String(s).trimEnd());
    return true;
  };
  vi.spyOn(process.stdout, "write").mockImplementation(capture as never);
  vi.spyOn(process.stderr, "write").mockImplementation(capture as never);
  vi.mocked(isSentryEnabled).mockReturnValue(false);
  vi.mocked(Sentry.captureException).mockClear();
});
afterEach(() => vi.restoreAllMocks());

const lastLine = () => JSON.parse(out.at(-1)!);

describe("logger", () => {
  it("writes one JSON line Cloud Logging understands", () => {
    logger.info("ingest.done", { jobId: JOB_ID, chunkCount: 42, durationMs: 1234.5 });
    expect(lastLine()).toMatchObject({
      severity: "INFO",
      message: "ingest.done",
      jobId: JOB_ID,
      chunkCount: 42,
      durationMs: 1234.5,
    });
  });

  it("drops fields that are not allowlisted, reporting their names only", () => {
    // Cast: the type already forbids these; this checks the runtime guard too.
    logger.info("chat.asked", {
      userId: "0b7c2d4e-1111-4222-8333-944455556666",
      question: "how do I report my manager?",
      email: "jane@example.com",
      fileName: "Q3 layoffs.pdf",
    } as never);
    const entry = lastLine();
    expect(entry.droppedFields).toEqual(["question", "email", "fileName"]);
    expect(out.at(-1)).not.toMatch(/manager|jane@|layoffs/);
  });

  it("drops allowlisted fields with free text in them", () => {
    logger.warn("ingest.slow", {
      jobId: "jane@example.com",
      errorCode: "could not parse Q3 layoffs.pdf",
      chunkCount: -1,
    });
    const entry = lastLine();
    expect(entry).not.toHaveProperty("jobId");
    expect(entry).not.toHaveProperty("errorCode");
    expect(entry.droppedFields).toEqual(["jobId", "errorCode", "chunkCount"]);
    expect(out.at(-1)).not.toMatch(/jane@|layoffs/);
  });

  it("refuses free text as the event name", () => {
    logger.info("user jane@example.com asked about salaries");
    expect(lastLine().message).toBe("invalid-event-name");
  });

  it("logs the error type but never the error message", () => {
    logger.error("chat.failed", new TypeError("cannot answer 'my salary question'"), {
      errorCode: "answer_failed",
    });
    const entry = lastLine();
    expect(entry).toMatchObject({ severity: "ERROR", errorType: "TypeError", errorCode: "answer_failed" });
    expect(out.at(-1)).not.toContain("salary");
  });

  it("does not call Sentry when it is not set up (no DSN)", () => {
    expect(logger.error("chat.failed", new Error("x"))).toBeUndefined();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it("sends errors to Sentry with tags and allowlisted fields only", () => {
    vi.mocked(isSentryEnabled).mockReturnValue(true);
    const err = new Error("boom");
    const id = logger.error("ingest.failed", err, {
      jobId: JOB_ID,
      errorCode: "embed_timeout",
      question: "secret",
    } as never);
    expect(id).toBe("event-id-1");
    expect(Sentry.captureException).toHaveBeenCalledWith(err, {
      tags: { event: "ingest.failed", errorCode: "embed_timeout" },
      extra: { jobId: JOB_ID, errorCode: "embed_timeout" },
    });
  });
});
