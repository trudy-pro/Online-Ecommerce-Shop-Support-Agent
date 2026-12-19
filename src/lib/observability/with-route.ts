import { unstable_rethrow } from "next/navigation";
import { messages } from "@/config/messages";
import { ApiAuthError } from "@/lib/auth/errors";
import { logger } from "./logger";

/**
 * Wraps every API route handler. An unexpected error is logged and alerted
 * through the safe logger, and the client gets a generic 500 with a reference
 * id. The error never reaches Next.js, which would print its raw message.
 * A failed sign-in check (ApiAuthError) becomes a 401 or 403 with no alert.
 * Next.js's own control-flow signals (redirect(), notFound(), "render this on
 * request" during the build) are passed back to Next untouched.
 *
 *   export const POST = withRoute("/api/chat", async (req) => { ... });
 */
export function withRoute<Args extends unknown[]>(
  routePath: string,
  handler: (...args: Args) => Promise<Response>,
): (...args: Args) => Promise<Response> {
  return async (...args: Args) => {
    try {
      return await handler(...args);
    } catch (error) {
      unstable_rethrow(error);
      if (error instanceof ApiAuthError) {
        logger.info("route.denied", { routePath, httpStatus: error.status });
        return error.status === 401
          ? Response.json({ error: "unauthorized", message: messages.errors.signInRequired }, { status: 401 })
          : Response.json({ error: "forbidden", message: messages.errors.forbiddenApi }, { status: 403 });
      }
      const ref = logger.error("route.failed", error, { routePath, httpStatus: 500 });
      return Response.json(
        { error: "internal_error", message: messages.errors.generic, ...(ref ? { ref } : {}) },
        { status: 500 },
      );
    }
  };
}
