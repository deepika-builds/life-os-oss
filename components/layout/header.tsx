"use client";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function formatDate(date: Date): string {
  return `${DAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

function toDateStr(date: Date): string {
  return date.toISOString().split("T")[0];
}

interface HeaderProps {
  selectedDate?: string; // YYYY-MM-DD
  onDateChange?: (date: string) => void;
}

export function Header({ selectedDate, onDateChange }: HeaderProps) {
  const today = toDateStr(new Date());
  const current = selectedDate ?? today;
  const isToday = current === today;
  const currentDate = new Date(current + "T12:00:00"); // noon to avoid timezone issues

  const goBack = () => {
    const prev = new Date(currentDate);
    prev.setDate(prev.getDate() - 1);
    onDateChange?.(toDateStr(prev));
  };

  const goForward = () => {
    if (isToday) return;
    const next = new Date(currentDate);
    next.setDate(next.getDate() + 1);
    onDateChange?.(toDateStr(next));
  };

  return (
    <header className="px-6 pt-14 pb-2">
      {onDateChange ? (
        <>
          <div className="flex items-center gap-3">
            <button
              onClick={goBack}
              className="w-8 h-8 flex items-center justify-center rounded-xl bg-surface text-text-secondary active:scale-95 transition-transform"
              aria-label="Previous day"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M10 12L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>
            <div className="flex-1 text-center">
              <p className="text-text-subtle text-xs uppercase tracking-widest">
                {isToday ? "Today" : formatDate(currentDate)}
              </p>
            </div>
            <button
              onClick={goForward}
              disabled={isToday}
              className={`w-8 h-8 flex items-center justify-center rounded-xl bg-surface transition-transform ${
                isToday ? "text-text-subtle/30 cursor-default" : "text-text-secondary active:scale-95"
              }`}
              aria-label="Next day"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M6 4L10 8L6 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>
          </div>
          <h1 className="font-display text-3xl font-bold mt-1 tracking-tight text-center">
            {isToday ? `${getGreeting()}, Deepika` : formatDate(currentDate)}
          </h1>
        </>
      ) : (
        <>
          <p className="text-text-subtle text-xs uppercase tracking-widest">{formatDate(new Date())}</p>
          <h1 className="font-display text-3xl font-bold mt-1 tracking-tight">
            {getGreeting()}, Deepika
          </h1>
        </>
      )}
    </header>
  );
}
