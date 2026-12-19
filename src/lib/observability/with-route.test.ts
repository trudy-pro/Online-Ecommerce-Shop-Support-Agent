import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./logger", () => ({ logger: { error: vi.fn(() => "evt-123"), info: vi.fn() } }));

import { notFound, redirect } from "next/navigation";
import { ApiAuthError } from "@/lib/auth/errors";
import { logger } from "./logger";
import { withRoute } from "./with-route";

beforeEach(() => {
  vi.mocked(logger.error).mockClear();
  vi.mocked(logger.info).mockClear();
});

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

  it.each([
    [401, "unauthorized", "Please sign in."],
    [403, "forbidden", "You don't have access to this."],
  ] as const)("turns a failed sign-in check into %i without an alert", async (status, code, message) => {
    const res = await withRoute("/api/admin/invite", async () => {
      throw new ApiAuthError(status);
    })();
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: code, message });
    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith("route.denied", { routePath: "/api/admin/invite", httpStatus: status });
  });

  it("passes Next.js control-flow signals back to Next instead of reporting them", async () => {
    const redirecting = withRoute("/auth/confirm", async () => redirect("/login"));
    await expect(redirecting()).rejects.toMatchObject({ digest: expect.stringContaining("NEXT_REDIRECT") });
    const missing = withRoute("/api/x", async () => notFound());
    await expect(missing()).rejects.toMatchObject({ digest: expect.stringContaining("404") });
    expect(logger.error).not.toHaveBeenCalled();
  });
});
