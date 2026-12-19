import { messages } from "@/config/messages";
import { inviteRequestSchema, inviteUser } from "@/lib/auth/invite";
import { requireApiAdmin } from "@/lib/auth/session";
import { logger } from "@/lib/observability/logger";
import { withRoute } from "@/lib/observability/with-route";

/**
 * POST {email, admin?}: an admin invites a staff member (optionally as admin).
 * Answers 401 if not signed in, 403 if not an admin. Never logs the email.
 */
export const POST = withRoute("/api/admin/invite", async (request: Request) => {
  const actor = await requireApiAdmin();

  // JSON only: a plain HTML form on another site can't send this content type.
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "unsupported_media_type", message: messages.errors.generic }, { status: 415 });
  }
  const parsed = inviteRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "invalid_email", message: messages.errors.invalidEmail }, { status: 400 });
  }

  const result = await inviteUser(parsed.data.email, parsed.data.admin);
  if (!result.ok) {
    logger.warn("admin.invite_failed", { userId: actor.id, errorCode: result.errorCode });
    return result.reason === "already_registered"
      ? Response.json({ error: "already_registered", message: messages.errors.alreadyRegistered }, { status: 409 })
      : Response.json({ error: "invite_failed", message: messages.errors.inviteFailed }, { status: 502 });
  }
  logger.info("admin.invited", { userId: actor.id, outcome: result.link ? "link" : "email" });
  // The link (demo/local link mode) is a one-time credential: shown once, never cached.
  return Response.json(result.link ? { ok: true, link: result.link } : { ok: true }, { status: 201, headers: { "cache-control": "no-store" } });
});
