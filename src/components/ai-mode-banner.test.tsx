import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));
vi.mock("@/lib/env", () => ({ getServerEnv: vi.fn() }));

import { getServerEnv } from "@/lib/env";
import { AiModeBanner } from "./ai-mode-banner";

async function render(aiMode: string, appEnv = "local") {
  vi.mocked(getServerEnv).mockReturnValue({ AI_MODE: aiMode, APP_ENV: appEnv } as never);
  const element = await AiModeBanner();
  return element ? renderToStaticMarkup(element) : "";
}

describe("AiModeBanner", () => {
  it("warns on every page in Gemini API key mode", async () => {
    expect(await render("gemini-api-key")).toContain("Gemini API key mode: made-up documents only.");
  });

  it("shows a red alert banner in fake AI mode", async () => {
    const html = await render("fake");
    expect(html).toContain('role="alert"');
    expect(html).toContain("bg-red-700");
    expect(html).toContain("Fake AI mode:");
    expect(html).toContain("never for real use");
  });

  it.each(["gemini-api-key", "vertex"])("in the demo, always warns that data must be made up (%s)", async (mode) => {
    const html = await render(mode, "demo");
    expect(html).toContain('data-testid="demo-banner"');
    expect(html).toContain("Made-up data only.");
    expect(html).not.toContain("Gemini API key mode");
  });

  it("shows nothing with Vertex AI", async () => {
    expect(await render("vertex")).toBe("");
  });
});
