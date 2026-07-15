import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppShell } from "@/components/app-shell";
import { ThemeProvider } from "@/components/theme-provider";
import { MotionProvider } from "@/components/motion-provider";
import { ToastProvider } from "@/components/ui/toast";
import { themeBootScript } from "@/lib/theme-core";

export const metadata: Metadata = {
  title: "Life OS",
  description: "Personal health & wellness dashboard",
  manifest: "/manifest.json",
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  // System dark-mode gets a near-black status bar (no white strip on iOS PWA).
  // The manual-override case (user picks dark on a light OS) would need a runtime
  // <meta name="theme-color"> update inside ThemeProvider's apply() — deferred.
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
  ],
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body className="min-h-screen pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
        <ThemeProvider>
          <MotionProvider>
            <ToastProvider>
              <AppShell>{children}</AppShell>
            </ToastProvider>
          </MotionProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
