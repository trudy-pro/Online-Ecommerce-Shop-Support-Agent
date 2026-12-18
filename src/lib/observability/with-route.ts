import { logger } from "./logger";

/**
 * Wraps every API route handler. An unexpected error is logged and alerted
 * through the safe logger, and the client gets a generic 500 with a reference
 * id. The error never reaches Next.js, which would print its raw message.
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
      const ref = logger.error("route.failed", error, { routePath, httpStatus: 500 });
      return Response.json(
        { error: "internal_error", message: "Something went wrong. Please try again.", ...(ref ? { ref } : {}) },
        { status: 500 },
      );
    }
  };
}
