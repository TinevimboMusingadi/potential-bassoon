import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "./globals.css";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata, Viewport } from "next";
import { AgentDock } from "@/components/AgentDock";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { Providers } from "@/design/providers";
import { ChromeGate } from "@/visuals/live/ChromeGate";
import { LiveGhost } from "@/visuals/live/LiveGhost";

export const metadata: Metadata = {
  title: { default: "musika AI · The marketplace your agent shops for you", template: "%s · musika AI" },
  description:
    "A voice-first marketplace. Tell your agent what you want; it finds it, negotiates with the shop's agent, and only pays when you approve.",
  applicationName: "musika AI",
  appleWebApp: { capable: true, title: "musika", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/icon.svg", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAFAF9" },
    { media: "(prefers-color-scheme: dark)", color: "#0A0A0B" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="min-h-dvh">
        <Providers>
          <a
            href="#main"
            className="sr-only z-50 rounded-full bg-accent px-4 py-2 text-accent-fg focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
          >
            Skip to content
          </a>
          <ChromeGate>
            <SiteHeader />
          </ChromeGate>
          <main id="main">{children}</main>
          <ChromeGate embed="hide">
            <SiteFooter />
            <AgentDock />
          </ChromeGate>
          {/* the agent's ghost cursor, driven by live ui.action events (D-026) */}
          <LiveGhost />
        </Providers>
      </body>
    </html>
  );
}
