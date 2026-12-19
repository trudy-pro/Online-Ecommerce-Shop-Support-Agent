import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ getServerEnv: vi.fn() }));
vi.mock("@/lib/ingest/sweeper", () => ({ sweepUploads: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: vi.fn(() => ({})) }));

import { getServerEnv } from "@/lib/env";
import { sweepUploads } from "@/lib/ingest/sweeper";
import { GET } from "./route";

const SECRET = "made-up-cron-secret-0123456789abcdef";
const call = (authorization?: string) =>
  GET(new Request("http://localhost/api/internal/cleanup-uploads", { headers: authorization ? { authorization } : {} }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(process.stdout, "write").mockReturnValue(true);
  vi.mocked(getServerEnv).mockReturnValue({ CRON_SECRET: SECRET } as never);
  vi.mocked(sweepUploads).mockResolvedValue({ kept: 1, deleted: 2, staleJobs: 0 });
});

describe("GET /api/internal/cleanup-uploads", () => {
  it("runs the sweep for Vercel Cron's secret and returns counts", async () => {
    const res = await call(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ kept: 1, deleted: 2, staleJobs: 0 });
  });

  it.each([undefined, "Bearer wrong", `Basic ${SECRET}`, `Bearer ${SECRET}x`, "Bearer "])("refuses %s without doing any work", async (auth) => {
    expect((await call(auth)).status).toBe(401);
    expect(sweepUploads).not.toHaveBeenCalled();
  });

  it("refuses everything when no secret is configured (e.g. locally)", async () => {
    vi.mocked(getServerEnv).mockReturnValue({ CRON_SECRET: undefined } as never);
    expect((await call("Bearer ")).status).toBe(401);
    expect((await call("Bearer undefined")).status).toBe(401);
    expect(sweepUploads).not.toHaveBeenCalled();
  });
});
