import { describe, expect, it } from "vitest";
import { confirmLink, isConfirmLinkType } from "./links";

describe("confirmLink", () => {
  it.each(["invite", "recovery"] as const)("builds a %s link to /auth/confirm, token encoded", (type) => {
    expect(confirmLink("https://support-demo.example.com", "a+b/c", type)).toBe(
      `https://support-demo.example.com/auth/confirm?token_hash=a%2Bb%2Fc&type=${type}`,
    );
  });

  it("ignores any path on the app address", () => {
    expect(confirmLink("http://localhost:3000/somewhere", "t", "recovery")).toBe("http://localhost:3000/auth/confirm?token_hash=t&type=recovery");
  });
});

describe("isConfirmLinkType", () => {
  it("accepts only invites and password resets", () => {
    expect(isConfirmLinkType("invite")).toBe(true);
    expect(isConfirmLinkType("recovery")).toBe(true);
    for (const other of [null, "", "signup", "magiclink", "email_change", "email", "Recovery"]) expect(isConfirmLinkType(other)).toBe(false);
  });
});
