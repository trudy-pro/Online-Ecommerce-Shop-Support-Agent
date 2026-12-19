import { loadEnvConfig } from "@next/env";
import { describe, expect, it } from "vitest";

/**
 * Opt-in: sends ONE made-up sentence to Google for real and checks the answer.
 *   npm run test:live
 * Needs Vertex AI access (gcloud auth application-default login and
 * GOOGLE_CLOUD_PROJECT) or, locally, GEMINI_API_KEY in .env.local.
 * Skipped unless RUN_LIVE_EVAL=1, so normal test runs never call Google.
 */
const live = process.env.RUN_LIVE_EVAL === "1";

describe.skipIf(!live)("live: embedding through Google", () => {
  it("embeds a made-up sentence through the allowed endpoint, with 768 numbers", async () => {
    // Vitest runs with NODE_ENV=test, where Next's loader skips .env.local.
    // This test is about the developer's own setup, so load it as in `next dev`.
    const env_ = process.env as Record<string, string | undefined>;
    const nodeEnv = env_.NODE_ENV;
    env_.NODE_ENV = "development";
    loadEnvConfig(process.cwd(), true, { info: () => {}, error: () => {} }, true);
    env_.NODE_ENV = nodeEnv;
    const { getServerEnv } = await import("@/lib/env");
    const { createAiClient, GEMINI_API_HOST, VERTEX_EU_HOST } = await import("./client");
    const { embedQuery } = await import("./embeddings");

    const env = getServerEnv();
    const hosts: string[] = [];
    const recording: typeof fetch = (input, init) => {
      hosts.push(new URL(input instanceof Request ? input.url : String(input)).host);
      return fetch(input, init);
    };
    const client = createAiClient(env, { fetch: recording });

    const v = await embedQuery("Made-up question: how long does delivery to a made-up town take?", { client }).catch(
      (error: unknown) => {
        if (hosts.length === 0) {
          throw new Error(
            "No request reached Google: this computer has no Google access yet. Either run " +
              "`gcloud auth application-default login` and set GOOGLE_CLOUD_PROJECT in .env.local (Vertex AI), " +
              "or set GEMINI_API_KEY in .env.local (local, made-up documents only).",
            { cause: error },
          );
        }
        throw error;
      },
    );

    expect(v).toHaveLength(768);
    expect(hosts).toEqual([env.AI_MODE === "vertex" ? VERTEX_EU_HOST : GEMINI_API_HOST]);
  }, 60_000);
});
