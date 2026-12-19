import { defineConfig, devices } from "@playwright/test";
import { readLocalSupabase } from "./test/local-supabase";

const PORT = 3100;

// Sign-in tests need the local Supabase stack (npm run db:start). Its URL and
// keys come from `supabase status`, never from the repo. On CI it must run.
const local = readLocalSupabase();
if (!local && process.env.CI) throw new Error("Local Supabase must be running for end-to-end tests on CI.");
process.env.E2E_SUPABASE = local ? JSON.stringify(local) : "";

export default defineConfig({
  testDir: "./e2e",
  // Local Supabase runs in Docker and answers slower when many tests sign in at once.
  expect: { timeout: 15_000 },
  timeout: 60_000,
  fullyParallel: true,
  // A few at a time locally, so a busy laptop doesn't turn waits into failures.
  workers: process.env.CI ? undefined : 3,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    env: {
      APP_ENV: "local",
      NEXT_PUBLIC_SUPABASE_URL: local?.apiUrl ?? "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: local?.publishableKey ?? "e2e-placeholder",
      SUPABASE_SECRET_KEY: local?.secretKey ?? "e2e-placeholder",
      GOOGLE_CLOUD_PROJECT: "e2e-placeholder",
      GOOGLE_CLOUD_LOCATION: "eu",
      // Made-up vectors: uploads are processed without contacting Google.
      AI_FAKE: "1",
    },
  },
});
