import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { LiveProvider } from "@/components/live";
import { TopBar } from "@/components/top-bar";
import { authEnabled, SESSION_COOKIE, validSession } from "@/lib/auth";
import { liveStatus } from "@/lib/live";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "VictoriaBid Auto", template: "%s · VictoriaBid Auto" },
  description: "Finds, scores, prices and drafts groundskeeping and landscaping bids in Greater Victoria, BC. You approve; it does the rest.",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eef4fb" },
    { media: "(prefers-color-scheme: dark)", color: "#101726" },
  ],
};

// Follow the system colour scheme before first paint, so there is no flash.
const themeScript = `try{if(matchMedia('(prefers-color-scheme: dark)').matches)document.documentElement.classList.add('dark')}catch(e){}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Signed-out visitors (the login page) get no data in the page.
  const signedIn = !authEnabled() || validSession((await cookies()).get(SESSION_COOKIE)?.value);
  const initial = signedIn ? await liveStatus().catch(() => null) : null;
  return (
    <html lang="en-CA" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-dvh">
        <div className="aurora" aria-hidden><i /><i /><i /><i /></div>
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-full focus:bg-card focus:px-4 focus:py-2 focus:shadow">
          Skip to content
        </a>
        <LiveProvider initial={initial}>
          <Suspense fallback={<div className="h-16" />}>
            <TopBar signOut={authEnabled()} />
          </Suspense>
          <main id="main" className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
            {children}
          </main>
        </LiveProvider>
      </body>
    </html>
  );
}
