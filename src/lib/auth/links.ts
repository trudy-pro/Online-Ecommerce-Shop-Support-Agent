/**
 * One-time links that land on /auth/confirm: invites and password resets.
 * No server-only import, so scripts/users.ts can build the same links.
 * A link is a credential: show it once, never log or store it.
 */
export const CONFIRM_LINK_TYPES = ["invite", "recovery"] as const;
export type ConfirmLinkType = (typeof CONFIRM_LINK_TYPES)[number];

export function isConfirmLinkType(value: string | null): value is ConfirmLinkType {
  return (CONFIRM_LINK_TYPES as readonly string[]).includes(value ?? "");
}

/** The same address the emails link to (supabase/templates/invite.html, recovery.html). */
export function confirmLink(appUrl: string, hashedToken: string, type: ConfirmLinkType): string {
  const url = new URL("/auth/confirm", appUrl);
  url.searchParams.set("token_hash", hashedToken);
  url.searchParams.set("type", type);
  return url.toString();
}
