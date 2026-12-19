import "server-only";
import { GoogleGenAI, type GoogleGenAIOptions } from "@google/genai";
import { VERTEX_LOCATION, getServerEnv, type ServerEnv } from "@/lib/env";
import { fakeAiFetch } from "./fake-mode";

/**
 * The only places our server may send AI requests to:
 * - Vertex AI, EU multi-region endpoint (location `eu`): real use.
 * - Gemini Developer API: local only, made-up documents only (env.ts enforces
 *   that GEMINI_API_KEY is refused in test and prod).
 * Never `global`, never a single region, never the plain aiplatform host.
 */
export const VERTEX_EU_HOST = "aiplatform.eu.rep.googleapis.com";
export const GEMINI_API_HOST = "generativelanguage.googleapis.com";

export class AiHostNotAllowedError extends Error {
  constructor() {
    super("ai_host_not_allowed");
    this.name = "AiHostNotAllowedError";
  }
}

type FetchFn = typeof fetch;
type AiEnv = Pick<ServerEnv, "AI_MODE" | "GOOGLE_CLOUD_PROJECT" | "GEMINI_API_KEY">;

/** Only for tests: a fake network and a fake Google login. */
export type AiClientOverrides = {
  fetch?: FetchFn;
  authClient?: NonNullable<GoogleGenAIOptions["googleAuthOptions"]>["authClient"];
};

/**
 * Wraps fetch so a request to any other host is refused before it leaves the
 * server, whatever the SDK (or a future SDK version) decides.
 */
export function guardHost(allowedHost: string, inner: FetchFn): FetchFn {
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.protocol !== "https:" || url.host !== allowedHost) throw new AiHostNotAllowedError();
    if (allowedHost === VERTEX_EU_HOST && !url.pathname.includes(`/locations/${VERTEX_LOCATION}/`)) {
      throw new AiHostNotAllowedError();
    }
    return inner(input, init);
  };
}

/** The SDK settings for each mode. Exported so tests can check the guard is in place. */
export function aiClientOptions(env: AiEnv, overrides: AiClientOverrides = {}): GoogleGenAIOptions {
  const baseFetch = overrides.fetch ?? fetch;
  // Retries are ours (embeddings.ts), so the SDK's own are off: one rule, tested.
  const retryOptions = { attempts: 1 };

  if (env.AI_MODE === "fake") {
    // Local only: answered by fakeAiFetch, still behind the address guard.
    return {
      apiKey: "fake-mode-no-key",
      httpOptions: { retryOptions, fetch: guardHost(GEMINI_API_HOST, overrides.fetch ?? fakeAiFetch) },
    };
  }
  if (env.AI_MODE === "gemini-api-key") {
    return {
      apiKey: env.GEMINI_API_KEY!,
      httpOptions: { retryOptions, fetch: guardHost(GEMINI_API_HOST, baseFetch) },
    };
  }
  return {
    vertexai: true,
    project: env.GOOGLE_CLOUD_PROJECT!,
    location: VERTEX_LOCATION,
    googleAuthOptions: overrides.authClient ? { authClient: overrides.authClient } : undefined,
    httpOptions: {
      // Pinned, so a missing or changed location can never fall back to global.
      baseUrl: `https://${VERTEX_EU_HOST}/`,
      retryOptions,
      fetch: guardHost(VERTEX_EU_HOST, baseFetch),
    },
  };
}

export function createAiClient(env: AiEnv, overrides: AiClientOverrides = {}): GoogleGenAI {
  return new GoogleGenAI(aiClientOptions(env, overrides));
}

let cached: GoogleGenAI | undefined;

/** The app's AI client, built once from the validated environment. */
export function getAiClient(): GoogleGenAI {
  cached ??= createAiClient(getServerEnv());
  return cached;
}
