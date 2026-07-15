"use client";

import { useState } from "react";

/**
 * An editable numeric tile (vitals + targets). Shows a units-aware `display`
 * string; tapping reveals a metric number input that commits on blur/Enter.
 * Editing is always in the stored unit (kg/cm/kcal/…) — the `unit` hint labels
 * it — while `display` may render a converted value (e.g. imperial) via lib/units.
 */
export function EditTile({
  label,
  display,
  raw,
  unit,
  step = 1,
  onCommit,
}: {
  label: string;
  display: string;
  raw: number;
  unit: string;
  step?: number;
  onCommit: (value: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const start = () => {
    setDraft(raw > 0 ? String(raw) : "");
    setEditing(true);
  };
  const commit = () => {
    setEditing(false);
    const n = parseFloat(draft);
    if (Number.isFinite(n) && n >= 0 && n !== raw) onCommit(n);
  };

  return (
    <div className="rounded-2xl border border-border p-3">
      <div className="caps-label !text-[9.5px]">{label}</div>
      {editing ? (
        <div className="mt-1 flex items-baseline gap-1">
          <input
            autoFocus
            type="number"
            inputMode="decimal"
            step={step}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") setEditing(false);
            }}
            aria-label={`${label} (${unit})`}
            className="w-full min-w-0 bg-transparent font-display text-[17px] font-bold tnum outline-none"
          />
          <span className="flex-none text-[10px] font-semibold text-text-subtle">{unit}</span>
        </div>
      ) : (
        <button
          type="button"
          onClick={start}
          aria-label={`Edit ${label}`}
          className="mt-1 block w-full text-left font-display text-[17px] font-bold tnum"
        >
          {display}
        </button>
      )}
    </div>
  );
}
