import { unzipSync } from "fflate";
import { MAX_UPLOAD_BYTES, type FileKind } from "@/config/assistant";
import { IngestError } from "./errors";
import { fileKindFromName } from "./file-kind";

export { fileKindFromName };

/**
 * File checks. The browser checks too, but only for convenience: these are
 * the real ones, run on the server before a job is created and again by the
 * worker before parsing.
 */

/** Size within 1 byte and MAX_UPLOAD_BYTES. */
export function checkSize(size: number): void {
  if (!Number.isInteger(size) || size <= 0) throw new IngestError("file_empty");
  if (size > MAX_UPLOAD_BYTES) throw new IngestError("file_too_large");
}

/** Entry names of a zip, without unpacking anything (so a zip bomb costs nothing). */
function zipEntries(bytes: Uint8Array): Set<string> | null {
  const names = new Set<string>();
  try {
    unzipSync(bytes, {
      filter: (file) => {
        names.add(file.name);
        return false;
      },
    });
    return names;
  } catch {
    return null;
  }
}

/** Plain text: valid UTF-8, no NUL bytes. Returns the text without a BOM. */
export function decodeText(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new IngestError("wrong_type");
  }
  if (text.includes("\u0000")) throw new IngestError("wrong_type");
  return text.replace(/^\uFEFF/, "");
}

const startsWith = (bytes: Uint8Array, prefix: string) =>
  bytes.length >= prefix.length && [...prefix].every((ch, i) => bytes[i] === ch.charCodeAt(0));

/** What the bytes really are, or null if none of the accepted kinds. */
export function sniffKind(bytes: Uint8Array): FileKind | null {
  if (startsWith(bytes, "%PDF-")) return "pdf";
  if (startsWith(bytes, "PK\u0003\u0004")) {
    const entries = zipEntries(bytes);
    if (entries?.has("word/document.xml")) return "docx";
    if (entries?.has("ppt/presentation.xml")) return "pptx";
    return null;
  }
  try {
    decodeText(bytes);
    return "txt";
  } catch {
    return null;
  }
}

/**
 * Size, then content: the file's bytes must be the kind its extension says.
 * A PDF renamed to .txt, a zip renamed to .docx or a text file with NUL bytes
 * are all refused.
 */
export function checkFile(bytes: Uint8Array, fileName: string): FileKind {
  checkSize(bytes.byteLength);
  const kind = fileKindFromName(fileName);
  if (!kind || sniffKind(bytes) !== kind) throw new IngestError("wrong_type");
  return kind;
}
