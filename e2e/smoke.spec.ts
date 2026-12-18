import { expect, test } from "@playwright/test";

test("home page loads and is not indexable", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Support Assistant" })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});
