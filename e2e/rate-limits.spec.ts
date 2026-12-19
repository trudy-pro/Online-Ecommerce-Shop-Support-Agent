import { expect, test } from "@playwright/test";
import { admin, local, signInAs } from "./helpers";

// Rate limits as people see them. Earlier activity is filled in directly, so
// the test doesn't have to ask 20 questions first. Users are made up.
test.skip(!local, "Local Supabase isn't running (npm run db:start)");

const users: string[] = [];
test.afterAll(async () => {
  for (const id of users) await admin.auth.admin.deleteUser(id); // their events go with them
});

async function usedUp(userId: string, bucket: "chat" | "upload") {
  const rows = Array.from({ length: 20 }, () => ({ user_id: userId, bucket }));
  const { error } = await admin.from("rate_limit_events").insert(rows);
  if (error) throw error;
}

test("after 20 questions in a minute, the chat says when to try again", async ({ page }) => {
  const staff = await signInAs(page, "staff", "e2e-limit");
  users.push(staff.id);
  await usedUp(staff.id, "chat");

  await page.goto("/chat");
  const form = page.getByRole("form", { name: "Ask a question" });
  await form.getByLabel("Your question").fill("How long does delivery take?");
  await form.getByRole("button", { name: "Ask" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "You've asked a lot of questions in a short time. Please try again in about a minute.",
  );
  await expect(page.getByTestId("chat-turn")).toHaveCount(0);
});

test("after 20 uploads in an hour, the upload page says when to try again", async ({ page }) => {
  const boss = await signInAs(page, "admin", "e2e-limit");
  users.push(boss.id);
  await usedUp(boss.id, "upload");

  await page.goto("/admin/upload");
  const form = page.getByRole("form", { name: "Upload a document" });
  await form.getByLabel("File").setInputFiles({ name: "e2e-limit.txt", mimeType: "text/plain", buffer: Buffer.from("Made-up text.") });
  await form.getByRole("button", { name: "Upload" }).click();
  await expect(form.getByRole("alert")).toContainText("You've uploaded a lot of files in a short time. Please try again in about an hour.");
});
