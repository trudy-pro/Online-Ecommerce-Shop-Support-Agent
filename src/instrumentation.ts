import type { Instrumentation } from "next";

// Runs once when a Next.js server starts. All the work is Node.js-only (see
// instrumentation-node.ts): validating the environment and setting up Sentry.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./instrumentation-node");
  }
}

// Errors thrown while rendering or in route handlers. Only the route template
// (e.g. /api/chat) is passed on: never the URL, headers or body.
export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logger } = await import("./instrumentation-node");
  logger.error("request.unhandled", error, { routePath: context.routePath });
};
