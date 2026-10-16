import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DM_Sans, Geist_Mono } from "next/font/google";
import { authHintScript } from "@/lib/auth-hint";
import { DESCRIPTION, KEYWORDS, SEO_TITLE, SITE_NAME, SITE_URL } from "@/lib/site";
import { Providers } from "./providers";
import "./globals.css";

// next/font self-hosts the font files at build time, so visitors' browsers
// never contact Google.
const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"], axes: ["opsz"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SEO_TITLE, template: `%s · ${SITE_NAME}` },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: KEYWORDS,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: SEO_TITLE,
    description: DESCRIPTION,
    url: "/",
    locale: "en_US",
  },
  twitter: { card: "summary_large_image", title: SEO_TITLE, description: DESCRIPTION },
  robots: { index: true, follow: true },
  formatDetection: { telephone: false, email: false, address: false },
};

const API_ORIGIN = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080").origin;
  } catch {
    return "http://localhost:8080";
  }
})();

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${dmSans.variable} ${geistMono.variable} h-full antialiased`}>
      <head>
        {/* Open the API connection early: pages check the session with it. */}
        <link rel="preconnect" href={API_ORIGIN} crossOrigin="use-credentials" />
        {/* The theme follows the system setting; forget a choice saved by the old theme switch. */}
        <script dangerouslySetInnerHTML={{ __html: `try{localStorage.removeItem("keen-theme")}catch(e){}` }} />
        {/* Signed-in visitors see "Go to dashboard" from the first paint (see lib/auth-hint). */}
        <script dangerouslySetInnerHTML={{ __html: authHintScript }} />
      </head>
      <body className="flex min-h-full flex-col font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
