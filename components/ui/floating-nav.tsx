"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { SPRING, haptic, pressTo } from "@/lib/motion";
import { cn } from "@/lib/cn";
import { IconHome, IconCycle, IconLotus, IconSerum, IconMove, IconMic, IconPlus } from "@/components/icons";

const TABS = [
  { href: "/", label: "Today", Icon: IconHome },
  { href: "/cycle", label: "Cycle", Icon: IconCycle },
  { href: "/wellness", label: "Mind", Icon: IconLotus },
  { href: "/skincare", label: "Skin", Icon: IconSerum },
  { href: "/fitness", label: "Move", Icon: IconMove },
] as const;

interface FloatingNavProps {
  onMicTap: () => void;
  onPlusTap: () => void;
}

/**
 * Floating pill nav — design spec §4. ＋ records food (only); mic = ask anything.
 * Tucks away on scroll-down, resurfaces on scroll-up.
 */
export function FloatingNav({ onMicTap, onPlusTap }: FloatingNavProps) {
  const pathname = usePathname();
  const [hidden, setHidden] = useState(false);
  const [prevPathname, setPrevPathname] = useState(pathname);
  // Shared ref so the scroll handler and the pathname-change effect stay in sync
  // across back/forward navigation and browser-managed scroll restoration.
  const lastYRef = useRef(0);

  useEffect(() => {
    lastYRef.current = window.scrollY; // seed on mount
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const y = Math.min(Math.max(window.scrollY, 0), max); // clamp iOS rubber-band
      if (Math.abs(y - lastYRef.current) < 6) return; // ignore momentum jitter
      setHidden(y > lastYRef.current && y > 80);
      lastYRef.current = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // On pathname change, set lastYRef to MAX_SAFE_INTEGER so that the browser's
  // scroll-restoration event (e.g. 0→800) is interpreted as "scrolling up" by
  // the handler (y > MAX is false), keeping the nav visible. The handler then
  // reseeds lastYRef to the real position via the normal path.
  useEffect(() => {
    lastYRef.current = Number.MAX_SAFE_INTEGER;
  }, [pathname]);

  // Never arrive on a page (or tab to the nav) with it hidden.
  // Derived-state reset: called during render, not in an effect, so no cascading-render lint issue.
  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    setHidden(false);
  }

  const circle =
    "flex h-[52px] w-[52px] flex-none items-center justify-center rounded-full shadow-float";

  return (
    <motion.nav
      animate={{ y: hidden ? "150%" : 0 }}
      transition={SPRING}
      onFocusCapture={() => setHidden(false)}
      className="fixed inset-x-0 bottom-4 z-50 flex items-center justify-center gap-2.5 px-4 pb-[env(safe-area-inset-bottom)]"
    >
      {/* ＋ — record food, nothing else */}
      <motion.button
        {...pressTo(0.94)}
        type="button"
        aria-label="Log food"
        className={cn(circle, "bg-elevated/85 backdrop-blur-md text-text-primary border border-border/60")}
        onClick={() => {
          haptic();
          onPlusTap();
        }}
      >
        <IconPlus size={21} strokeWidth={1.9} />
      </motion.button>

      {/* the pill */}
      <div className="flex items-center gap-0.5 rounded-full bg-elevated/85 backdrop-blur-md p-1 shadow-float border border-border/60">
        {TABS.map(({ href, label, Icon }) => {
          const active = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              aria-label={label}
              aria-current={active ? "page" : undefined}
              onClick={() => haptic()}
              className={cn(
                "flex h-[42px] w-[40px] items-center justify-center rounded-full transition-colors duration-200",
                active ? "bg-surface text-text-primary" : "text-text-subtle"
              )}
            >
              <Icon size={21} />
            </Link>
          );
        })}
      </div>

      {/* mic — ask anything */}
      <motion.button
        {...pressTo(0.94)}
        type="button"
        aria-label="Voice companion"
        className={cn(circle, "bg-accent/85 backdrop-blur-md text-accent-ink")}
        onClick={() => {
          haptic();
          onMicTap();
        }}
      >
        <IconMic size={20} strokeWidth={1.9} />
      </motion.button>
    </motion.nav>
  );
}
