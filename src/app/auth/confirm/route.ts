import { NextResponse, type NextRequest } from "next/server";
import { logger } from "@/lib/observability/logger";
import { withRoute } from "@/lib/observability/with-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * The link in the invite email lands here. A valid one-time token signs the
 * person in, then they choose a password. Only invites are accepted.
 */
export const GET = withRoute("/auth/confirm", async (request: NextRequest) => {
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");

  if (tokenHash && type === "invite") {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.verifyOtp({ type: "invite", token_hash: tokenHash });
    if (!error && data.user) {
      logger.info("auth.invite_accepted", { userId: data.user.id });
      return NextResponse.redirect(new URL("/account/password", request.url));
    }
    logger.info("auth.invite_link_invalid", { errorCode: error?.code ?? "unknown" });
  }
  return NextResponse.redirect(new URL("/auth/invalid-link", request.url));
});
