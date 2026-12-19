/** Shared Tailwind classes, so every screen looks the same. */
export const ui = {
  page: "mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-6 py-12",
  widePage: "mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-10",
  card: "rounded-xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900",
  title: "text-2xl font-semibold tracking-tight",
  subtitle: "text-lg font-semibold",
  muted: "text-sm text-zinc-600 dark:text-zinc-400",
  label: "text-sm font-medium",
  input:
    "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 dark:border-zinc-700 dark:bg-zinc-950 dark:focus:border-zinc-300",
  button:
    "inline-flex items-center justify-center rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300",
  link: "text-sm font-medium underline underline-offset-4 hover:text-zinc-600 dark:hover:text-zinc-300",
  error: "rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200",
  success: "rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800 dark:bg-green-950 dark:text-green-200",
} as const;
