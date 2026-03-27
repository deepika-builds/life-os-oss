"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/", label: "Today", icon: "◉" },
  { href: "/cycle", label: "Cycle", icon: "◐" },
  { href: "/wellness", label: "Wellness", icon: "☽" },
  { href: "/skincare", label: "Skin", icon: "✦" },
] as const;

interface NavBarProps {
  onMicTap?: () => void;
}

export function NavBar({ onMicTap }: NavBarProps) {
  const pathname = usePathname();

  return (
    <nav className="fixed bottom-0 left-0 right-0 bg-white/90 backdrop-blur-lg border-t border-border px-4 py-3 flex justify-around items-end z-50">
      {NAV_ITEMS.slice(0, 2).map((item) => {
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

      {/* Center mic button */}
      <button
        onClick={onMicTap}
        className="flex flex-col items-center gap-0.5 -mt-4"
      >
        <div className="w-14 h-14 rounded-full bg-text-primary flex items-center justify-center shadow-lg active:scale-95 transition-transform">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" x2="12" y1="19" y2="22" />
          </svg>
        </div>
      </button>

      {NAV_ITEMS.slice(2).map((item) => {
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
