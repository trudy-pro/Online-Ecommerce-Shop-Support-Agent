import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Support Assistant",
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
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
