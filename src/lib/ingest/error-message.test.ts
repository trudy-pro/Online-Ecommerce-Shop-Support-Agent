import { describe, expect, it } from "vitest";
import { messages } from "@/config/messages";
import { uploadErrorMessage } from "./error-message";
import { PERMANENT_CODES, STALE_CODE, TEMPORARY_CODES } from "./errors";

describe("upload error messages", () => {
  it("every error code has its own message", () => {
    for (const code of [...PERMANENT_CODES, ...TEMPORARY_CODES, STALE_CODE]) {
      expect(Object.hasOwn(messages.upload.errors, code), code).toBe(true);
      expect(uploadErrorMessage(code, 1).length).toBeGreaterThan(10);
    }
  });

  it("the chunk cap message is exact", () => {
    expect(uploadErrorMessage("too_many_chunks", 501)).toBe(
      "This file would create 501 chunks; the limit is 500. Split it into smaller files and upload them separately.",
    );
  });

  it("an unknown code gets the generic message", () => {
    expect(uploadErrorMessage("something_new")).toBe(messages.upload.errors.unexpected);
    expect(uploadErrorMessage(null)).toBe(messages.upload.errors.unexpected);
  });
});
