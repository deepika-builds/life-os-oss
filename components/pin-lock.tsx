"use client";

import { useState, useEffect } from "react";

interface PinLockProps {
  children: React.ReactNode;
}

const PIN = "1234";

export function PinLock({ children }: PinLockProps) {
  const [unlocked, setUnlocked] = useState(false);
  const [input, setInput] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => {
    if (sessionStorage.getItem("lifeos-unlocked") === "true") {
      setUnlocked(true);
    }
  }, []);

  if (unlocked) return <>{children}</>;

  return (
    <div className="min-h-screen bg-bg flex flex-col items-center justify-center gap-8 px-6">
      <div className="text-center">
        <h1 className="font-display text-4xl font-bold tracking-tight">Life OS</h1>
        <p className="text-text-subtle text-xs uppercase tracking-widest mt-2">Enter PIN</p>
      </div>
      <div className="flex gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className={`w-3 h-3 rounded-full transition-all duration-200 ${
              i < input.length
                ? error
                  ? "bg-status-red scale-125"
                  : "bg-text-primary scale-110"
                : "bg-border"
            }`}
          />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-4">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, null, 0, "\u232B"].map((key, idx) => {
          if (key === null) return <div key={idx} />;
          return (
            <button
              key={idx}
              onClick={() => {
                if (key === "\u232B") {
                  setInput((prev) => prev.slice(0, -1));
                } else {
                  const next = input + String(key);
                  setInput(next);
                  if (next.length === 4) {
                    setTimeout(() => {
                      if (next === PIN) {
                        setUnlocked(true);
                        sessionStorage.setItem("lifeos-unlocked", "true");
                      } else {
                        setError(true);
                        setInput("");
                        setTimeout(() => setError(false), 800);
                      }
                    }, 100);
                  }
                }
              }}
              className="w-16 h-16 rounded-full bg-surface flex items-center justify-center text-xl font-medium active:scale-95 transition-all duration-150"
            >
              {key}
            </button>
          );
        })}
      </div>
    </div>
  );
}
