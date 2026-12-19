import { expect, test, type Page } from "@playwright/test";
import { admin, local, signInAs } from "./helpers";

// Answer feedback with fake AI (AI_FAKE=1). Users are made up.
test.skip(!local, "Local Supabase isn't running (npm run db:start)");

const users: string[] = [];
test.afterAll(async () => {
  for (const id of users) await admin.auth.admin.deleteUser(id); // their chats and ratings go with them
});

async function ask(page: Page, question: string) {
  const form = page.getByRole("form", { name: "Ask a question" });
  await form.getByLabel("Your question").fill(question);
  await form.getByRole("button", { name: "Ask" }).click();
  const turn = page.getByTestId("chat-turn").filter({ hasText: question });
  await expect(turn.getByTestId("chat-answer")).not.toContainText("Looking it up…", { timeout: 30_000 });
  return turn;
}

test("a rating sticks after reloading, can be changed, and shows up as a count for admins", async ({ page }) => {
  test.setTimeout(90_000);
  const boss = await signInAs(page, "admin", "e2e-feedback");
  users.push(boss.id);
  await page.goto("/chat");

  const turn = await ask(page, "What colour is the moon above the warehouse?");
  const rate = turn.getByRole("group", { name: "Rate this answer" });
  await rate.getByRole("button", { name: "Wrong" }).click();
  await expect(rate.getByRole("button", { name: "Wrong" })).toHaveAttribute("aria-pressed", "true");

  // Wait until the conversation has its own address, then reload it.
  await expect(page).toHaveURL(/\/chat\?c=/);
  await expect
    .poll(async () => (await admin.from("answer_feedback").select("rating").eq("user_id", boss.id)).data?.[0]?.rating)
    .toBe("wrong");
  await page.reload();
  const again = page.getByTestId("chat-turn").filter({ hasText: "moon above the warehouse" }).getByRole("group", { name: "Rate this answer" });
  await expect(again.getByRole("button", { name: "Wrong" })).toHaveAttribute("aria-pressed", "true");

  await again.getByRole("button", { name: "Used" }).click();
  await expect(again.getByRole("button", { name: "Used" })).toHaveAttribute("aria-pressed", "true");
  await expect(again.getByRole("button", { name: "Wrong" })).toHaveAttribute("aria-pressed", "false");
  await expect
    .poll(async () => (await admin.from("answer_feedback").select("rating").eq("user_id", boss.id)).data?.map((r) => r.rating))
    .toEqual(["used"]);

  // Admins see counts only.
  await page.getByRole("link", { name: "Feedback" }).click();
  const table = page.getByRole("table", { name: "Ratings per week" });
  await expect(table).toBeVisible();
  await expect(table).not.toContainText("moon");
});

test("staff can rate their answers but can't open the feedback page", async ({ page }) => {
  const staff = await signInAs(page, "staff", "e2e-feedback");
  users.push(staff.id);
  await page.goto("/chat");
  const turn = await ask(page, "What colour is the moon above the warehouse?");
  await turn.getByRole("button", { name: "Edited" }).click();
  await expect(turn.getByRole("button", { name: "Edited" })).toHaveAttribute("aria-pressed", "true");

  await expect(page.getByRole("link", { name: "Feedback" })).toHaveCount(0);
  expect((await page.goto("/admin/feedback"))?.status()).toBe(403);
});
