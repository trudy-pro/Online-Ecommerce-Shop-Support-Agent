import { NextResponse, type NextRequest } from "next/server";
import { isConfirmLinkType } from "@/lib/auth/links";
import { logger } from "@/lib/observability/logger";
import { withRoute } from "@/lib/observability/with-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Invite and password-reset links land here. A valid one-time token signs the
 * person in, then they choose a password. Only these two kinds are accepted;
 * the token itself is never logged.
 */
export const GET = withRoute("/auth/confirm", async (request: NextRequest) => {
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");

  if (tokenHash && isConfirmLinkType(type)) {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error && data.user) {
      logger.info(type === "invite" ? "auth.invite_accepted" : "auth.reset_link_used", { userId: data.user.id });
      return NextResponse.redirect(new URL("/account/password", request.url));
    }
    logger.info(type === "invite" ? "auth.invite_link_invalid" : "auth.reset_link_invalid", { errorCode: error?.code ?? "unknown" });
  }
  return NextResponse.redirect(new URL("/auth/invalid-link", request.url));
});
