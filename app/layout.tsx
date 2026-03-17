import type { Metadata, Viewport } from "next";
import "./globals.css";
import { NavBar } from "@/components/layout/nav-bar";
export const metadata: Metadata = {
  title: "Life OS",
  description: "Deepika's personal health & wellness dashboard",
  manifest: "/manifest.json",
};
export const viewport: Viewport = {
  width: "device-width", initialScale: 1, maximumScale: 1, themeColor: "#FAFAFA",
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen pb-20">
        {children}
        <NavBar />
      </body>
    </html>
  );
}
