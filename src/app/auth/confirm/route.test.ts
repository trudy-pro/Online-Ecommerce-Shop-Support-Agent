import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyOtp = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn(async () => ({ auth: { verifyOtp } })) }));

import { NextRequest } from "next/server";
import { GET } from "./route";

const TOKEN = "made-up-token-hash-0123456789";
const call = (query: string) => GET(new NextRequest(`http://localhost:3000/auth/confirm?${query}`));
const location = (res: Response) => new URL(res.headers.get("location")!).pathname;
let written = "";

beforeEach(() => {
  vi.clearAllMocks();
  written = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => ((written += String(chunk)), true));
  verifyOtp.mockResolvedValue({ data: { user: { id: "6f1c2d3e-4b5a-4c6d-8e7f-0a1b2c3d4e5f" } }, error: null });
});

describe("GET /auth/confirm", () => {
  it.each(["invite", "recovery"] as const)("a valid %s link signs the person in and asks for a password", async (type) => {
    const res = await call(`token_hash=${TOKEN}&type=${type}`);
    expect(verifyOtp).toHaveBeenCalledWith({ type, token_hash: TOKEN });
    expect(location(res)).toBe("/account/password");
    expect(written).toContain(type === "invite" ? "auth.invite_accepted" : "auth.reset_link_used");
  });

  it.each(["signup", "magiclink", "email_change", "email", "", "Recovery"])("refuses link type %j without checking the token", async (type) => {
    expect(location(await call(`token_hash=${TOKEN}&type=${type}`))).toBe("/auth/invalid-link");
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it("refuses a link without a token", async () => {
    expect(location(await call("type=recovery"))).toBe("/auth/invalid-link");
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it("a used or expired reset link goes to the invalid-link page, and the token isn't logged", async () => {
    verifyOtp.mockResolvedValue({ data: { user: null }, error: { code: "otp_expired" } });
    expect(location(await call(`token_hash=${TOKEN}&type=recovery`))).toBe("/auth/invalid-link");
    expect(written).toContain("auth.reset_link_invalid");
    expect(written).toContain("otp_expired");
    expect(written).not.toContain(TOKEN);
  });
});
