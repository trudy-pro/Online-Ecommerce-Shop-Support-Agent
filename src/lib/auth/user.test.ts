import { describe, expect, it } from "vitest";
import { isAdminUser, toAppUser } from "./user";

describe("isAdminUser", () => {
  it("is true only for app_metadata.role = admin", () => {
    expect(isAdminUser({ app_metadata: { role: "admin" } })).toBe(true);
    expect(isAdminUser({ app_metadata: {} })).toBe(false);
    expect(isAdminUser({ app_metadata: { role: "staff" } })).toBe(false);
    expect(isAdminUser({ app_metadata: { role: null } })).toBe(false);
    expect(isAdminUser({ app_metadata: { role: "Admin" } })).toBe(false);
  });

  it("ignores user_metadata, which users can edit themselves", () => {
    const user = { app_metadata: {}, user_metadata: { role: "admin" } };
    expect(isAdminUser(user)).toBe(false);
  });
});

describe("toAppUser", () => {
  it("keeps only id, email and the admin flag", () => {
    const user = { id: "u1", email: "staff@example.com", app_metadata: { role: "admin", provider: "email" } };
    expect(toAppUser(user)).toEqual({ id: "u1", email: "staff@example.com", isAdmin: true });
  });
});
