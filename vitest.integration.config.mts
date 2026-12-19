import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { readLocalSupabase } from "./test/local-supabase";

// Runs against the local Supabase stack (npm run db:start). Keys come from
// `supabase status`, never from the repo.
const local = readLocalSupabase();
if (!local) throw new Error("Local Supabase isn't running. Start it with: npm run db:start");

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: { "server-only": fileURLToPath(new URL("./test/server-only-stub.ts", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.integration.test.ts"],
    // One file at a time: tests share the auth users table.
    fileParallelism: false,
    testTimeout: 30_000,
    env: {
      APP_ENV: "local",
      NEXT_PUBLIC_SUPABASE_URL: local.apiUrl,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: local.publishableKey,
      SUPABASE_SECRET_KEY: local.secretKey,
      GOOGLE_CLOUD_PROJECT: "integration-placeholder",
      GOOGLE_CLOUD_LOCATION: "eu",
      MAILPIT_URL: local.mailpitUrl,
    },
  },
});
