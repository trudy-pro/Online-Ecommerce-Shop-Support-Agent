import { describe, expect, it } from "vitest";
import { redactText, stripQuery } from "./redact";

describe("redactText", () => {
  it.each([
    ["email", "Invite failed for jane.doe+hr@example.co.uk", "jane.doe"],
    ["JWT", "token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc_DEF-123", "eyJhbGci"],
    ["bearer token", "Authorization: Bearer abc.def-123", "abc.def-123"],
    ["Supabase secret key", "key sb_secret_N7UND0UgjKTVK-Uodkm0Hg", "N7UND0Ug"],
    ["Google API key", "key AIzaSyA-1234567890abcdefghijklmnop", "AIzaSyA"],
    ["long opaque token", "session 9f8e7d6c5b4a39281706f5e4d3c2b1a0ffeeddcc", "9f8e7d6c5b4a"],
    ["IPv4 address", "from 203.0.113.42 failed", "203.0.113.42"],
    ["IPv6 address", "from 2001:db8:85a3:0:0:8a2e:370:7334", "2001:db8"],
    ["phone number", "call +41 44 668 18 00 now", "668 18 00"],
    ["IBAN", "pay to CH93 0076 2011 6238 5295 7", "CH93 0076"],
    ["double-quoted value", 'invalid input "my salary question"', "salary"],
    ["single-quoted value", "file 'Q3 layoffs.pdf' rejected", "layoffs"],
    ["Postgres key detail", "Key (file_name)=(Q3 layoffs.pdf) already exists", "layoffs"],
    ["URL query string", "GET https://x.test/api/chat?q=my+secret+question failed", "secret"],
  ])("removes a %s", (_label, input, leaked) => {
    const out = redactText(input);
    expect(out).not.toContain(leaked);
  });

  it("keeps the useful parts of a message", () => {
    expect(redactText("Embedding failed: status 503 after 3 attempts")).toBe(
      "Embedding failed: status 503 after 3 attempts",
    );
  });

  it("keeps record ids (UUIDs), even all-digit ones", () => {
    const ids = "job 3f2b8c1e-9d4a-4b6f-8e2d-7c1a5b9e0f34 and doc 12345678-1234-1234-1234-123456789012";
    expect(redactText(ids)).toBe(ids);
  });

  it("keeps dates, times and short numbers", () => {
    const text = "at 2026-12-18 14:09:00, chunk 501 of 500, HTTP 429";
    expect(redactText(text)).toBe(text);
  });

  it("keeps the URL path but not its query", () => {
    expect(redactText("POST https://x.test/api/ingest?token=abc#frag")).toBe(
      "POST https://x.test/api/ingest",
    );
  });
});

describe("stripQuery", () => {
  it.each([
    ["/api/chat?q=hello", "/api/chat"],
    ["/api/chat#x", "/api/chat"],
    ["/api/chat", "/api/chat"],
  ])("%s -> %s", (input, expected) => expect(stripQuery(input)).toBe(expected));
});
