import { expect, test } from "@playwright/test";

// These need no Supabase: a visitor without a session is stopped before any
// call to it.

test("a signed-out visitor is sent to the sign-in page, which has no sign-up link", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.getByRole("link", { name: /sign up|register|create account/i })).toHaveCount(0);
  await expect(page.getByText("Ask an admin to invite you")).toBeVisible();
});

test("admin and account pages also send signed-out visitors to sign in", async ({ page }) => {
  for (const path of ["/admin/users", "/account/password"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
  }
});

test("the API answers 401 to signed-out visitors", async ({ request }) => {
  const res = await request.post("/api/admin/invite", { data: { email: "someone@example.com" } });
  expect(res.status()).toBe(401);
  expect(await res.json()).toMatchObject({ error: "unauthorized" });
  expect((await request.get("/api/anything")).status()).toBe(401);
});

test("an invite link without a valid token shows a clear message", async ({ page }) => {
  await page.goto("/auth/confirm");
  await expect(page).toHaveURL(/\/auth\/invalid-link$/);
  await expect(page.getByRole("heading", { name: "This link doesn't work" })).toBeVisible();
});
