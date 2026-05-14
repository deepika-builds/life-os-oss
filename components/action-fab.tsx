"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";

const FAB_OPTIONS = [
  {
    label: "Search",
    tab: "search",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
      </svg>
    ),
  },
  {
    label: "Type",
    tab: "manual",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 7V4h16v3" />
        <path d="M9 20h6" />
        <path d="M12 4v16" />
      </svg>
    ),
  },
  {
    label: "Camera",
    tab: "photo",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
        <circle cx="12" cy="13" r="3" />
      </svg>
    ),
  },
];

interface ActionFabProps {
  selectedDate?: string;
}

export function ActionFab({ selectedDate }: ActionFabProps) {
  const [open, setOpen] = useState(false);
  const router = useRouter();

  const handleOption = (tab: string) => {
    setOpen(false);
    const params = new URLSearchParams({ tab });
    if (selectedDate) params.set("date", selectedDate);
    router.push(`/log-food?${params.toString()}`);
  };

  return (
    <>
      {/* Backdrop */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 bg-black/30 z-40"
            onClick={() => setOpen(false)}
          />
        )}
      </AnimatePresence>

      <div className="fixed bottom-24 right-5 z-50 flex flex-col items-end gap-3">
        {/* Options */}
        <AnimatePresence>
          {open &&
            FAB_OPTIONS.map((opt, i) => (
              <motion.button
                key={opt.tab}
                initial={{ opacity: 0, y: 20, scale: 0.8 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.8 }}
                transition={{
                  type: "spring",
                  stiffness: 300,
                  damping: 20,
                  delay: (FAB_OPTIONS.length - 1 - i) * 0.03,
                }}
                onClick={() => handleOption(opt.tab)}
                className="flex items-center gap-2"
              >
                <span className="text-xs font-medium text-text-secondary bg-white px-3 py-1.5 rounded-lg shadow-sm">
                  {opt.label}
                </span>
                <div className="w-11 h-11 rounded-full bg-white flex items-center justify-center shadow-md text-text-primary">
                  {opt.icon}
                </div>
              </motion.button>
            ))}
        </AnimatePresence>

        {/* Main FAB button */}
        <motion.button
          onClick={() => setOpen(!open)}
          className="w-14 h-14 rounded-full bg-text-primary flex items-center justify-center shadow-lg text-white"
          whileTap={{ scale: 0.95 }}
        >
          <motion.span
            animate={{ rotate: open ? 45 : 0 }}
            transition={{ duration: 0.2 }}
            className="text-2xl leading-none font-light"
          >
            +
          </motion.span>
        </motion.button>
      </div>
    </>
  );
}
