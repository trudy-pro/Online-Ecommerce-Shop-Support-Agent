import { randomBytes, randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { LocalSupabase } from "../test/local-supabase";

// Sign-in flows against the local Supabase stack. Every user is made up
// (example.com) and every password is random, created during the test.
const local: LocalSupabase | null = process.env.E2E_SUPABASE ? JSON.parse(process.env.E2E_SUPABASE) : null;
test.skip(!local, "Local Supabase isn't running (npm run db:start)");

const admin = local
  ? createClient(local.apiUrl, local.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null!;
const created: string[] = [];
const madeUpEmail = (who: string) => `e2e-${who}-${randomUUID().slice(0, 8)}@example.com`;
const randomPassword = () => randomBytes(18).toString("base64url");

test.afterAll(async () => {
  for (const id of created) await admin.auth.admin.deleteUser(id);
});

async function createUser(role?: "admin") {
  const email = madeUpEmail(role ?? "staff");
  const password = randomPassword();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: role ? { role } : {},
  });
  if (error) throw error;
  created.push(data.user.id);
  return { id: data.user.id, email, password };
}

// Next.js keeps the previous page hidden in the DOM after navigating, so each
// helper looks only inside the visible form it means.
const form = (page: Page, name: string) => page.getByRole("form", { name });
const formError = (page: Page, name: string) => form(page, name).getByRole("alert");

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  const f = form(page, "Sign in");
  await f.getByLabel("Email").fill(email);
  await f.getByLabel("Password").fill(password);
  await f.getByRole("button", { name: "Sign in" }).click();
}

