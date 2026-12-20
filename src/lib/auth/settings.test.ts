import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { MIN_PASSWORD_LENGTH } from "./password";

/** supabase/config.jsonc (JSON with comments and trailing commas). */
function supabaseConfig() {
  const { config, error } = ts.parseConfigFileTextToJson("config.jsonc", readFileSync("supabase/config.jsonc", "utf8"));
  if (error) throw new Error("config.jsonc does not parse");
  return config as {
    auth: {
      enable_signup: boolean;
      enable_anonymous_sign_ins: boolean;
      minimum_password_length: number;
      email: { template: { invite: { content_path: string }; recovery: { content_path: string } } };
    };
  };
}

describe("local Supabase auth settings", () => {
  const { auth } = supabaseConfig();

  it("public sign-up and anonymous sign-in are off (invite only)", () => {
    expect(auth.enable_signup).toBe(false);
    expect(auth.enable_anonymous_sign_ins).toBe(false);
  });

  it("the password length rule matches the app's", () => {
    expect(auth.minimum_password_length).toBe(MIN_PASSWORD_LENGTH);
  });

  it("the invite email links to /auth/confirm with a one-time token", () => {
    const template = readFileSync(auth.email.template.invite.content_path, "utf8");
    expect(template).toContain("{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=invite");
    expect(template).not.toContain("{{ .ConfirmationURL }}");
  });

  it("the password-reset email links to /auth/confirm with a one-time token", () => {
    const template = readFileSync(auth.email.template.recovery.content_path, "utf8");
    expect(template).toContain("{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=recovery");
    expect(template).not.toContain("{{ .ConfirmationURL }}");
  });
});
