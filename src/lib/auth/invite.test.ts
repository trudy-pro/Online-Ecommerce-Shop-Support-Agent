import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = { inviteUserByEmail: vi.fn(), generateLink: vi.fn(), updateUserById: vi.fn() };
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ auth: { admin: auth } }) }));
vi.mock("@/lib/env", () => ({ getServerEnv: vi.fn() }));

import { getServerEnv } from "@/lib/env";
import { inviteLink, inviteUser } from "./invite";

const USER = { id: "7d3e6f1a-2222-4333-8444-955566667777" };

beforeEach(() => {
  vi.clearAllMocks();
  auth.inviteUserByEmail.mockResolvedValue({ data: { user: USER }, error: null });
  auth.generateLink.mockResolvedValue({ data: { user: USER, properties: { hashed_token: "made-up-hash" } }, error: null });
  auth.updateUserById.mockResolvedValue({ error: null });
});

describe("inviteUser", () => {
  it("by default, Supabase sends the invite email and no link is returned", async () => {
    vi.mocked(getServerEnv).mockReturnValue({ INVITE_DELIVERY: "email" } as never);
    expect(await inviteUser("new.staff@example.com", false)).toEqual({ ok: true, userId: USER.id });
    expect(auth.inviteUserByEmail).toHaveBeenCalledWith("new.staff@example.com");
    expect(auth.generateLink).not.toHaveBeenCalled();
  });

  it("in link mode, sends no email and returns a one-time link on the app's own address", async () => {
    vi.mocked(getServerEnv).mockReturnValue({ INVITE_DELIVERY: "link", APP_URL: "https://support-demo.example.com" } as never);
    const result = await inviteUser("new.staff@example.com", true);
    expect(result).toEqual({
      ok: true,
      userId: USER.id,
      link: "https://support-demo.example.com/auth/confirm?token_hash=made-up-hash&type=invite",
    });
    expect(auth.inviteUserByEmail).not.toHaveBeenCalled();
    expect(auth.generateLink).toHaveBeenCalledWith({ type: "invite", email: "new.staff@example.com" });
    expect(auth.updateUserById).toHaveBeenCalledWith(USER.id, { app_metadata: { role: "admin" } });
  });

  it("in link mode, an existing account is reported, not re-invited", async () => {
    vi.mocked(getServerEnv).mockReturnValue({ INVITE_DELIVERY: "link", APP_URL: "https://support-demo.example.com" } as never);
    auth.generateLink.mockResolvedValue({ data: { user: null, properties: null }, error: { code: "email_exists", status: 422 } });
    expect(await inviteUser("sam.lee@example.com", false)).toEqual({ ok: false, reason: "already_registered", errorCode: "email_exists" });
  });

  it("builds the same link as the invite email template", () => {
    expect(inviteLink("http://localhost:3000", "a+b/c")).toBe("http://localhost:3000/auth/confirm?token_hash=a%2Bb%2Fc&type=invite");
  });
});
