"use client";

import { useState, useEffect } from "react";

interface PinLockProps {
  children: React.ReactNode;
}

const PIN = "1234"; // Will be moved to a setting later

export function PinLock({ children }: PinLockProps) {
  const [unlocked, setUnlocked] = useState(false);
  const [input, setInput] = useState("");
  const [error, setError] = useState(false);

  // Check if already unlocked this session
  useEffect(() => {
    if (sessionStorage.getItem("lifeos-unlocked") === "true") {
      setUnlocked(true);
    }
  }, []);

  const handleSubmit = () => {
    if (input === PIN) {
      setUnlocked(true);
      sessionStorage.setItem("lifeos-unlocked", "true");
    } else {
      setError(true);
      setInput("");
      setTimeout(() => setError(false), 1000);
    }
  };

  if (unlocked) return <>{children}</>;

  return (
    <div className="min-h-screen bg-bg flex flex-col items-center justify-center gap-6 px-6">
      <h1 className="text-2xl font-semibold">Life OS</h1>
      <p className="text-text-subtle text-sm">Enter PIN to unlock</p>
      <div className="flex gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className={`w-4 h-4 rounded-full transition-colors ${
              i < input.length
                ? error
                  ? "bg-status-red"
                  : "bg-text-primary"
                : "bg-gray-200"
            }`}
          />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-4 mt-4">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, null, 0, "⌫"].map((key, idx) => {
          if (key === null) return <div key={idx} />;
          return (
            <button
              key={idx}
              onClick={() => {
                if (key === "⌫") {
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
                        setTimeout(() => setError(false), 1000);
                      }
                    }, 100);
                  }
                }
              }}
              className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center text-xl font-medium active:bg-gray-200 transition-colors"
            >
              {key}
            </button>
          );
        })}
      </div>
    </div>
  );
}
