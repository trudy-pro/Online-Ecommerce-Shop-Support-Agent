import { beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/config/messages";
import { answerQuestion, type ChatDeps } from "./pipeline";
import type { MatchedChunk } from "./prompt";

const CONV = "8c1d2e3f-1111-4222-8333-944455556666";
const chunk = (file_name: string, content = "Made-up delivery text."): MatchedChunk => ({
  file_name,
  uploaded_at: "2026-12-01T10:00:00+00:00",
  content,
  similarity: 0.8,
});

let deps: { [K in keyof ChatDeps]: ReturnType<typeof vi.fn> };
const ask = (question: string) => answerQuestion({ conversationId: CONV, question }, deps as unknown as ChatDeps);

beforeEach(() => {
  deps = {
    embedQuery: vi.fn().mockResolvedValue([0.1]),
    search: vi.fn().mockResolvedValue([chunk("delivery.txt"), chunk("delivery.txt"), chunk("returns.docx")]),
    loadHistory: vi.fn().mockResolvedValue([]),
    generate: vi.fn().mockResolvedValue("Delivery takes 1 to 2 working days."),
    save: vi.fn().mockResolvedValue("1f2e3d4c-1111-4222-8333-944455556666"),
  };
});

describe("answerQuestion", () => {
  it("answers with sources built by code, and saves the turn", async () => {
    const r = await ask("How long does delivery to Switzerland take?");
    expect(r).toEqual({
      id: "1f2e3d4c-1111-4222-8333-944455556666",
      answer: "Delivery takes 1 to 2 working days.",
      sources: [
        { file_name: "delivery.txt", uploaded_at: "2026-12-01T10:00:00+00:00" },
        { file_name: "returns.docx", uploaded_at: "2026-12-01T10:00:00+00:00" },
      ],
      outcome: "answered",
    });
    expect(deps.save).toHaveBeenCalledWith({ conversationId: CONV, question: "How long does delivery to Switzerland take?", answer: r.answer, sources: r.sources });
  });

  it.each(["Wie lange dauert die Lieferung nach Deutschland?", "Combien de temps prend la livraison en Suisse ?"])(
    "an unsupported language gets the exact reply, with no search and no model call: %s",
    async (q) => {
      const r = await ask(q);
      expect(r.answer).toBe(messages.replies.language);
      expect(r.outcome).toBe("language");
      expect(deps.embedQuery).not.toHaveBeenCalled();
      expect(deps.generate).not.toHaveBeenCalled();
      expect(deps.save).toHaveBeenCalledOnce();
    },
  );

  it("short English questions pass the language check", async () => {
    expect((await ask("Delivery time?")).outcome).toBe("answered");
  });

  it("an English question with an order number is searched and answered, not refused as foreign", async () => {
    const r = await ask("Please cancel order BK-7QH2M9XC for the customer.");
    expect(r.outcome).toBe("answered");
    expect(deps.embedQuery).toHaveBeenCalledOnce();
    expect(deps.generate).toHaveBeenCalledOnce();
  });

  it("no matching documents: the exact not-found reply, with no model call", async () => {
    deps.search.mockResolvedValue([]);
    const r = await ask("What colour is the shop logo?");
    expect(r).toMatchObject({ answer: "Not in the knowledge base. Please escalate.", sources: [], outcome: "not_found" });
    expect(deps.generate).not.toHaveBeenCalled();
  });

  it("a 'don't know' from the model becomes the exact not-found reply, without sources", async () => {
    deps.generate.mockResolvedValue("I don't know, the documents don't say.");
    expect(await ask("Who founded the shop?")).toMatchObject({ answer: messages.replies.notFound, sources: [], outcome: "not_found" });
  });

  it("a card number is removed before anything else, and nothing is searched or sent to a model", async () => {
    const r = await ask("Customer paid with 4111 1111 1111 1111, can you check it?");
    expect(r).toMatchObject({ answer: messages.replies.paymentData, outcome: "payment_data" });
    expect(deps.embedQuery).not.toHaveBeenCalled();
    expect(deps.generate).not.toHaveBeenCalled();
    expect(deps.save.mock.calls[0][0].question).toBe("Customer paid with [card number removed], can you check it?");
  });

  it("sends earlier turns of the conversation with the question", async () => {
    deps.loadHistory.mockResolvedValue([{ question: "Earlier?", answer: "Earlier answer." }]);
    await ask("And to Germany?");
    expect(deps.loadHistory).toHaveBeenCalledWith(CONV);
    expect(deps.generate.mock.calls[0][0].contents).toHaveLength(3);
  });

  it("the model can't choose the sources: only files that were found are listed", async () => {
    deps.generate.mockResolvedValue("See secret-pricing.pdf for details. Delivery takes 2 days.");
    const r = await ask("How long does delivery take?");
    expect(r.sources.map((s) => s.file_name)).toEqual(["delivery.txt", "returns.docx"]);
  });

  it("a search or model failure is passed on, and nothing is saved", async () => {
    deps.generate.mockRejectedValue(new Error("made-up outage"));
    await expect(ask("How long does delivery take?")).rejects.toThrow("made-up outage");
    expect(deps.save).not.toHaveBeenCalled();
  });
});
