import type { Metadata, Viewport } from "next";
import "./globals.css";
import { NavBar } from "@/components/layout/nav-bar";
import { PinLock } from "@/components/pin-lock";

export const metadata: Metadata = {
  title: "Life OS",
  description: "Deepika's personal health & wellness dashboard",
  manifest: "/manifest.json",
};
export const viewport: Viewport = {
  width: "device-width", initialScale: 1, maximumScale: 1, themeColor: "#FFFFFF",
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen pb-20">
        <PinLock>
          {children}
          <NavBar />
        </PinLock>
      </body>
    </html>
  );
}
