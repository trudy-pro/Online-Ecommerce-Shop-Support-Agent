import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/session", () => ({ requireApiAdmin: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

import { ApiAuthError } from "@/lib/auth/errors";
import { requireApiAdmin } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { POST } from "./route";

const ADMIN = { id: "0b7c2d4e-1111-4222-8333-944455556666", email: "admin@example.com", isAdmin: true };
const rpc = vi.fn();

const post = (body: unknown, contentType = "application/json") =>
  POST(
    new Request("http://localhost/api/admin/documents/delete", {
      method: "POST",
      headers: { "content-type": contentType },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
const logged = () =>
  [...vi.mocked(process.stdout.write).mock.calls, ...vi.mocked(process.stderr.write).mock.calls].map((c) => String(c[0])).join("");

beforeEach(() => {
  vi.spyOn(process.stdout, "write").mockReturnValue(true);
  vi.spyOn(process.stderr, "write").mockReturnValue(true);
  vi.mocked(requireApiAdmin).mockResolvedValue(ADMIN);
  rpc.mockResolvedValue({ data: 3, error: null });
  vi.mocked(createSupabaseServerClient).mockResolvedValue({ rpc } as never);
});

describe("POST /api/admin/documents/delete", () => {
  it("deletes the file with the admin's own session and says how many parts went", async () => {
    const res = await post({ fileName: "made-up-returns.pdf" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: 3 });
    expect(rpc).toHaveBeenCalledWith("delete_document", { p_file_name: "made-up-returns.pdf" });
  });

  it.each([401, 403] as const)("answers %i to non-admins and deletes nothing", async (status) => {
    vi.mocked(requireApiAdmin).mockRejectedValue(new ApiAuthError(status));
    expect((await post({ fileName: "made-up-returns.pdf" })).status).toBe(status);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("answers 403 if the database refuses (admin role removed a moment ago)", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "not_admin" } });
    expect((await post({ fileName: "made-up-returns.pdf" })).status).toBe(403);
  });

  it("answers 404 when the file no longer exists", async () => {
    rpc.mockResolvedValue({ data: 0, error: null });
    const res = await post({ fileName: "gone.pdf" });
    expect(res.status).toBe(404);
    expect((await res.json()).message).toBe("This document no longer exists. Refresh the page.");
  });

  it.each([[{}], [{ fileName: "" }], [{ fileName: "x".repeat(201) }], [{ fileName: 42 }], ["{bad json"]])(
    "answers 400 to an invalid request (%j)",
    async (body) => {
      expect((await post(body)).status).toBe(400);
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  it("refuses anything but JSON (a form on another site can't send JSON)", async () => {
    expect((await post("fileName=a.pdf", "application/x-www-form-urlencoded")).status).toBe(415);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("a database failure is a generic 500 that never shows the file name", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "08006", message: "made-up failure for Private Name.pdf" } });
    const res = await post({ fileName: "Private Name.pdf" });
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("Private");
    expect(logged()).not.toContain("Private");
  });

  it("logs ids and counts, never the file name", async () => {
    await post({ fileName: "Private Name.pdf" });
    expect(logged()).toContain("documents.deleted");
    expect(logged()).not.toContain("Private");
  });
});
