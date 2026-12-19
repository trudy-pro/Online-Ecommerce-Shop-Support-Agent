import { INGEST, MAX_CHUNKS_PER_FILE, MAX_UPLOAD_BYTES } from "@/config/assistant";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password";

const MAX_MB = MAX_UPLOAD_BYTES / (1024 * 1024);

/**
 * Every fixed text users see, in English. Another language is another file
 * with the same shape (see docs/plan.md, "Languages").
 */
export const en = {
  appName: "Support Assistant",
  aiKeyModeBanner: "Gemini API key mode: made-up documents only. Never upload real company or customer documents here.",
  aiFakeModeTitle: "Fake AI mode",
  aiFakeModeBanner: "Search results and answers are made up and nothing is sent to Google. For local tests only, never for real use.",
  /**
   * Fixed replies. Code compares answers with these exact strings, so change
   * them here only.
   */
  replies: {
    notFound: "Not in the knowledge base. Please escalate.",
    language: "Only English is supported for now. Please escalate.",
    paymentData: "Please don't share card or payment details here. I've removed them from this chat.",
  },
  nav: {
    home: "Home",
    chat: "Ask",
    users: "Users",
    upload: "Upload",
    documents: "Documents",
    feedback: "Feedback",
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
    intro: "Ask questions about delivery, returns, damaged books, payment, gift cards and e-books. Answers come from the shop documents, with their sources.",
    chatLink: "Ask a question",
    adminLink: "Invite staff",
  },
  chat: {
    title: "Ask the shop documents",
    intro: "Answers come only from the uploaded shop documents, with their sources. Book prices, stock and orders can't be checked here.",
    formLabel: "Ask a question",
    question: "Your question",
    placeholder: "e.g. How long does delivery to Germany take?",
    send: "Ask",
    sending: "Looking it up…",
    newConversation: "New conversation",
    conversations: "Conversations",
    noConversations: "No conversations yet.",
    empty: "Ask your first question below.",
    you: "You",
    assistant: "Assistant",
    sources: "Sources",
    tooLong: (max: number) => `Questions can be at most ${max} characters.`,
    unavailable: "The assistant isn't available right now. Please try again in a moment.",
    failed: "Something went wrong. Please try again.",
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
  upload: {
    title: "Upload documents",
    intro: `Shop documents for staff answers: delivery, returns, payment, gift cards, e-books. PDF, Word (.docx), PowerPoint (.pptx) or plain text (.txt), up to ${MAX_MB} MB. Uploading a file with the same name replaces the old version.`,
    formLabel: "Upload a document",
    file: "File",
    madeUp: "This is a made-up document",
    madeUpHint: "Gemini API key mode is for made-up documents only. Never upload real company or customer documents here.",
    submit: "Upload",
    another: "Upload another file",
    recentTitle: "Recent uploads",
    recentEmpty: "Nothing uploaded yet.",
    fileName: "File",
    statusColumn: "Status",
    when: "Uploaded",
    chunks: (n: number) => (n === 1 ? "1 part" : `${n} parts`),
    status: {
      uploading: (percent: number) => `Uploading… ${percent}%`,
      checking: "Checking the file…",
      queued: "Waiting to be processed…",
      processing: "Reading the file and preparing it for search…",
      retrying: (attempt: number) =>
        `Something went wrong on the way. Trying again automatically (attempt ${attempt + 1} of ${INGEST.maxAttempts})…`,
      done: (n: number) => `Done. The file was split into ${n === 1 ? "1 part" : `${n} parts`} and is ready for questions.`,
      failed: "Upload failed.",
    },
    statusShort: {
      queued: "Waiting",
      processing: "Processing",
      retrying: "Retrying",
      done: "Ready",
      failed: "Failed",
    },
    /** Shown for each error code (src/lib/ingest/errors.ts). */
    errors: {
      no_file: "Choose a file first.",
      not_made_up: "Tick “This is a made-up document” first. Real documents can't be used in Gemini API key mode.",
      file_name: "The file name is too long. Rename the file to under 200 characters and try again.",
      file_missing: "The uploaded file couldn't be found. Please upload it again.",
      file_empty: "This file is empty.",
      file_too_large: `This file is larger than ${MAX_MB} MB. Split it into smaller files and upload them separately.`,
      wrong_type: "This file isn't a real PDF, Word (.docx), PowerPoint (.pptx) or plain text file, or its name ends in the wrong extension.",
      unreadable: "This file couldn't be read. It may be damaged or password-protected.",
      no_text: "No text was found in this file. Scanned pages and images can't be read.",
      too_many_chunks: (n: number) =>
        `This file would create ${n} chunks; the limit is ${MAX_CHUNKS_PER_FILE}. Split it into smaller files and upload them separately.`,
      storage_failed: "The file storage didn't respond. Please try again later.",
      embedding_failed: "The AI service didn't respond, so the file couldn't be prepared for search. Please try again later.",
      time_budget: "Processing took too long. Please try again later, or split the file into smaller files.",
      database_failed: "The database didn't respond. Please try again later.",
      unexpected: "Something went wrong. Please try again.",
      stale: "Processing stopped before it finished. Please upload the file again.",
      upload_failed: "The upload didn't go through. Check your connection and try again.",
      status_failed: "The upload status can't be checked right now. Refresh the page to see it.",
    },
  },
  documents: {
    title: "Documents",
    intro: "The documents staff answers come from. Deleting one removes it from answers straight away.",
    listLabel: "Uploaded documents",
    fileName: "File",
    uploaded: "Uploaded",
    uploadedBy: "By",
    parts: "Parts",
    actions: "Actions",
    unknownUploader: "Removed account",
    empty: "No documents yet.",
    uploadLink: "Upload a document",
    delete: "Delete",
    confirmQuestion: (fileName: string) => `Delete “${fileName}”?`,
    confirmHint: "Staff answers will no longer use it. This can't be undone; to bring it back, upload the file again.",
    confirm: "Yes, delete",
    deleting: "Deleting…",
    cancel: "Cancel",
    notFound: "This document no longer exists. Refresh the page.",
    failed: "The document couldn't be deleted. Please try again.",
  },
  feedback: {
    groupLabel: "Rate this answer",
    used: "Used",
    edited: "Edited",
    wrong: "Wrong",
    hint: {
      used: "I used this answer as it was",
      edited: "I used it after changing it",
      wrong: "The answer was wrong or unhelpful",
    },
    failed: "Your rating couldn't be saved. Please try again.",
    title: "Answer feedback",
    intro: "How staff rated answers, per week. Only counts: no questions, answers or names.",
    tableLabel: "Ratings per week",
    week: "Week of",
    total: "Total",
    empty: "No ratings yet. Ratings appear here once staff click Used, Edited or Wrong under answers.",
  },
  rateLimit: {
    chat: (wait: string) => `You've asked a lot of questions in a short time. Please try again ${wait}.`,
    upload: (wait: string) => `You've uploaded a lot of files in a short time. Please try again ${wait}.`,
    /** "in about a minute", "in 12 minutes", "in about an hour", "in about 3 hours" */
    wait: (seconds: number) => {
      if (seconds <= 90) return "in about a minute";
      const minutes = Math.ceil(seconds / 60);
      if (minutes < 55) return `in ${minutes} minutes`;
      const hours = Math.max(1, Math.round(seconds / 3600));
      return hours === 1 ? "in about an hour" : `in about ${hours} hours`;
    },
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
