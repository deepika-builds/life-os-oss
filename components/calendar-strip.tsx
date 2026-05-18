"use client";

import { useRef, useEffect } from "react";
import { localDateString } from "@/lib/date";

const DAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function toDateStr(date: Date): string {
  return localDateString(date);
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

interface CalendarStripProps {
  selectedDate: string;
  onDateChange: (date: string) => void;
}

export function CalendarStrip({ selectedDate, onDateChange }: CalendarStripProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const todayStr = toDateStr(new Date());

  const dates: Date[] = [];
  for (let i = 60; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    d.setHours(12, 0, 0, 0);
    dates.push(d);
  }

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const selectedIdx = dates.findIndex((d) => toDateStr(d) === selectedDate);
    if (selectedIdx >= 0) {
      const cellWidth = 52;
      const offset = selectedIdx * cellWidth - el.clientWidth / 2 + cellWidth / 2;
      el.scrollLeft = Math.max(0, offset);
    }
  }, []);

  const currentDate = new Date(selectedDate + "T12:00:00");

  return (
    <header className="pt-14 pb-2">
      <div className="px-6 mb-3">
        <p className="text-text-subtle text-xs uppercase tracking-widest">
          {MONTHS[currentDate.getMonth()]} {currentDate.getFullYear()}
        </p>
        <h1 className="font-display text-2xl font-bold mt-0.5 tracking-tight">
          {selectedDate === todayStr
            ? `${getGreeting()}, Deepika`
            : `${DAYS_SHORT[currentDate.getDay()]}, ${MONTHS[currentDate.getMonth()]} ${currentDate.getDate()}`}
        </h1>
      </div>

      <div
        ref={scrollRef}
        className="flex gap-2 overflow-x-auto px-6 pb-2 scrollbar-hide"
        style={{ scrollBehavior: "smooth", WebkitOverflowScrolling: "touch" }}
      >
        {dates.map((date) => {
          const dateStr = toDateStr(date);
          const isSelected = dateStr === selectedDate;
          const isToday = dateStr === todayStr;

          return (
            <button
              key={dateStr}
              onClick={() => onDateChange(dateStr)}
              className={`flex flex-col items-center gap-1 min-w-[44px] py-2.5 px-1.5 rounded-2xl transition-all duration-200 shrink-0 ${
                isSelected
                  ? "bg-text-primary"
                  : "active:scale-95"
              }`}
            >
              <span
                className={`text-[10px] uppercase tracking-wider ${
                  isSelected ? "text-white/70" : "text-text-subtle"
                }`}
              >
                {DAYS_SHORT[date.getDay()]}
              </span>
              <span
                className={`text-base font-semibold ${
                  isSelected ? "text-white" : "text-text-secondary"
                }`}
              >
                {date.getDate()}
              </span>
              {isToday && !isSelected && (
                <div className="w-1 h-1 rounded-full bg-text-primary" />
              )}
              {isSelected && isToday && (
                <div className="w-1 h-1 rounded-full bg-white/70" />
              )}
            </button>
          );
        })}
      </div>
    </header>
  );
}
