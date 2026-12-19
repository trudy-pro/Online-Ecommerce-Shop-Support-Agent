import { z } from "zod";
import { STORAGE_PATH } from "./jobs";

/**
 * The file name as shown to staff and stored with each chunk: the last path
 * part only, trimmed, without control characters.
 */
export const fileNameSchema = z
  .string()
  .transform((name) => name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, "").trim())
  .pipe(z.string().min(1).max(200));

export const signRequestSchema = z.object({
  fileName: fileNameSchema,
  size: z.number().int(),
  madeUp: z.boolean().optional(),
});

export const ingestRequestSchema = z.object({
  path: z.string().regex(STORAGE_PATH),
  fileName: fileNameSchema,
  madeUp: z.boolean().optional(),
});

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
