"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/", label: "Today", icon: "◉" },
  { href: "/log-food", label: "Log", icon: "+" },
  { href: "/health-profile", label: "Profile", icon: "♡" },
] as const;

export function NavBar() {
  const pathname = usePathname();

  return (
    <nav className="fixed bottom-0 left-0 right-0 bg-white/90 backdrop-blur-lg border-t border-border px-6 py-3 flex justify-around items-center z-50">
      {NAV_ITEMS.map((item) => {
        const isActive = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`flex flex-col items-center gap-0.5 text-[10px] uppercase tracking-widest transition-all duration-200 ${
              isActive ? "text-text-primary" : "text-text-subtle"
            }`}
          >
            <span className={`text-lg transition-transform duration-200 ${isActive ? "scale-110" : ""}`}>
              {item.icon}
            </span>
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