/** The /auth/confirm link from the email Supabase sent (caught by local Mailpit). */
async function inviteLinkFor(email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const search = await fetch(`${local!.mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    const { messages } = (await search.json()) as { messages: { ID: string }[] };
    if (messages.length > 0) {
      const message = await (await fetch(`${local!.mailpitUrl}/api/v1/message/${messages[0].ID}`)).json();
      const href = /href="([^"]*\/auth\/confirm[^"]*)"/.exec(message.HTML as string)![1].replaceAll("&amp;", "&");
      const url = new URL(href);
      return url.pathname + url.search; // opened on the test server's own address
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("email not found");
}

async function newPage(browser: Browser) {
  const context = await browser.newContext();
  return context.newPage();
}

test("a wrong password gets one plain message and no session", async ({ page }) => {
  const user = await createUser();
  await signIn(page, user.email, "wrong-" + randomPassword());
  await expect(formError(page, "Sign in")).toHaveText("Email or password is wrong.");
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});

test("an admin invites staff, who accepts, chooses a password and signs in as staff", async ({ page, browser }) => {
  const boss = await createUser("admin");
  await signIn(page, boss.email, boss.password);
  await expect(page.getByTestId("signed-in-as")).toContainText(boss.email);
  await page.getByRole("link", { name: "Users" }).click();
  await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();

  // Invite through the form.
  const newcomer = madeUpEmail("invited");
  const invite = form(page, "Invite");
  await invite.getByLabel("Email").fill(newcomer);
  await invite.getByRole("button", { name: "Send invite" }).click();
  await expect(invite.getByRole("status")).toHaveText("Invite sent.");
  const row = page.getByRole("row", { name: new RegExp(newcomer) });
  await expect(row).toContainText("Staff");
  await expect(row).toContainText("Invited");

  // The invited person opens the link from the email in their own browser.
  const staffPage = await newPage(browser);
  await staffPage.goto(await inviteLinkFor(newcomer));
  await expect(staffPage).toHaveURL(/\/account\/password$/);
  const { data } = await admin.auth.admin.listUsers();
  created.push(data.users.find((u) => u.email === newcomer)!.id);

  // Too short (browser checks switched off, to test the server's), then
  // mismatched, then a good password.
  const pw = form(staffPage, "Choose your password");
  await pw.evaluate((f: HTMLFormElement) => f.setAttribute("novalidate", ""));
  await pw.getByLabel("New password").fill("short");
  await pw.getByLabel("Repeat the password").fill("short");
  await pw.getByRole("button", { name: "Save password" }).click();
  await expect(formError(staffPage, "Choose your password")).toHaveText("Use at least 12 characters.");
  const password = randomPassword();
  await pw.getByLabel("New password").fill(password);
  await pw.getByLabel("Repeat the password").fill(password + "x");
  await pw.getByRole("button", { name: "Save password" }).click();
  await expect(formError(staffPage, "Choose your password")).toHaveText("The two passwords don't match.");
  await pw.getByLabel("New password").fill(password);
  await pw.getByLabel("Repeat the password").fill(password);
  await pw.getByRole("button", { name: "Save password" }).click();
  await expect(staffPage).toHaveURL(/\/$/);
  await expect(staffPage.getByTestId("signed-in-as")).toContainText(newcomer);
  await expect(staffPage.getByRole("link", { name: "Users" })).toHaveCount(0);

  // Signs out, then back in with the new password.
  await staffPage.getByRole("button", { name: "Sign out" }).click();
  await expect(staffPage).toHaveURL(/\/login$/);
  await signIn(staffPage, newcomer, password);
  await expect(staffPage.getByTestId("signed-in-as")).toContainText(newcomer);

  // The same link doesn't work a second time.
  const replay = await newPage(browser);
  await replay.goto(await inviteLinkFor(newcomer));
  await expect(replay).toHaveURL(/\/auth\/invalid-link$/);
});

test("a reset email lets someone who forgot their password choose a new one; the link works once", async ({ page, browser }) => {
  const user = await createUser();
  // What `npm run users -- reset <email>` does.
  const { error } = await admin.auth.resetPasswordForEmail(user.email);
  expect(error).toBeNull();
  const link = await inviteLinkFor(user.email);
  expect(link).toContain("type=recovery");

  await page.goto(link);
  await expect(page).toHaveURL(/\/account\/password$/);
  const password = randomPassword();
  const pw = form(page, "Choose your password");
  await pw.getByLabel("New password").fill(password);
  await pw.getByLabel("Repeat the password").fill(password);
  await pw.getByRole("button", { name: "Save password" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("signed-in-as")).toContainText(user.email);

  // The old password no longer works; the new one does.
  const other = await newPage(browser);
  await signIn(other, user.email, user.password);
  await expect(formError(other, "Sign in")).toHaveText("Email or password is wrong.");
  await signIn(other, user.email, password);
  await expect(other.getByTestId("signed-in-as")).toContainText(user.email);

  // The same link doesn't work a second time.
  const replay = await newPage(browser);
  await replay.goto(link);
  await expect(replay).toHaveURL(/\/auth\/invalid-link$/);
});

test("staff get 403 on admin pages and on the invite API", async ({ page }) => {
  const staff = await createUser();
  await signIn(page, staff.email, staff.password);
  await expect(page.getByTestId("signed-in-as")).toContainText(staff.email);

  const res = await page.goto("/admin/users");
  expect(res?.status()).toBe(403);
  await expect(page.getByRole("heading", { name: "You don't have access to this page." })).toBeVisible();

  const api = await page.request.post("/api/admin/invite", { data: { email: madeUpEmail("x") } });
  expect(api.status()).toBe(403);
});

test("removing someone's admin role locks them out of admin pages on their next request", async ({ page }) => {
  const boss = await createUser("admin");
  await signIn(page, boss.email, boss.password);
  await expect(page.getByTestId("signed-in-as")).toContainText(boss.email);
  const before = await page.goto("/admin/users");
  expect(before?.status()).toBe(200);
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();

  const removedAt = Date.now();
  await admin.auth.admin.updateUserById(boss.id, { app_metadata: { role: null } });

  // Same browser, same session cookie, no sign-out: the very next request.
  const res = await page.goto("/admin/users");
  const elapsedMs = Date.now() - removedAt;
  expect(res?.status()).toBe(403);
  await expect(page).toHaveURL(/\/admin\/users$/); // still signed in, just not an admin
  await expect(page.getByRole("heading", { name: "You don't have access to this page." })).toBeVisible();
  expect((await page.request.post("/api/admin/invite", { data: { email: madeUpEmail("x") } })).status()).toBe(403);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Users" })).toHaveCount(0);
  test.info().annotations.push({ type: "admin removal took effect after", description: `${elapsedMs} ms` });
  console.log(`admin removal took effect after ${elapsedMs} ms`);
});
