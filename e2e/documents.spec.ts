import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { admin, local, signInAs } from "./helpers";

// Document list and delete against the local Supabase stack, with fake AI
// (AI_FAKE=1): nothing goes to Google. Users and documents are made up.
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

/** Uploads a copy of a made-up sample through the upload page and waits until it's ready. */
async function uploadSample(page: Page, sample: string) {
  const name = `e2e-${randomUUID().slice(0, 8)}-${sample}`;
  fileNames.push(name);
  await page.goto("/admin/upload");
  const form = page.getByRole("form", { name: "Upload a document" });
  const buffer = readFileSync(join(process.cwd(), "docs", "sample-documents", sample));
  await form.getByLabel("File").setInputFiles({ name, mimeType: "application/octet-stream", buffer });
  await form.getByRole("button", { name: "Upload" }).click();
  await expect(form.getByRole("status")).toContainText("Done.", { timeout: 60_000 });
  return name;
}

const chunksStored = async (fileName: string) =>
  (await admin.from("documents").select("*", { count: "exact", head: true }).eq("file_name", fileName)).count;

test("an admin sees an uploaded document, cancels once, then deletes it", async ({ page }) => {
  test.setTimeout(90_000);
  const boss = await signInAs(page, "admin", "e2e-docs");
  users.push(boss.id);
  const name = await uploadSample(page, "delivery.txt");
  const parts = await chunksStored(name);
  expect(parts).toBeGreaterThan(0);

  await page.getByRole("link", { name: "Documents" }).click();
  const list = page.getByRole("table", { name: "Uploaded documents" });
  const row = list.getByRole("row").filter({ hasText: name });
  await expect(row).toContainText(boss.email);
  await expect(row.getByRole("cell").nth(3)).toHaveText(String(parts));

  // The first click only asks. Cancel keeps the document.
  await row.getByRole("button", { name: "Delete" }).click();
  const confirm = row.getByRole("group", { name: `Delete “${name}”?` });
  await expect(confirm).toContainText("Staff answers will no longer use it.");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toHaveCount(0);
  expect(await chunksStored(name)).toBe(parts);

  // Confirmed: the row and every chunk are gone, so search can't find it.
  await row.getByRole("button", { name: "Delete" }).click();
  await row.getByRole("group").getByRole("button", { name: "Yes, delete" }).click();
  await expect(list.getByRole("row").filter({ hasText: name })).toHaveCount(0);
  expect(await chunksStored(name)).toBe(0);
});

test("staff can't open the documents page or delete through the API", async ({ page }) => {
  const staff = await signInAs(page, "staff", "e2e-docs");
  users.push(staff.id);
  await expect(page.getByRole("link", { name: "Documents" })).toHaveCount(0);
  expect((await page.goto("/admin/documents"))?.status()).toBe(403);
  const api = await page.request.post("/api/admin/documents/delete", { data: { fileName: "made-up.pdf" } });
  expect(api.status()).toBe(403);
});
