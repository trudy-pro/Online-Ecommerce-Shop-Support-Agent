import { randomBytes, randomUUID } from "node:crypto";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { LocalSupabase } from "../test/local-supabase";

// Upload flow against the local Supabase stack, with fake AI (AI_FAKE=1 in
// playwright.config.ts): nothing goes to Google. Users and documents are made up.
const local: LocalSupabase | null = process.env.E2E_SUPABASE ? JSON.parse(process.env.E2E_SUPABASE) : null;
test.skip(!local, "Local Supabase isn't running (npm run db:start)");

const admin = local
  ? createClient(local.apiUrl, local.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null!;
const created: string[] = [];
const fileNames: string[] = [];
const SAMPLES = join(process.cwd(), "docs", "sample-documents");

test.afterAll(async () => {
  for (const name of fileNames) {
    await admin.from("documents").delete().eq("file_name", name);
    await admin.from("ingest_jobs").delete().eq("file_name", name);
  }
  for (const id of created) await admin.auth.admin.deleteUser(id);
});

async function signInAs(page: Page, role?: "admin") {
  const email = `e2e-upload-${randomUUID().slice(0, 8)}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: role ? { role } : {},
  });
  if (error) throw error;
  created.push(data.user.id);
  await page.goto("/login");
  const f = page.getByRole("form", { name: "Sign in" });
  await f.getByLabel("Email").fill(email);
  await f.getByLabel("Password").fill(password);
  await f.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("signed-in-as")).toBeVisible();
}

const uploadForm = (page: Page) => page.getByRole("form", { name: "Upload a document" });

/** A copy of a sample with a unique name, so test runs don't replace each other's documents. */
async function chooseFile(page: Page, sample: string, buffer?: Buffer) {
  const name = `e2e-${randomUUID().slice(0, 8)}-${sample}`;
  fileNames.push(name);
  const { readFileSync } = await import("node:fs");
  await uploadForm(page)
    .getByLabel("File")
    .setInputFiles({ name, mimeType: "application/octet-stream", buffer: buffer ?? readFileSync(join(SAMPLES, sample)) });
  return name;
}

test("an admin uploads a made-up PDF and sees it processed and listed", async ({ page }) => {
  // Upload, check, processing and status polling: more than the default 30 s on a busy machine.
  test.setTimeout(90_000);
  await signInAs(page, "admin");
  await page.getByRole("link", { name: "Upload" }).click();
  await expect(page.getByRole("heading", { name: "Upload documents" })).toBeVisible();
  // These tests run with AI_FAKE=1: the page must say so.
  await expect(page.getByTestId("fake-ai-banner")).toContainText("Fake AI mode");

  const name = await chooseFile(page, "damaged-books.pdf");
  await uploadForm(page).getByRole("button", { name: "Upload" }).click();

  await expect(uploadForm(page).getByRole("status")).toContainText(/Done\. The file was split into \d+ parts? and is ready/, {
    timeout: 60_000,
  });
  const row = page.getByRole("table", { name: "Recent uploads" }).getByRole("row").filter({ hasText: name });
  await expect(row).toContainText("Ready");

  const { count } = await admin.from("documents").select("*", { count: "exact", head: true }).eq("file_name", name);
  expect(count).toBeGreaterThan(0);
});

test("a fake PDF is refused with a clear message", async ({ page }) => {
  await signInAs(page, "admin");
  await page.goto("/admin/upload");
  await chooseFile(page, "fake.pdf", Buffer.from("This is plain text pretending to be a PDF."));
  await uploadForm(page).getByRole("button", { name: "Upload" }).click();
  await expect(uploadForm(page).getByRole("alert")).toContainText("isn't a real PDF");
});

test("a file type we don't accept is stopped before uploading", async ({ page }) => {
  await signInAs(page, "admin");
  await page.goto("/admin/upload");
  await chooseFile(page, "notes.exe", Buffer.from("made-up"));
  await uploadForm(page).getByRole("button", { name: "Upload" }).click();
  await expect(uploadForm(page).getByRole("alert")).toContainText("isn't a real PDF");
});

test("staff can't open the upload page or use the upload API", async ({ page }) => {
  await signInAs(page);
  await expect(page.getByRole("link", { name: "Upload" })).toHaveCount(0);
  const res = await page.goto("/admin/upload");
  expect(res?.status()).toBe(403);
  const api = await page.request.post("/api/upload/sign", { data: { fileName: "a.pdf", size: 10 } });
  expect(api.status()).toBe(403);
});
