import { describe, expect, it, vi } from "vitest";
import { aiClientOptions, createAiClient, guardHost, AiHostNotAllowedError, VERTEX_EU_HOST } from "./client";
import { EMBEDDING_DIM, EMBEDDING_MODEL, embedQuery } from "./embeddings";
import { fakeAuthClient, fakeGoogle, KEY_ENV, VERTEX_ENV } from "./fake-google";

const noSleep = async () => {};

describe("Vertex AI mode", () => {
  it("sends requests to the EU multi-region endpoint, location eu, and nowhere else", async () => {
    const google = fakeGoogle();
    const client = createAiClient(VERTEX_ENV, { fetch: google.fetch, authClient: fakeAuthClient });
    await embedQuery("Made-up question about delivery?", { client, sleep: noSleep });

    expect(google.requests).toHaveLength(1);
    const { url, headers } = google.requests[0];
    expect(url.protocol).toBe("https:");
    expect(url.host).toBe("aiplatform.eu.rep.googleapis.com");
    expect(url.pathname).toMatch(
      /^\/v1[a-z0-9]*\/projects\/made-up-project\/locations\/eu\/publishers\/google\/models\/gemini-embedding-2:embedContent$/,
    );
    expect(url.host).not.toBe("aiplatform.googleapis.com");
    expect(url.pathname).not.toContain("/locations/global");
    expect(headers.get("authorization")).toBe("Bearer made-up-token");
    expect(headers.get("x-goog-api-key")).toBeNull();
  });

  it("stays on eu even if the process environment says otherwise", async () => {
    vi.stubEnv("GOOGLE_CLOUD_LOCATION", "global");
    vi.stubEnv("GOOGLE_GENAI_USE_VERTEXAI", "true");
    const google = fakeGoogle();
    const client = createAiClient(VERTEX_ENV, { fetch: google.fetch, authClient: fakeAuthClient });
    await embedQuery("Made-up question?", { client, sleep: noSleep });
    expect(google.requests[0].url.host).toBe(VERTEX_EU_HOST);
    expect(google.requests[0].url.pathname).toContain("/locations/eu/");
    vi.unstubAllEnvs();
  });
});

describe("Gemini API key mode (local only)", () => {
  it("sends requests to the Gemini API with the key, and nowhere else", async () => {
    const google = fakeGoogle();
    const client = createAiClient(KEY_ENV, { fetch: google.fetch });
    await embedQuery("Made-up question?", { client, sleep: noSleep });
    const { url, headers } = google.requests[0];
    expect(url.host).toBe("generativelanguage.googleapis.com");
    expect(headers.get("x-goog-api-key")).toBe("made-up-key");
    expect(headers.get("authorization")).toBeNull();
  });
});

describe("both modes use the same model and size", () => {
  it.each([
    ["Vertex AI", VERTEX_ENV],
    ["Gemini API key", KEY_ENV],
  ] as const)("%s: gemini-embedding-2 with 768 dimensions", async (_name, env) => {
    const google = fakeGoogle();
    const client = createAiClient(env, { fetch: google.fetch, authClient: fakeAuthClient });
    await embedQuery("Made-up question?", { client, sleep: noSleep });
    const sent = JSON.stringify(google.requests[0].body) + google.requests[0].url.pathname;
    expect(sent).toContain(EMBEDDING_MODEL);
    expect(sent).toContain(`"outputDimensionality":${EMBEDDING_DIM}`);
    expect(sent).not.toContain("taskType");
  });
});

describe("guardHost", () => {
  const inner = vi.fn(async () => new Response("{}"));
  const eu = guardHost(VERTEX_EU_HOST, inner);

  it.each([
    "https://aiplatform.googleapis.com/v1/projects/p/locations/global/publishers/google/models/m:embedContent",
    "https://us-central1-aiplatform.googleapis.com/v1/projects/p/locations/us-central1/x",
    "https://europe-west6-aiplatform.googleapis.com/v1/projects/p/locations/europe-west6/x",
    "https://aiplatform.eu.rep.googleapis.com/v1/projects/p/locations/global/x",
    "http://aiplatform.eu.rep.googleapis.com/v1/projects/p/locations/eu/x",
    "https://aiplatform.us.rep.googleapis.com/v1/projects/p/locations/us/x",
    "https://generativelanguage.googleapis.com/v1/models/m:embedContent",
  ])("refuses %s before anything is sent", (url) => {
    expect(() => eu(url)).toThrow(AiHostNotAllowedError);
    expect(inner).not.toHaveBeenCalled();
  });

  it("lets the EU endpoint with location eu through", async () => {
    await eu("https://aiplatform.eu.rep.googleapis.com/v1/projects/p/locations/eu/publishers/google/models/m:embedContent");
    expect(inner).toHaveBeenCalledOnce();
  });
});

describe("the client always sends through the guard", () => {
  it.each([
    ["Vertex AI", VERTEX_ENV, "https://aiplatform.googleapis.com/v1/projects/p/locations/global/x"],
    ["Gemini API key", KEY_ENV, "https://aiplatform.eu.rep.googleapis.com/v1/projects/p/locations/eu/x"],
  ] as const)("%s: a request to another address is refused", (_name, env, badUrl) => {
    const network = vi.fn(async () => new Response("{}"));
    const options = aiClientOptions(env, { fetch: network });
    expect(() => options.httpOptions!.fetch!(badUrl)).toThrow(AiHostNotAllowedError);
    expect(network).not.toHaveBeenCalled();
  });

  it("Vertex AI: location eu, address pinned, SDK retries off", () => {
    const options = aiClientOptions(VERTEX_ENV);
    expect(options.location).toBe("eu");
    expect(options.httpOptions?.baseUrl).toBe("https://aiplatform.eu.rep.googleapis.com/");
    expect(options.httpOptions?.retryOptions?.attempts).toBe(1);
  });
});

describe("fake AI mode (AI_FAKE=1, local tests only)", () => {
  it("answers embeddings without contacting Google, the same vector for the same text", async () => {
    const google = fakeGoogle();
    const realFetch = vi.spyOn(globalThis, "fetch");
    const client = createAiClient({ AI_MODE: "fake", GOOGLE_CLOUD_PROJECT: undefined, GEMINI_API_KEY: undefined });
    const a = await embedQuery("Made-up question?", { client, sleep: noSleep });
    const b = await embedQuery("Made-up question?", { client, sleep: noSleep });
    const c = await embedQuery("Another made-up question?", { client, sleep: noSleep });
    expect(a).toHaveLength(EMBEDDING_DIM);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(realFetch).not.toHaveBeenCalled();
    expect(google.requests).toHaveLength(0);
  });

  it("still goes through the address guard", () => {
    const options = aiClientOptions({ AI_MODE: "fake", GOOGLE_CLOUD_PROJECT: undefined, GEMINI_API_KEY: undefined });
    expect(options.vertexai).toBeUndefined();
    expect(options.httpOptions?.fetch).toBeTypeOf("function");
    expect(options.httpOptions?.fetch).not.toBe(fetch);
  });
});

describe("fake AI second guard", () => {
  it.each(["test", "prod"])("refuses to answer when APP_ENV=%s, even if a fake client exists", async (APP_ENV) => {
    const { fakeAiFetch, FakeAiNotAllowedError } = await import("./fake-mode");
    vi.stubEnv("APP_ENV", APP_ENV);
    try {
      await expect(fakeAiFetch("https://generativelanguage.googleapis.com/v1/models/x:batchEmbedContents", { body: "{}" })).rejects.toBeInstanceOf(
        FakeAiNotAllowedError,
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
