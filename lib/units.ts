/**
 * Pure display helpers for the vitals tiles. Weight and height only — the two
 * conversions the Profile/vitals UI needs. kJ/energy is a separate axis and out
 * of scope. Storage stays canonical (kg/cm); these format for presentation.
 */

export type Units = "metric" | "imperial";

const KG_PER_LB = 2.20462;
const CM_PER_INCH = 2.54;

/** Clamp non-finite / negative inputs to 0 so display never shows NaN or "-". */
function safe(n: number): number {
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Weight for display. Metric → `"70 kg"` (1 decimal, trailing `.0` stripped);
 * imperial → `"154 lb"` (whole pounds).
 */
export function formatWeight(kg: number, units: Units): string {
  const value = safe(kg);
  if (units === "imperial") {
    return `${Math.round(value * KG_PER_LB)} lb`;
  }
  const rounded = Math.round(value * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${text} kg`;
}

/**
 * Height for display. Metric → `"163 cm"` (whole cm); imperial → `"5'4\""`
 * (feet + inches, with the 12-inch rounding rollover, e.g. 182cm → `6'0"`).
 */
export function formatHeight(cm: number, units: Units): string {
  const value = safe(cm);
  if (units === "imperial") {
    const totalInches = value / CM_PER_INCH;
    let feet = Math.floor(totalInches / 12);
    let inches = Math.round(totalInches % 12);
    if (inches === 12) {
      feet += 1;
      inches = 0;
    }
    return `${feet}'${inches}"`;
  }
  return `${Math.round(value)} cm`;
}
