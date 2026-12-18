import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./logger", () => ({ logger: { error: vi.fn(() => "evt-123") } }));

import { logger } from "./logger";
import { withRoute } from "./with-route";

beforeEach(() => vi.mocked(logger.error).mockClear());

describe("withRoute", () => {
  it("passes successful responses through untouched", async () => {
    const handler = withRoute("/api/ping", async () => Response.json({ ok: true }, { status: 201 }));
    const res = await handler();
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("turns an error into a generic 500 and alerts with the route only", async () => {
    const error = new Error('no answer for "my salary question"');
    const handler = withRoute("/api/chat", async (_req: Request) => {
      throw error;
    });
    const res = await handler(new Request("http://x.test/api/chat?q=secret"));

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body).toEqual({
      error: "internal_error",
      message: "Something went wrong. Please try again.",
      ref: "evt-123",
    });
    expect(JSON.stringify(body)).not.toContain("salary");
    expect(logger.error).toHaveBeenCalledWith("route.failed", error, {
      routePath: "/api/chat",
      httpStatus: 500,
    });
  });

  it("omits the reference when Sentry is off", async () => {
    vi.mocked(logger.error).mockReturnValueOnce(undefined);
    const res = await withRoute("/api/x", async () => {
      throw new Error("x");
    })();
    expect(await res.json()).not.toHaveProperty("ref");
  });
});
