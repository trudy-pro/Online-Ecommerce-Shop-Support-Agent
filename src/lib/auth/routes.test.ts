import { describe, expect, it } from "vitest";
import { hasSessionCookie, isAdminPath, isApiPath, isPublicPath } from "./routes";

describe("isPublicPath", () => {
  it("lets anyone open the sign-in and invite pages", () => {
    for (const path of ["/login", "/auth/confirm", "/auth/invalid-link", "/api/internal/cleanup-uploads"]) expect(isPublicPath(path)).toBe(true);
  });

  it("keeps everything else behind sign-in", () => {
    for (const path of ["/", "/admin/users", "/account/password", "/api/admin/invite", "/login/x", "/auth", "/LOGIN"]) {
      expect(isPublicPath(path)).toBe(false);
    }
  });
});

describe("isApiPath", () => {
  it("matches /api and below only", () => {
    expect(isApiPath("/api")).toBe(true);
    expect(isApiPath("/api/admin/invite")).toBe(true);
    expect(isApiPath("/apis")).toBe(false);
    expect(isApiPath("/admin/api")).toBe(false);
  });
});

describe("hasSessionCookie", () => {
  it("recognises Supabase session cookies, including split ones", () => {
    expect(hasSessionCookie(["sb-127-auth-token"])).toBe(true);
    expect(hasSessionCookie(["other", "sb-abc-auth-token.0"])).toBe(true);
    expect(hasSessionCookie(["sb-abc-auth-token-code-verifier", "theme"])).toBe(false);
    expect(hasSessionCookie([])).toBe(false);
  });
});

describe("isAdminPath", () => {
  it("matches /admin and below only", () => {
    expect(isAdminPath("/admin")).toBe(true);
    expect(isAdminPath("/admin/users")).toBe(true);
    expect(isAdminPath("/administrator")).toBe(false);
    expect(isAdminPath("/api/admin/invite")).toBe(false);
  });
});
