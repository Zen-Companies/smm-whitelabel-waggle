import type { Metadata } from "next";
import { Inter, Outfit } from "next/font/google";
import { PostHogIdentity } from "@/components/app/posthog-identity";
import { THEME_BOOT_SCRIPT } from "@/components/app/theme";
import { APP_DESCRIPTION } from "@/lib/seo";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

// docs/design.md §3: Outfit for headings and the wordmark, Inter for everything else.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});
const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

export const metadata: Metadata = {
  title: { default: "Waggle", template: "%s · Waggle" },
  description: APP_DESCRIPTION,
  // The app is never in search (gowaggle.ai is the public site); also sent as X-Robots-Tag.
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // data-theme is set before paint by the boot script (light, dark or the device's choice),
    // so React must not warn that the server didn't render it.
    <html
      lang="en"
      className={`${inter.variable} ${outfit.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">
        {children}
        {/* PostHog (production only): the person is the Supabase user id, nothing else. */}
        <PostHogIdentity />
        {/* Vercel Web Analytics (Walter, 6 Dec): visits per ad (UTMs), pages, browsers. Cookieless. */}
        <Analytics />
      </body>
    </html>
  );
}
