import { ACCEPTED_FILE_TYPES, type FileKind } from "@/config/assistant";

/** The file kind from the name's extension, or null if we don't accept it. Safe for the browser. */
export function fileKindFromName(fileName: string): FileKind | null {
  const ext = /\.([a-z0-9]+)$/i.exec(fileName.trim())?.[1]?.toLowerCase();
  return ext && Object.hasOwn(ACCEPTED_FILE_TYPES, ext) ? (ext as FileKind) : null;
}
