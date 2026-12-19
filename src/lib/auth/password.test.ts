import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { en } from "@/config/messages/en";
import { MIN_PASSWORD_LENGTH } from "./password";

/** The value Supabase Auth enforces (supabase/config.jsonc). */
function supabaseMinimum(): number {
  const { config } = ts.parseConfigFileTextToJson("config.jsonc", readFileSync("supabase/config.jsonc", "utf8"));
  return config.auth.minimum_password_length;
}

describe("minimum password length", () => {
  it("is 12 in the app", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(12);
  });

  it("is 12 in Supabase Auth too", () => {
    expect(supabaseMinimum()).toBe(12);
  });

  it("is what the password screen tells people", () => {
    expect(en.password.intro).toContain("at least 12 characters");
    expect(en.password.tooShort).toBe("Use at least 12 characters.");
  });

  it("is what the README tells people", () => {
    expect(readFileSync("README.md", "utf8")).toContain("at least 12 characters");
  });
});
