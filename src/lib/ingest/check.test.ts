import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { MAX_UPLOAD_BYTES } from "@/config/assistant";
import { checkFile, checkSize, fileKindFromName, sniffKind } from "./check";

const zip = (names: string[]) => zipSync(Object.fromEntries(names.map((n) => [n, strToU8("<x/>")])));
const realDocx = zip(["[Content_Types].xml", "word/document.xml"]);
const realPptx = zip(["[Content_Types].xml", "ppt/presentation.xml"]);
const realPdf = strToU8("%PDF-1.4\n% made-up\n");
const codeOf = (fn: () => unknown) => {
  try {
    fn();
    return "ok";
  } catch (e) {
    return (e as { code: string }).code;
  }
};

describe("fileKindFromName", () => {
  it.each([
    ["Delivery.PDF", "pdf"],
    ["returns.docx", "docx"],
    ["deck.pptx", "pptx"],
    ["notes.txt", "txt"],
    ["archive.zip", null],
    ["old.doc", null],
    ["no-extension", null],
    ["trick.pdf.exe", null],
  ])("%s → %s", (name, kind) => expect(fileKindFromName(name)).toBe(kind));
});

describe("size", () => {
  it("exactly 10 MB is accepted", () => expect(codeOf(() => checkSize(MAX_UPLOAD_BYTES))).toBe("ok"));
  it("10 MB + 1 byte is refused", () => expect(codeOf(() => checkSize(MAX_UPLOAD_BYTES + 1))).toBe("file_too_large"));
  it("an empty file is refused", () => expect(codeOf(() => checkSize(0))).toBe("file_empty"));
  it("checkFile applies the limit to the real bytes", () => {
    const big = new Uint8Array(MAX_UPLOAD_BYTES + 1).fill(0x61);
    expect(codeOf(() => checkFile(big, "big.txt"))).toBe("file_too_large");
    const exact = new Uint8Array(MAX_UPLOAD_BYTES).fill(0x61);
    expect(checkFile(exact, "exact.txt")).toBe("txt");
  });
});

describe("content must match the extension", () => {
  it("accepts real files of each kind", () => {
    expect(checkFile(realPdf, "a.pdf")).toBe("pdf");
    expect(checkFile(realDocx, "a.docx")).toBe("docx");
    expect(checkFile(realPptx, "a.pptx")).toBe("pptx");
    expect(checkFile(strToU8("Delivery takes 2 days. Grüsse 📚"), "a.txt")).toBe("txt");
  });

  it.each([
    ["a fake PDF (text renamed)", strToU8("just text"), "fake.pdf"],
    ["a fake DOCX (text renamed)", strToU8("just text"), "fake.docx"],
    ["a fake PPTX (text renamed)", strToU8("just text"), "fake.pptx"],
    ["a plain zip renamed to .docx", zip(["readme.txt"]), "fake.docx"],
    ["a PPTX renamed to .docx", realPptx, "fake.docx"],
    ["a DOCX renamed to .pptx", realDocx, "fake.pptx"],
    ["a PDF renamed to .txt", strToU8("%PDF-1.7 binary\u0000\u0001"), "fake.txt"],
    ["text with NUL bytes", strToU8("hello\u0000world"), "nul.txt"],
    ["text that isn't valid UTF-8", new Uint8Array([0x48, 0xff, 0xfe, 0x49]), "latin.txt"],
    ["a broken zip", strToU8("PK\u0003\u0004 not really a zip"), "broken.docx"],
    ["an unknown extension", realPdf, "file.exe"],
  ])("refuses %s", (_label, bytes, name) => {
    expect(codeOf(() => checkFile(bytes, name))).toBe("wrong_type");
  });

  it("lists zip entries without unpacking them", () => {
    // A highly compressible 50 MB entry: listing it costs nothing.
    const bomb = zipSync({ "word/document.xml": new Uint8Array(50 * 1024 * 1024) }, { level: 9 });
    expect(bomb.byteLength).toBeLessThan(MAX_UPLOAD_BYTES);
    expect(sniffKind(bomb)).toBe("docx");
  });
});
