import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/session", () => ({ requireApiUser: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/chat/pipeline", () => ({ answerQuestion: vi.fn() }));
vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  checkRateLimit: vi.fn(),
}));

import { EmbeddingError } from "@/lib/ai/embeddings";
import { ApiAuthError } from "@/lib/auth/errors";
import { requireApiUser } from "@/lib/auth/session";
import { AnswerError } from "@/lib/chat/generate";
import { answerQuestion } from "@/lib/chat/pipeline";
import { checkRateLimit } from "@/lib/rate-limit";
import { POST } from "./route";

const STAFF = { id: "0b7c2d4e-1111-4222-8333-944455556666", email: "staff@example.com", isAdmin: false };
const CONV = "8c1d2e3f-1111-4222-8333-944455556666";
const SECRET_QUESTION = "Does customer Mira Example get a refund for her order?";

const post = (body: unknown, contentType = "application/json") =>
  POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": contentType },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
const logged = () =>
  [...vi.mocked(process.stdout.write).mock.calls, ...vi.mocked(process.stderr.write).mock.calls].map((c) => String(c[0])).join("");

beforeEach(() => {
  vi.spyOn(process.stdout, "write").mockReturnValue(true);
  vi.spyOn(process.stderr, "write").mockReturnValue(true);
  vi.mocked(requireApiUser).mockResolvedValue(STAFF);
  vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true });
  vi.mocked(answerQuestion).mockResolvedValue({
    id: "1f2e3d4c-1111-4222-8333-944455556666",
    answer: "Made-up answer for Mira Example.",
    sources: [{ file_name: "returns.docx", uploaded_at: "2026-12-01" }],
    outcome: "answered",
  });
});

describe("POST /api/chat", () => {
  it("answers any signed-in staff member with {id, answer, sources}", async () => {
    const res = await post({ conversationId: CONV, question: "  How long does delivery take?  " });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: "1f2e3d4c-1111-4222-8333-944455556666",
      answer: "Made-up answer for Mira Example.",
      sources: [{ file_name: "returns.docx", uploaded_at: "2026-12-01" }],
    });
    expect(vi.mocked(answerQuestion).mock.calls[0][0]).toEqual({ conversationId: CONV, question: "How long does delivery take?" });
  });

  it("answers 401 when not signed in, and asks nothing", async () => {
    vi.mocked(requireApiUser).mockRejectedValue(new ApiAuthError(401));
    expect((await post({ conversationId: CONV, question: "q" })).status).toBe(401);
    expect(answerQuestion).not.toHaveBeenCalled();
  });

  it.each([[{ question: "q" }], [{ conversationId: "not-a-uuid", question: "q" }], [{ conversationId: CONV, question: "   " }], ["{bad"]])(
    "answers 400 to an invalid request (%j)",
    async (body) => {
      expect((await post(body)).status).toBe(400);
      expect(answerQuestion).not.toHaveBeenCalled();
    },
  );

  it("answers 400 to a question over 2,000 characters", async () => {
    const res = await post({ conversationId: CONV, question: "a".repeat(2001) });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe("Questions can be at most 2000 characters.");
  });

  it("refuses anything but JSON", async () => {
    expect((await post("question=q", "application/x-www-form-urlencoded")).status).toBe(415);
  });

  it.each([new EmbeddingError("embedding_failed", 503), new AnswerError("answer_failed", 429)])(
    "AI service down: 503 with a plain message (%s)",
    async (error) => {
      vi.mocked(answerQuestion).mockRejectedValue(error);
      const res = await post({ conversationId: CONV, question: SECRET_QUESTION });
      expect(res.status).toBe(503);
      expect((await res.json()).message).toBe("The assistant isn't available right now. Please try again in a moment.");
      expect(logged()).toContain("chat.unavailable");
    },
  );

  it("over the limit: 429 with Retry-After and a friendly message, and no work done", async () => {
    vi.mocked(checkRateLimit).mockResolvedValue({ allowed: false, retryAfterSeconds: 42 });
    const res = await post({ conversationId: CONV, question: SECRET_QUESTION });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("42");
    expect((await res.json()).message).toBe("You've asked a lot of questions in a short time. Please try again in about a minute.");
    expect(answerQuestion).not.toHaveBeenCalled();
    expect(checkRateLimit).toHaveBeenCalledWith(expect.anything(), "chat");
  });

  it("an invalid request isn't counted against the limit", async () => {
    await post({ conversationId: "nope", question: "q" });
    expect(checkRateLimit).not.toHaveBeenCalled();
  });

  it("never logs question or answer text", async () => {
    await post({ conversationId: CONV, question: SECRET_QUESTION });
    vi.mocked(answerQuestion).mockRejectedValue(new Error(`made-up failure: ${SECRET_QUESTION}`));
    await post({ conversationId: CONV, question: SECRET_QUESTION });
    expect(logged()).toContain("chat.answered");
    expect(logged()).toContain("route.failed");
    expect(logged()).not.toMatch(/Mira|refund|returns\.docx/);
  });
});
