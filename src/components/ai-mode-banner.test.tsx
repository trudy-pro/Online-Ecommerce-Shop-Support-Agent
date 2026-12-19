import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));
vi.mock("@/lib/env", () => ({ getServerEnv: vi.fn() }));

import { getServerEnv } from "@/lib/env";
import { AiModeBanner } from "./ai-mode-banner";

async function render(aiMode: string) {
  vi.mocked(getServerEnv).mockReturnValue({ AI_MODE: aiMode } as never);
  const element = await AiModeBanner();
  return element ? renderToStaticMarkup(element) : "";
}

describe("AiModeBanner", () => {
  it("warns on every page in Gemini API key mode", async () => {
    expect(await render("gemini-api-key")).toContain("Gemini API key mode: made-up documents only.");
  });

  it("says so in fake AI mode", async () => {
    expect(await render("fake")).toContain("Fake AI mode");
  });

  it("shows nothing with Vertex AI", async () => {
    expect(await render("vertex")).toBe("");
  });
});
