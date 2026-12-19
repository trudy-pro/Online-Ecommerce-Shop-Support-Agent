import { connection } from "next/server";
import { messages } from "@/config/messages";
import { getServerEnv } from "@/lib/env";

/**
 * Shown on every page (signed in or not) in the demo, while the app uses a
 * Gemini API key instead of Vertex AI (local and demo only), or fake AI (local
 * tests only). Read per request, so it reflects the running server's setup.
 */
export async function AiModeBanner() {
  await connection();
  const env = getServerEnv();
  const mode = env.AI_MODE;
  if (env.APP_ENV === "demo") {
    return (
      <div role="note" data-testid="demo-banner" className="bg-amber-100 px-6 py-2 text-center text-sm font-medium text-amber-950">
        <strong className="font-semibold uppercase tracking-wide">{messages.demoTitle}:</strong> {messages.demoBanner}
      </div>
    );
  }
  if (mode === "vertex") return null;
  if (mode === "fake") {
    return (
      <div role="alert" data-testid="fake-ai-banner" className="bg-red-700 px-6 py-2 text-center text-sm text-white">
        <strong className="font-semibold uppercase tracking-wide">{messages.aiFakeModeTitle}:</strong>{" "}
        {messages.aiFakeModeBanner}
      </div>
    );
  }
  return (
    <div role="note" className="bg-amber-100 px-6 py-2 text-center text-sm font-medium text-amber-950">
      {messages.aiKeyModeBanner}
    </div>
  );
}
