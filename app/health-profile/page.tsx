"use client";

import { useState, useEffect } from "react";

// Gate client-side error logging behind dev so production builds don't ship
// console noise. lib/ is off-limits, so this lives inline.
function logError(...args: unknown[]) {
  if (process.env.NODE_ENV !== "production") {
    console.error(...args);
  }
}

const FIELDS = [
  { key: "weight", label: "Weight", unit: "kg" },
  { key: "height", label: "Height", unit: "cm" },
  { key: "age", label: "Age", unit: "years" },
  { key: "bodyFatPercent", label: "Body Fat", unit: "%" },
  { key: "muscleMass", label: "Muscle Mass", unit: "kg" },
  { key: "tdee", label: "TDEE", unit: "kcal" },
  { key: "calorieTarget", label: "Calorie Target", unit: "kcal" },
  { key: "proteinTarget", label: "Protein Target", unit: "g" },
  { key: "satFatLimit", label: "Sat Fat Limit", unit: "g" },
  { key: "stepGoal", label: "Step Goal", unit: "steps" },
  { key: "targetWeight", label: "Target Weight", unit: "kg" },
  { key: "targetBodyFatPercent", label: "Target Body Fat", unit: "%" },
] as const;

export default function HealthProfilePage() {
  const [profile, setProfile] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetch("/api/health-profile")
      .then((r) => (r.ok ? r.json() : {}))
      .then((data: Record<string, number>) => {
        const values: Record<string, number> = {};
        for (const f of FIELDS) {
          values[f.key] = data[f.key] ?? 0;
        }
        setProfile(values);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/health-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profile),
      });
      if (res.ok) {
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      }
    } catch (error) {
      logError("Save failed:", error);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <main className="px-6 pt-12">
        <p className="text-text-subtle">Loading...</p>
      </main>
    );
  }

  return (
    <main className="px-6 pt-12 pb-24">
      <h1 className="text-2xl font-semibold mb-6">Health Profile</h1>

      {saved && (
        <div className="bg-status-green/10 text-status-green border border-status-green/20 rounded-lg p-3 mb-4 text-sm font-medium text-center">
          Profile saved
        </div>
      )}

      <div className="space-y-4">
        {FIELDS.map((field) => (
          <div key={field.key} className="flex items-center gap-3">
            <label className="text-sm w-32 text-text-subtle">{field.label}</label>
            <input
              type="number"
              value={profile[field.key] || ""}
              onChange={(e) =>
                setProfile((prev) => ({
                  ...prev,
                  [field.key]: Number(e.target.value),
                }))
              }
              className="flex-1 border border-border rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-1 focus:ring-text-primary"
            />
            <span className="text-xs text-text-subtle w-12">{field.unit}</span>
          </div>
        ))}
      </div>

      <button
        onClick={handleSave}
        disabled={saving}
        className="w-full mt-6 py-3 bg-text-primary text-white rounded-lg font-medium disabled:opacity-50"
      >
        {saving ? "Saving..." : "Save Profile"}
      </button>
    </main>
  );
}
