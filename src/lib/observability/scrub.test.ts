import type { ErrorEvent } from "@sentry/nextjs";
import { describe, expect, it } from "vitest";
import { scrubBreadcrumb, scrubEvent } from "./scrub";

const JOB_ID = "3f2b8c1e-9d4a-4b6f-8e2d-7c1a5b9e0f34";
const USER_ID = "0b7c2d4e-1111-4222-8333-944455556666";

// An event carrying every kind of personal data Sentry could pick up.
const leakyEvent: ErrorEvent = {
  type: undefined,
  event_id: "abc",
  message: "Failed for jane.doe@example.com",
  user: { id: USER_ID, email: "jane.doe@example.com", ip_address: "203.0.113.42", username: "jane" },
  request: {
    method: "POST",
    url: "https://app.test/api/chat?q=how+do+I+report+harassment",
    query_string: "q=how+do+I+report+harassment",
    cookies: { "sb-access-token": "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig" },
    headers: { authorization: "Bearer secret-token", cookie: "a=b" },
    data: { question: "How do I report harassment by my manager?" },
  },
  exception: {
    values: [
      {
        type: "PostgresError",
        value: 'Key (file_name)=(Q3 layoffs.pdf) already exists for "jane.doe@example.com"',
        stacktrace: {
          frames: [
            {
              filename: "src/lib/chat.ts",
              lineno: 10,
              vars: { question: "my salary is too low" },
              context_line: 'throw new Error("salary for jane@example.com")',
              pre_context: ["// salary"],
              post_context: ["// salary"],
            },
          ],
        },
      },
    ],
  },
  extra: { jobId: JOB_ID, question: "my salary is too low", fileName: "Q3 layoffs.pdf" },
  tags: { event: "chat.failed", note: "user jane.doe@example.com" },
  server_name: "janes-macbook.local",
  contexts: {
    runtime: { name: "node", version: "v24" },
    response: { status_code: 500, data: "body" } as never,
    culture: { locale: "de-CH", timezone: "Europe/Zurich" },
    device: { arch: "arm64" },
  },
  breadcrumbs: [
    { category: "console", message: "question: my salary is too low" },
    { category: "http", data: { url: "https://x.test/api?email=jane@example.com", method: "GET", status_code: 200, body: "x" } },
  ],
};

describe("scrubEvent", () => {
  const clean = scrubEvent(leakyEvent);
  const json = JSON.stringify(clean);

  it.each([
    "jane.doe@example.com",
    "jane@example.com",
    "203.0.113.42",
    "harassment",
    "salary",
    "layoffs",
    "secret-token",
    "eyJhbGci",
    "sb-access-token",
    "janes-macbook",
    "de-CH",
  ])("leaves no trace of %s", (leak) => {
    expect(json).not.toContain(leak);
  });

  it("keeps only the user id", () => {
    expect(clean.user).toEqual({ id: USER_ID });
  });

  it("keeps request method and path only", () => {
    expect(clean.request).toEqual({ method: "POST", url: "https://app.test/api/chat" });
  });

  it("keeps the error type, a redacted message and the stack trace without variables", () => {
    const ex = clean.exception!.values![0];
    expect(ex.type).toBe("PostgresError");
    expect(ex.value).toBe('Key (file_name)=([redacted]) already exists for "[redacted]"');
    expect(ex.stacktrace!.frames![0]).toEqual({ filename: "src/lib/chat.ts", lineno: 10 });
  });

  it("keeps allowlisted extra fields only", () => {
    expect(clean.extra).toEqual({ jobId: JOB_ID });
  });

  it("keeps runtime context but drops the response, device, locale and hostname", () => {
    expect(clean.server_name).toBeUndefined();
    expect(clean.contexts).toEqual({ runtime: { name: "node", version: "v24" } });
  });

  it("drops console breadcrumbs and cleans HTTP ones", () => {
    expect(clean.breadcrumbs).toEqual([
      { category: "http", data: { url: "https://x.test/api", method: "GET", status_code: 200 } },
    ]);
  });

  it("does not change the original event", () => {
    expect(leakyEvent.user?.email).toBe("jane.doe@example.com");
  });
});

describe("scrubBreadcrumb", () => {
  it("drops console output", () => {
    expect(scrubBreadcrumb({ category: "console", message: "anything" })).toBeNull();
  });

  it("redacts the message of other breadcrumbs", () => {
    expect(scrubBreadcrumb({ category: "auth", message: "login jane@example.com" })).toEqual({
      category: "auth",
      message: "login [email]",
    });
  });
});
