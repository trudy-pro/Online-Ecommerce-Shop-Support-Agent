import { connection } from "next/server";
import { messages } from "@/config/messages";
import { getServerEnv } from "@/lib/env";

/**
 * Shown on every page while the app uses a Gemini API key instead of Vertex AI
 * (local only). Read per request, so it reflects the running server's setup.
 */
export async function AiModeBanner() {
  await connection();
  if (getServerEnv().AI_MODE !== "gemini-api-key") return null;
  return (
    <div role="note" className="bg-amber-100 px-6 py-2 text-center text-sm font-medium text-amber-950">
      {messages.aiKeyModeBanner}
    </div>
  );
}
