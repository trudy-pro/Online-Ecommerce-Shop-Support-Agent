import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/session", () => ({ requireApiAdmin: vi.fn() }));
vi.mock("@/lib/auth/invite", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/invite")>()),
  inviteUser: vi.fn(),
}));

import { ApiAuthError } from "@/lib/auth/errors";
import { inviteUser } from "@/lib/auth/invite";
import { requireApiAdmin } from "@/lib/auth/session";
import { POST } from "./route";

const ADMIN = { id: "0b7c2d4e-1111-4222-8333-944455556666", email: "admin@example.com", isAdmin: true };

function post(body: unknown, contentType = "application/json") {
  return POST(
    new Request("http://localhost/api/admin/invite", {
      method: "POST",
      headers: { "content-type": contentType },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

/** Everything the route wrote to the logs during the test. */
function logged() {
  const out = vi.mocked(process.stdout.write).mock.calls.map((c) => String(c[0]));
  const err = vi.mocked(process.stderr.write).mock.calls.map((c) => String(c[0]));
  return [...out, ...err].join("");
}

beforeEach(() => {
  vi.spyOn(process.stdout, "write").mockReturnValue(true);
  vi.spyOn(process.stderr, "write").mockReturnValue(true);
  vi.mocked(requireApiAdmin).mockResolvedValue(ADMIN);
  vi.mocked(inviteUser).mockResolvedValue({ ok: true, userId: "7d3e6f1a-2222-4333-8444-955566667777" });
});

describe("POST /api/admin/invite", () => {
  it("answers 401 when not signed in, and invites no one", async () => {
    vi.mocked(requireApiAdmin).mockRejectedValue(new ApiAuthError(401));
    const res = await post({ email: "new.staff@example.com" });
    expect(res.status).toBe(401);
    expect(inviteUser).not.toHaveBeenCalled();
  });

  it("answers 403 to a signed-in non-admin, and invites no one", async () => {
    vi.mocked(requireApiAdmin).mockRejectedValue(new ApiAuthError(403));
    const res = await post({ email: "new.staff@example.com", admin: true });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "forbidden" });
    expect(inviteUser).not.toHaveBeenCalled();
  });

  it("invites staff by default, with the email trimmed and lower-cased", async () => {
    const res = await post({ email: "  New.Staff@Example.com " });
    expect(res.status).toBe(201);
    expect(inviteUser).toHaveBeenCalledWith("new.staff@example.com", false);
  });

  it("invites an admin when asked", async () => {
    await post({ email: "new.admin@example.com", admin: true });
    expect(inviteUser).toHaveBeenCalledWith("new.admin@example.com", true);
  });

  it.each([[{}], [{ email: "not-an-email" }], [{ email: "a@example.com", admin: "yes" }], ["{bad json"]])(
    "answers 400 to an invalid request (%j)",
    async (body) => {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(inviteUser).not.toHaveBeenCalled();
    },
  );

  it("refuses anything but JSON (a form on another site can't send JSON)", async () => {
    const res = await post("email=new.staff%40example.com", "application/x-www-form-urlencoded");
    expect(res.status).toBe(415);
    expect(inviteUser).not.toHaveBeenCalled();
  });

  it("answers 409 when the email already has an account", async () => {
    vi.mocked(inviteUser).mockResolvedValue({ ok: false, reason: "already_registered", errorCode: "email_exists" });
    const res = await post({ email: "taken@example.com" });
    expect(res.status).toBe(409);
  });

  it("never writes the email address to the logs", async () => {
    await post({ email: "private.person@example.com" });
    vi.mocked(inviteUser).mockResolvedValue({ ok: false, reason: "failed", errorCode: "unexpected_failure" });
    await post({ email: "private.person@example.com" });
    expect(logged()).toContain("admin.invited");
    expect(logged()).toContain("admin.invite_failed");
    expect(logged()).not.toContain("private.person");
  });

  it("in link mode, returns the one-time link once, uncached, and never logs it", async () => {
    vi.mocked(inviteUser).mockResolvedValue({
      ok: true,
      userId: "7d3e6f1a-2222-4333-8444-955566667777",
      link: "https://support-demo.example.com/auth/confirm?token_hash=made-up-hash&type=invite",
    });
    const res = await post({ email: "new.staff@example.com" });
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await res.json()).link).toContain("token_hash=made-up-hash");
    expect(logged()).not.toContain("made-up-hash");
    expect(logged()).not.toContain("new.staff");
  });
});
