import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password";

/**
 * Every fixed text users see, in English. Another language is another file
 * with the same shape (see docs/plan.md, "Languages").
 */
export const en = {
  appName: "Support Assistant",
  aiKeyModeBanner: "Gemini API key mode: made-up documents only. Never upload real company or customer documents here.",
  nav: {
    home: "Home",
    users: "Users",
    signOut: "Sign out",
    signedInAs: "Signed in as",
  },
  login: {
    title: "Sign in",
    intro: "Staff sign in with the email address their invite was sent to.",
    email: "Email",
    password: "Password",
    submit: "Sign in",
    submitting: "Signing in…",
    noAccount: "No account? Ask an admin to invite you.",
    // One reply for a wrong email, a wrong password and an unknown account,
    // so the form doesn't reveal who has an account.
    failed: "Email or password is wrong.",
    tooMany: "Too many attempts. Please wait a few minutes and try again.",
    unavailable: "Sign-in isn't available right now. Please try again later.",
  },
  invite: {
    linkInvalidTitle: "This link doesn't work",
    linkInvalid: "The invite link is invalid, already used or expired. Ask an admin to send a new invite.",
    backToSignIn: "Back to sign in",
  },
  password: {
    title: "Choose your password",
    intro: `Use at least ${MIN_PASSWORD_LENGTH} characters. A short sentence is easy to remember and hard to guess.`,
    newPassword: "New password",
    confirm: "Repeat the password",
    submit: "Save password",
    submitting: "Saving…",
    tooShort: `Use at least ${MIN_PASSWORD_LENGTH} characters.`,
    mismatch: "The two passwords don't match.",
    weak: "This password is too easy to guess. Please choose another one.",
    samePassword: "Choose a password you haven't used here before.",
    failed: "The password couldn't be saved. Please try again.",
  },
  home: {
    title: "Support Assistant",
    intro: "You're signed in. Answers from shop documents arrive in a later release.",
    adminLink: "Invite staff",
  },
  users: {
    title: "Users",
    formLabel: "Invite",
    intro: "Invite staff by email. They get a link to choose their own password.",
    email: "Email",
    makeAdmin: "Make this person an admin",
    makeAdminHint: "Admins can invite people and manage documents.",
    submit: "Send invite",
    submitting: "Sending…",
    sent: "Invite sent.",
    listTitle: "People with access",
    role: "Role",
    status: "Status",
    roleAdmin: "Admin",
    roleStaff: "Staff",
    statusInvited: "Invited",
    statusActive: "Active",
    empty: "No one yet.",
  },
  errors: {
    signInRequired: "Please sign in.",
    forbidden: "You don't have access to this page.",
    forbiddenApi: "You don't have access to this.",
    invalidEmail: "Enter a valid email address.",
    alreadyRegistered: "This email address already has an account or a pending invite.",
    inviteFailed: "The invite couldn't be sent. Please try again.",
    generic: "Something went wrong. Please try again.",
  },
} as const;

export type Messages = typeof en;
