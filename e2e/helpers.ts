import { randomBytes, randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { LocalSupabase } from "../test/local-supabase";

/**
 * Shared helpers for tests against the local Supabase stack. Users are made
 * up (example.com) and passwords random, created during the test.
 */
export const local: LocalSupabase | null = process.env.E2E_SUPABASE ? JSON.parse(process.env.E2E_SUPABASE) : null;

export const admin = local
  ? createClient(local.apiUrl, local.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null!;

/** Creates a made-up user and signs in as them. Returns the user, for cleanup. */
export async function signInAs(page: Page, role: "admin" | "staff", prefix = "e2e") {
  const email = `${prefix}-${role}-${randomUUID().slice(0, 8)}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: role === "admin" ? { role } : {},
  });
  if (error) throw error;
  await page.goto("/login");
  const f = page.getByRole("form", { name: "Sign in" });
  await f.getByLabel("Email").fill(email);
  await f.getByLabel("Password").fill(password);
  await f.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("signed-in-as")).toContainText(email);
  return { id: data.user.id, email };
}
