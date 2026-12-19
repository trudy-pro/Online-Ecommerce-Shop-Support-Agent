import "server-only";
import type { FileKind } from "@/config/assistant";
import { decodeText } from "./check";
import { IngestError } from "./errors";

/**
 * Text from a checked file. Document text is data: it is only chunked and
 * embedded, never followed. Images are skipped (no OCR) and nothing is fetched
 * from the internet while parsing.
 */
export async function extractText(bytes: Uint8Array, kind: FileKind): Promise<string> {
  let text: string;
  try {
    text = await parseByKind(bytes, kind);
  } catch (error) {
    if (error instanceof IngestError) throw error;
    throw new IngestError("unreadable");
  }
  if (!text.trim()) throw new IngestError("no_text");
  return text;
}

async function parseByKind(bytes: Uint8Array, kind: FileKind): Promise<string> {
  switch (kind) {
    case "txt":
      return decodeText(bytes);
    // Each parser is loaded on first use only: they are large.
    case "pdf": {
      const { extractText: extractPdfText, getDocumentProxy } = await import("unpdf");
      // pdf.js may take ownership of the buffer, so give it a copy.
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      const { text } = await extractPdfText(pdf, { mergePages: false });
      return text.join("\n\n");
    }
    case "docx": {
      const { default: mammoth } = await import("mammoth");
      const result = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
      return result.value;
    }
    case "pptx": {
      const { OfficeParser } = await import("officeparser");
      const ast = await OfficeParser.parseOffice(Buffer.from(bytes), {
        ocr: false,
        extractAttachments: false,
        allowRemoteAssets: false,
        ignoreComments: true,
      });
      return (await ast.to("text")).value;
    }
  }
}
