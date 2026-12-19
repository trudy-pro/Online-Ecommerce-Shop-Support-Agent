import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { admin, local, signInAs } from "./helpers";

// Staff chat against the local Supabase stack with fake AI (AI_FAKE=1):
// search vectors and answers are made up, nothing goes to Google.
test.skip(!local, "Local Supabase isn't running (npm run db:start)");

const users: string[] = [];
const fileNames: string[] = [];

test.afterAll(async () => {
  for (const name of fileNames) {
    await admin.from("documents").delete().eq("file_name", name);
    await admin.from("ingest_jobs").delete().eq("file_name", name);
  }
  for (const id of users) await admin.auth.admin.deleteUser(id);
});

const NOT_FOUND = "Not in the knowledge base. Please escalate.";

async function upload(page: Page, text: string) {
  const name = `e2e-${randomUUID().slice(0, 8)}-rules.txt`;
  fileNames.push(name);
  await page.goto("/admin/upload");
  const form = page.getByRole("form", { name: "Upload a document" });
  await form.getByLabel("File").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
  await form.getByRole("button", { name: "Upload" }).click();
  await expect(form.getByRole("status")).toContainText("Done.", { timeout: 60_000 });
  return name;
}

async function ask(page: Page, question: string) {
  const form = page.getByRole("form", { name: "Ask a question" });
  await form.getByLabel("Your question").fill(question);
  await form.getByRole("button", { name: "Ask" }).click();
  const answer = page.getByTestId("chat-turn").filter({ hasText: question }).getByTestId("chat-answer");
  await expect(answer).not.toContainText("Looking it up…", { timeout: 30_000 });
  return answer;
}

test("staff ask, get an answer with its source, and fixed replies where they apply; a deleted file is no longer used", async ({ page }) => {
  test.setTimeout(120_000);
  const boss = await signInAs(page, "admin", "e2e-chat");
  users.push(boss.id);
  const file = await upload(page, "Zebra parcels need seven lantern days.");

  await page.getByRole("link", { name: "Ask", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ask the shop documents" })).toBeVisible();

  // Answered from the document, with the file as its source.
  const answer = await ask(page, "Zebra parcels need how many lantern days?");
  await expect(answer).toContainText("Fake answer from the shop documents: Zebra parcels need seven lantern days.");
  await expect(answer.getByRole("list", { name: "Sources" })).toContainText(file);

  // The conversation now has its own address and shows up on the left.
  await expect(page).toHaveURL(/\/chat\?c=[0-9a-f-]{36}$/);
  await expect(page.getByRole("complementary", { name: "Conversations" })).toContainText("Zebra parcels need how many lantern days?");

  // Fixed replies.
  await expect(await ask(page, "Wie lange dauert die Lieferung nach Deutschland?")).toHaveText(
    /Only English is supported for now\. Please escalate\.$/,
  );
  await expect(await ask(page, "What colour is the moon above the warehouse?")).toHaveText(new RegExp(`${NOT_FOUND.replace(/\./g, "\\.")}$`));

  // After deleting the file, the same question finds nothing.
  await page.goto("/admin/documents");
  const row = page.getByRole("table", { name: "Uploaded documents" }).getByRole("row").filter({ hasText: file });
  await row.getByRole("button", { name: "Delete" }).click();
  await row.getByRole("group").getByRole("button", { name: "Yes, delete" }).click();
  await expect(page.getByRole("row").filter({ hasText: file })).toHaveCount(0);

  await page.goto("/chat");
  const again = await ask(page, "Zebra parcels need how many lantern days?");
  await expect(again).toHaveText(new RegExp(`${NOT_FOUND.replace(/\./g, "\\.")}$`));
  await expect(again.getByRole("list", { name: "Sources" })).toHaveCount(0);
});

test("staff (not only admins) can use the chat, and see only their own conversations", async ({ page }) => {
  const staff = await signInAs(page, "staff", "e2e-chat");
  users.push(staff.id);
  await page.getByRole("link", { name: "Ask", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Conversations" })).toContainText("No conversations yet.");
  await expect(await ask(page, "What colour is the moon above the warehouse?")).toContainText(NOT_FOUND);
});
