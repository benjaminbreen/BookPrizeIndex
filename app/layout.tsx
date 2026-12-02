import type { Metadata } from "next";
import localFont from "next/font/local";
import { PrivacyFriendlyAnalytics } from "@/components/privacy-friendly-analytics";
import { SiteShell } from "@/components/site-shell";
import { SupportPromptProvider } from "@/components/support-prompt";
import { ToastRegion } from "@/components/toast-region";
import { getSiteUrl, SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";
import { DEFAULT_SOCIAL_IMAGE } from "@/lib/site-metadata";
import "./globals.css";

// Fonts are kept in app/fonts (Latin subset, from Google Fonts, SIL Open Font License)
// so builds never depend on fetching them. See app/fonts/README.md.
const AtkinsonHyperlegibleNext = localFont({
  src: "./fonts/atkinson-hyperlegible-next.woff2",
  weight: "400 700",
  variable: "--font-sans",
  display: "swap",
  adjustFontFallback: false,
});

const Newsreader = localFont({
  src: "./fonts/newsreader.woff2",
  weight: "300 600",
  variable: "--font-serif",
  display: "swap",
  adjustFontFallback: false,
});

const AtkinsonHyperlegibleMono = localFont({
  src: "./fonts/atkinson-hyperlegible-mono.woff2",
  weight: "400 500",
  variable: "--font-mono",
  display: "swap",
  adjustFontFallback: false,
});

const PublicSans = localFont({
  src: "./fonts/public-sans.woff2",
  weight: "400 600",
  variable: "--font-number",
  display: "swap",
  adjustFontFallback: false,
});

const IMFellEnglish = localFont({
  src: "./fonts/im-fell-english.woff2",
  weight: "400",
  variable: "--font-fell",
  display: "swap",
  adjustFontFallback: false,
});

const IMFellEnglishSC = localFont({
  src: "./fonts/im-fell-english-sc.woff2",
  weight: "400",
  variable: "--font-fell-sc",
  display: "swap",
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  metadataBase: getSiteUrl(),
  title: SITE_NAME,
  description: SITE_DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    images: [DEFAULT_SOCIAL_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    images: [DEFAULT_SOCIAL_IMAGE.url],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${AtkinsonHyperlegibleNext.variable} ${Newsreader.variable} ${AtkinsonHyperlegibleMono.variable} ${PublicSans.variable} ${IMFellEnglish.variable} ${IMFellEnglishSC.variable}`}>
      <body className="font-[var(--font-sans)]">
        <SupportPromptProvider>
          <SiteShell>{children}</SiteShell>
        </SupportPromptProvider>
        <ToastRegion />
        <PrivacyFriendlyAnalytics />
      </body>
    </html>
  );
}
