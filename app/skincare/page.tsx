"use client";

import { useState, useEffect } from "react";
import type { AMProduct, PMProduct } from "@/lib/skincare";

const AM_STEPS: { product: AMProduct; label: string }[] = [
  { product: "Salicylic Acid Wash", label: "Salicylic Acid Face Wash" },
  { product: "Toner", label: "Toner" },
  { product: "Hyaluronic Acid", label: "Hyaluronic Acid" },
  { product: "Moisturizer", label: "Moisturizer" },
  { product: "Sunscreen", label: "Sunscreen" },
];

const PM_STEPS: { product: PMProduct; label: string }[] = [
  { product: "Cleanser", label: "Cleanser" },
  { product: "Toner", label: "Toner" },
  { product: "Serum", label: "Serum" },
  { product: "Treatment", label: "Treatment" },
  { product: "Moisturizer", label: "Moisturizer" },
];

interface CalendarDay {
  date: string;
  status: "both" | "partial" | "none";
}

interface SkincareData {
  entry: {
    amProducts: AMProduct[];
    pmProducts: PMProduct[];
    amDone: boolean;
    pmDone: boolean;
    skinNotes: string;
  } | null;
  streaks: { amStreak: number; pmStreak: number };
  calendar: CalendarDay[];
}

export default function SkincarePage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [streaks, setStreaks] = useState({ amStreak: 0, pmStreak: 0 });
  const [calendar, setCalendar] = useState<CalendarDay[]>([]);

  // Form state
  const [amProducts, setAmProducts] = useState<AMProduct[]>([]);
  const [pmProducts, setPmProducts] = useState<PMProduct[]>([]);
  const [skinNotes, setSkinNotes] = useState("");

  useEffect(() => {
    fetch("/api/skincare")
      .then((r) => r.json())
      .then((data: SkincareData) => {
        if (data.entry) {
          setAmProducts(data.entry.amProducts || []);
          setPmProducts(data.entry.pmProducts || []);
          setSkinNotes(data.entry.skinNotes || "");
        }
        setStreaks(data.streaks);
        setCalendar(data.calendar || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const toggleAM = (product: AMProduct) => {
    setAmProducts((prev) =>
      prev.includes(product) ? prev.filter((p) => p !== product) : [...prev, product]
    );
    setSaved(false);
  };

  const togglePM = (product: PMProduct) => {
    setPmProducts((prev) =>
      prev.includes(product) ? prev.filter((p) => p !== product) : [...prev, product]
    );
    setSaved(false);
  };

  const handleSave = async () => {
    setSaving(true);
    setSaved(false);
    try {
      await fetch("/api/skincare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amProducts,
          pmProducts,
          amDone: amProducts.length === AM_STEPS.length,
          pmDone: pmProducts.length === PM_STEPS.length,
          skinNotes,
        }),
      });
      setSaved(true);
    } catch {
      // silently fail
    } finally {
      setSaving(false);
    }
  };

  // Build calendar grid for current month
  const buildMonthGrid = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const calendarMap = new Map(calendar.map((d) => [d.date, d.status]));
    const days: { day: number; status: "both" | "partial" | "none" | "empty" }[] = [];

    // Padding for first row
    for (let i = 0; i < firstDay; i++) {
      days.push({ day: 0, status: "empty" });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const status = calendarMap.get(dateStr) ?? "none";
      days.push({ day: d, status });
    }

    return days;
  };

  if (loading) {
    return (
      <main className="px-5 pb-28">
        <header className="px-6 pt-14 pb-2">
          <p className="text-text-subtle text-xs uppercase tracking-widest">Skincare</p>
          <h1 className="font-display text-3xl font-bold mt-1 tracking-tight">Your Routine</h1>
        </header>
        <div className="flex items-center justify-center h-64">
          <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
        </div>
      </main>
    );
  }

  const monthDays = buildMonthGrid();
  const monthName = new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" });

  return (
    <main className="px-5 pb-28">
      <header className="px-6 pt-14 pb-2">
        <p className="text-text-subtle text-xs uppercase tracking-widest">Skincare</p>
        <h1 className="font-display text-3xl font-bold mt-1 tracking-tight">Your Routine</h1>
      </header>

      <div className="space-y-4 mt-4">
        {/* Streaks */}
        <div className="flex gap-3">
          <div className="flex-1 bg-surface rounded-2xl p-4 text-center">
            <p className="text-text-subtle text-[10px] uppercase tracking-widest">AM Streak</p>
            <p className="font-display text-2xl font-bold mt-1">{streaks.amStreak}</p>
            <p className="text-text-subtle text-xs">days</p>
          </div>
          <div className="flex-1 bg-surface rounded-2xl p-4 text-center">
            <p className="text-text-subtle text-[10px] uppercase tracking-widest">PM Streak</p>
            <p className="font-display text-2xl font-bold mt-1">{streaks.pmStreak}</p>
            <p className="text-text-subtle text-xs">days</p>
          </div>
        </div>

        {/* AM Routine */}
        <div className="bg-surface rounded-2xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs text-text-subtle uppercase tracking-widest">AM Routine</h2>
            <span className="text-xs text-text-subtle">
              {amProducts.length}/{AM_STEPS.length}
            </span>
          </div>
          <div className="space-y-1">
            {AM_STEPS.map(({ product, label }, i) => {
              const checked = amProducts.includes(product);
              return (
                <button
                  key={product}
                  onClick={() => toggleAM(product)}
                  className="w-full flex items-center gap-3 py-3 px-3 rounded-xl transition-all active:scale-[0.98] hover:bg-white/50"
                >
                  <div
                    className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-semibold transition-all ${
                      checked
                        ? "bg-status-green text-white"
                        : "bg-white text-text-subtle border border-border"
                    }`}
                  >
                    {checked ? "✓" : i + 1}
                  </div>
                  <span
                    className={`text-sm transition-all ${
                      checked ? "text-text-subtle line-through" : "text-text-primary"
                    }`}
                  >
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* PM Routine */}
        <div className="bg-surface rounded-2xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs text-text-subtle uppercase tracking-widest">PM Routine</h2>
            <span className="text-xs text-text-subtle">
              {pmProducts.length}/{PM_STEPS.length}
            </span>
          </div>
          <div className="space-y-1">
            {PM_STEPS.map(({ product, label }, i) => {
              const checked = pmProducts.includes(product);
              return (
                <button
                  key={product}
                  onClick={() => togglePM(product)}
                  className="w-full flex items-center gap-3 py-3 px-3 rounded-xl transition-all active:scale-[0.98] hover:bg-white/50"
                >
                  <div
                    className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-semibold transition-all ${
                      checked
                        ? "bg-status-green text-white"
                        : "bg-white text-text-subtle border border-border"
                    }`}
                  >
                    {checked ? "✓" : i + 1}
                  </div>
                  <span
                    className={`text-sm transition-all ${
                      checked ? "text-text-subtle line-through" : "text-text-primary"
                    }`}
                  >
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Skin Notes */}
        <div className="bg-surface rounded-2xl p-5">
          <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-2">Skin Notes</h2>
          <textarea
            value={skinNotes}
            onChange={(e) => { setSkinNotes(e.target.value); setSaved(false); }}
            placeholder="Any breakouts, irritation, or changes..."
            rows={3}
            className="w-full bg-white rounded-xl p-3 text-sm text-text-primary placeholder:text-text-subtle/50 resize-none focus:outline-none focus:ring-1 focus:ring-border"
          />
        </div>

        {/* Monthly Calendar */}
        <div className="bg-surface rounded-2xl p-5">
          <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-3">{monthName}</h2>
          <div className="grid grid-cols-7 gap-1 mb-2">
            {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
              <div key={i} className="text-center text-[10px] text-text-subtle font-medium py-1">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {monthDays.map((day, i) => {
              if (day.status === "empty") {
                return <div key={i} className="aspect-square" />;
              }
              const isToday = day.day === new Date().getDate();
              return (
                <div
                  key={i}
                  className={`aspect-square rounded-lg flex items-center justify-center text-xs font-medium transition-all ${
                    day.status === "both"
                      ? "bg-status-green/20 text-status-green"
                      : day.status === "partial"
                      ? "bg-status-amber/20 text-status-amber"
                      : "bg-white text-text-subtle"
                  } ${isToday ? "ring-1 ring-text-primary" : ""}`}
                >
                  {day.day}
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-center gap-4 mt-3">
            <div className="flex items-center gap-1.5">
              <div className="w-2.5 h-2.5 rounded-sm bg-status-green/20" />
              <span className="text-[10px] text-text-subtle">Both</span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-2.5 h-2.5 rounded-sm bg-status-amber/20" />
              <span className="text-[10px] text-text-subtle">Partial</span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-2.5 h-2.5 rounded-sm bg-white" />
              <span className="text-[10px] text-text-subtle">Skipped</span>
            </div>
          </div>
        </div>

        {/* Save Button */}
        <button
          onClick={handleSave}
          disabled={saving}
          className={`w-full py-4 rounded-2xl font-semibold text-sm transition-all active:scale-[0.98] ${
            saved
              ? "bg-status-green text-white"
              : "bg-text-primary text-white disabled:opacity-50"
          }`}
        >
          {saving ? "Saving..." : saved ? "Saved" : "Save Routine"}
        </button>
      </div>
    </main>
  );
}
