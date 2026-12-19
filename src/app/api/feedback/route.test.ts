import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/session", () => ({ requireApiUser: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

import { ApiAuthError } from "@/lib/auth/errors";
import { requireApiUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { POST } from "./route";

const STAFF = { id: "0b7c2d4e-1111-4222-8333-944455556666", email: "staff@example.com", isAdmin: false };
const ANSWER = "1f2e3d4c-1111-4222-8333-944455556666";
const rpc = vi.fn();

const post = (body: unknown, contentType = "application/json") =>
  POST(
    new Request("http://localhost/api/feedback", {
      method: "POST",
      headers: { "content-type": contentType },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

beforeEach(() => {
  vi.spyOn(process.stdout, "write").mockReturnValue(true);
  vi.spyOn(process.stderr, "write").mockReturnValue(true);
  vi.mocked(requireApiUser).mockResolvedValue(STAFF);
  rpc.mockResolvedValue({ data: "wrong", error: null });
  vi.mocked(createSupabaseServerClient).mockResolvedValue({ rpc } as never);
});

describe("POST /api/feedback", () => {
  it.each(["used", "edited", "wrong"])("saves the rating %s with the user's own session", async (rating) => {
    const res = await post({ chatHistoryId: ANSWER, rating });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ rating });
    expect(rpc).toHaveBeenCalledWith("rate_answer", { p_chat_history_id: ANSWER, p_rating: rating });
  });

  it("answers 401 when not signed in", async () => {
    vi.mocked(requireApiUser).mockRejectedValue(new ApiAuthError(401));
    expect((await post({ chatHistoryId: ANSWER, rating: "used" })).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("someone else's or an unknown answer: 404", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "P0002", message: "answer_not_found" } });
    expect((await post({ chatHistoryId: ANSWER, rating: "used" })).status).toBe(404);
  });

  it.each([[{ chatHistoryId: ANSWER, rating: "great" }], [{ chatHistoryId: "x", rating: "used" }], [{}], ["{bad"]])(
    "answers 400 to an invalid request (%j)",
    async (body) => {
      expect((await post(body)).status).toBe(400);
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  it("refuses anything but JSON", async () => {
    expect((await post("rating=used", "application/x-www-form-urlencoded")).status).toBe(415);
  });
});
