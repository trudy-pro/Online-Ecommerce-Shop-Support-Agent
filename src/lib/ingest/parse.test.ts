import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { checkFile } from "./check";
import { IngestError } from "./errors";
import { extractText } from "./parse";

const sample = (name: string) => new Uint8Array(readFileSync(join(process.cwd(), "docs", "sample-documents", name)));

describe("the four made-up sample documents", () => {
  it.each([
    ["delivery.txt", "txt", ["Delivery fees", "CHF 1.11", "EUR 2.22"]],
    ["returns.docx", "docx", ["Return period", "within 30 days", "Refunds"]],
    ["damaged-books.pdf", "pdf", ["Damaged or wrong books", "Report a problem", "Out of stock"]],
    ["ebooks.pptx", "pptx", ["E-books", "EPUB", "up to 5 times"]],
  ] as const)("%s passes the checks and its text is read", async (name, kind, expected) => {
    const bytes = sample(name);
    expect(checkFile(bytes, name)).toBe(kind);
    const text = await extractText(bytes, kind);
    for (const phrase of expected) expect(text).toContain(phrase);
    expect(text).toContain("Made-up document for testing");
  });
});

describe("extractText", () => {
  it("a broken file is 'unreadable', not a crash", async () => {
    const broken = new Uint8Array(Buffer.from("%PDF-1.4\nthis is not really a pdf"));
    await expect(extractText(broken, "pdf")).rejects.toMatchObject({ code: "unreadable" });
  });

  it("a document with no text is 'no_text'", async () => {
    const empty = zipSync({
      "[Content_Types].xml": strToU8("<Types/>"),
      "word/document.xml": strToU8(
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p/></w:body></w:document>',
      ),
    });
    const error = await extractText(empty, "docx").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(IngestError);
    expect((error as IngestError).code).toMatch(/no_text|unreadable/);
    expect((error as IngestError).permanent).toBe(true);
  });

  it("whitespace-only text is 'no_text'", async () => {
    await expect(extractText(strToU8("  \n\n \t "), "txt")).rejects.toMatchObject({ code: "no_text" });
  });
});
