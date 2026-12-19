import { describe, expect, it } from "vitest";
import { messages } from "@/config/messages";
import { normalizeAnswer, sourcesOf } from "./answer";

const NOT_FOUND = "Not in the knowledge base. Please escalate.";

describe("normalizeAnswer", () => {
  it("the fixed replies are exactly as agreed in the plan", () => {
    expect(messages.replies.notFound).toBe(NOT_FOUND);
    expect(messages.replies.language).toBe("Only English is supported for now. Please escalate.");
  });

  it.each([
    "NOT_FOUND",
    "",
    "  ",
    "Not in the knowledge base. Please escalate.",
    "Sorry - this is not in the knowledge base.",
    "I don't know.",
    "I can't find that in the documents.",
    "The documents don't mention gift card expiry.",
    "There is no information about that in the documents.",
  ])("'don't know' replies become the exact not-found reply: %j", (raw) => {
    expect(normalizeAnswer(raw)).toEqual({ kind: "not_found", text: NOT_FOUND });
  });

  it("a reply containing the language reply becomes exactly that reply", () => {
    expect(normalizeAnswer(`Sorry! ${messages.replies.language} Thanks.`)).toEqual({ kind: "fixed", text: messages.replies.language });
  });

  it("a normal answer is kept, trimmed", () => {
    expect(normalizeAnswer("  Delivery takes 1 to 2 working days.\n")).toEqual({ kind: "answer", text: "Delivery takes 1 to 2 working days." });
  });
});

describe("sourcesOf", () => {
  it("lists each file once, with its upload date, in order of relevance", () => {
    const c = (file_name: string, uploaded_at: string) => ({ file_name, uploaded_at, content: "x", similarity: 0.8 });
    expect(
      sourcesOf([c("returns.docx", "2026-12-02"), c("delivery.txt", "2026-12-01"), c("returns.docx", "2026-12-02")]),
    ).toEqual([
      { file_name: "returns.docx", uploaded_at: "2026-12-02" },
      { file_name: "delivery.txt", uploaded_at: "2026-12-01" },
    ]);
  });
});
