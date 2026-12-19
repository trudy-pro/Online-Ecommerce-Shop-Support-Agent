/**
 * Test helpers: a fake network that records requests and answers like Google
 * would, and a fake Google login. Nothing leaves the machine.
 */
export type Recorded = { url: URL; headers: Headers; body: Record<string, unknown> };

export type FakeReply =
  | { status: number; json?: unknown }
  | { networkError: true }
  | ((req: Recorded) => { status: number; json?: unknown } | { networkError: true });

export const vector = (n = 768, fill = 0.01) => Array<number>(n).fill(fill);

/** Google's success body for one embedding, in the shape each API uses. */
export function embeddingBody(url: URL, values: number[]) {
  return url.host === "generativelanguage.googleapis.com" ? { embeddings: [{ values }] } : { embedding: { values } };
}

export function fakeGoogle(replies: FakeReply[] = []) {
  const requests: Recorded[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const req: Recorded = { url, headers: new Headers(init?.headers), body: JSON.parse(String(init?.body ?? "{}")) };
    requests.push(req);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      await new Promise((r) => setTimeout(r, 1));
      const next = replies.length > 0 ? replies.shift()! : { status: 200 };
      const reply = typeof next === "function" ? next(req) : next;
      if ("networkError" in reply) throw new TypeError("fetch failed");
      const json = reply.json ?? (reply.status === 200 ? embeddingBody(url, vector()) : { error: { code: reply.status, message: "made-up error" } });
      return new Response(JSON.stringify(json), { status: reply.status, headers: { "content-type": "application/json" } });
    } finally {
      inFlight--;
    }
  };
  return { fetch, requests, maxInFlight: () => maxInFlight };
}

/** Stands in for Google's login (Application Default Credentials). */
export const fakeAuthClient = {
  getRequestHeaders: async () => new Headers({ Authorization: "Bearer made-up-token" }),
  getAccessToken: async () => ({ token: "made-up-token" }),
  getProjectId: async () => "made-up-project",
} as never;

export const VERTEX_ENV = {
  AI_MODE: "vertex",
  GOOGLE_CLOUD_PROJECT: "made-up-project",
  GEMINI_API_KEY: undefined,
} as const;
export const KEY_ENV = { AI_MODE: "gemini-api-key", GOOGLE_CLOUD_PROJECT: undefined, GEMINI_API_KEY: "made-up-key" } as const;
