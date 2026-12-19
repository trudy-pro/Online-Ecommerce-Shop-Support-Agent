import type { Metadata } from "next";
import { Suspense } from "react";
import { AiModeBanner } from "@/components/ai-mode-banner";
import { AppHeader } from "@/components/app-header";
import { messages } from "@/config/messages";
import "./globals.css";

export const metadata: Metadata = {
  title: messages.appName,
  description: "Internal support assistant",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: browser extensions (e.g. ColorZilla adds
    // cz-shortcut-listen) write attributes onto <html> and <body> before React
    // loads. This ignores attribute differences on these two tags only; content
    // mismatches inside them are still reported.
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <body className="min-h-full flex flex-col bg-zinc-50 dark:bg-zinc-950" suppressHydrationWarning>
        <Suspense fallback={null}>
          <AiModeBanner />
        </Suspense>
        <Suspense fallback={null}>
          <AppHeader />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
