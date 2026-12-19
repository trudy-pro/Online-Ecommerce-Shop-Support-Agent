import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_UPLOAD_BYTES } from "@/config/assistant";

vi.mock("@/lib/auth/session", () => ({ requireApiAdmin: vi.fn() }));
vi.mock("@/lib/env", () => ({ getServerEnv: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  checkRateLimit: vi.fn(),
}));

import { ApiAuthError } from "@/lib/auth/errors";
import { requireApiAdmin } from "@/lib/auth/session";
import { getServerEnv } from "@/lib/env";
import { checkRateLimit } from "@/lib/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { POST } from "./route";

const ADMIN = { id: "0b7c2d4e-1111-4222-8333-944455556666", email: "admin@example.com", isAdmin: true };
const createSignedUploadUrl = vi.fn();

const post = (body: unknown, contentType = "application/json") =>
  POST(new Request("http://localhost/api/upload/sign", { method: "POST", headers: { "content-type": contentType }, body: JSON.stringify(body) }));

beforeEach(() => {
  vi.spyOn(process.stdout, "write").mockReturnValue(true);
  vi.spyOn(process.stderr, "write").mockReturnValue(true);
  vi.mocked(requireApiAdmin).mockResolvedValue(ADMIN);
  vi.mocked(getServerEnv).mockReturnValue({ AI_MODE: "vertex" } as never);
  vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true });
  createSignedUploadUrl.mockResolvedValue({ data: { signedUrl: "http://127.0.0.1:54321/made-up-signed-url" }, error: null });
  vi.mocked(createSupabaseAdminClient).mockReturnValue({ storage: { from: () => ({ createSignedUploadUrl }) } } as never);
});

describe("POST /api/upload/sign", () => {
  it.each([401, 403] as const)("answers %i when not signed in / not an admin, and signs nothing", async (status) => {
    vi.mocked(requireApiAdmin).mockRejectedValue(new ApiAuthError(status));
    expect((await post({ fileName: "a.pdf", size: 10 })).status).toBe(status);
    expect(createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it("exactly 10 MB is accepted, with a random storage path keeping only the extension", async () => {
    const res = await post({ fileName: "Delivery Policy.PDF", size: MAX_UPLOAD_BYTES });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.path).toMatch(/^[0-9a-f-]{36}\.pdf$/);
    expect(body.signedUrl).toContain("made-up-signed-url");
    expect(createSignedUploadUrl).toHaveBeenCalledWith(body.path);
  });

  it("10 MB + 1 byte is refused with 413", async () => {
    const res = await post({ fileName: "big.pdf", size: MAX_UPLOAD_BYTES + 1 });
    expect(res.status).toBe(413);
    expect((await res.json()).error).toBe("file_too_large");
    expect(createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it("an empty file is refused with 400", async () => {
    expect((await post({ fileName: "empty.txt", size: 0 })).status).toBe(400);
  });

  it.each(["virus.exe", "old.doc", "sheet.xlsx", "noext"])("refuses %s with 415", async (fileName) => {
    const res = await post({ fileName, size: 100 });
    expect(res.status).toBe(415);
    expect((await res.json()).error).toBe("wrong_type");
  });

  it("refuses anything but JSON", async () => {
    expect((await post({ fileName: "a.pdf", size: 1 }, "text/plain")).status).toBe(415);
  });

  it("in Gemini API key mode, refuses until the file is confirmed as made up", async () => {
    vi.mocked(getServerEnv).mockReturnValue({ AI_MODE: "gemini-api-key" } as never);
    const refused = await post({ fileName: "a.pdf", size: 10 });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toBe("not_made_up");
    expect((await post({ fileName: "a.pdf", size: 10, madeUp: true })).status).toBe(200);
  });

  it("over the upload limit: 429 with Retry-After, before any storage work", async () => {
    vi.mocked(checkRateLimit).mockResolvedValue({ allowed: false, retryAfterSeconds: 1800 });
    const res = await post({ fileName: "a.pdf", size: 10 });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("1800");
    expect((await res.json()).message).toBe("You've uploaded a lot of files in a short time. Please try again in 30 minutes.");
    expect(createSignedUploadUrl).not.toHaveBeenCalled();
    expect(checkRateLimit).toHaveBeenCalledWith(expect.anything(), "upload");
  });

  it("a refused file type isn't counted against the upload limit", async () => {
    await post({ fileName: "virus.exe", size: 10 });
    expect(checkRateLimit).not.toHaveBeenCalled();
  });

  it("never logs the file name", async () => {
    await post({ fileName: "Private Customer List.pdf", size: 10 });
    const out = vi.mocked(process.stdout.write).mock.calls.map((c) => String(c[0])).join("");
    expect(out).toContain("upload.signed");
    expect(out).not.toContain("Private");
  });
});
