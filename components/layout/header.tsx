"use client";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function Header() {
  const now = new Date();
  const dateStr = `${DAYS[now.getDay()]}, ${MONTHS[now.getMonth()]} ${now.getDate()}`;

  return (
    <header className="px-6 pt-14 pb-2">
      <p className="text-text-subtle text-xs uppercase tracking-widest">{dateStr}</p>
      <h1 className="font-display text-3xl font-bold mt-1 tracking-tight">
        {getGreeting()}, Deepika
      </h1>
    </header>
  );
}
