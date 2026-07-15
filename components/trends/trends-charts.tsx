"use client";

// Recharts is a heavy dependency — this file is the app's ONLY recharts
// import, and app/trends/page.tsx loads it via next/dynamic with ssr:false so
// it never lands in the shared/main bundle. Do not import recharts anywhere
// else without re-checking the bundle impact.
import { useEffect, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatCount } from "@/lib/format";
import { formatWeight, type Units } from "@/lib/units";
import { MOOD_LABELS } from "@/lib/mood";
import { prefersReducedMotion } from "@/lib/prefs";
import type { TrendsPayload } from "@/lib/trends";
import type { WeightEntry } from "@/lib/types";
import type { MoodTag } from "@/lib/wellness";

interface ChartColors {
  ink: string;
  subtle: string;
  border: string;
  good: string;
  elevated: string;
  phaseMenstrual: string;
}

const FALLBACK_COLORS: ChartColors = {
  ink: "#0a0a0a",
  subtle: "#8a8a8a",
  border: "#e8e8e8",
  good: "#16a34a",
  elevated: "#ffffff",
  phaseMenstrual: "#ef4444",
};

/** Reads a `--name` CSS custom property (an "r g b" triplet) as `rgb(r, g, b)`. */
function readVar(style: CSSStyleDeclaration, name: string, fallback: string): string {
  const raw = style.getPropertyValue(`--${name}`).trim();
  return raw ? `rgb(${raw})` : fallback;
}

function readColors(): ChartColors {
  if (typeof window === "undefined") return FALLBACK_COLORS;
  const style = getComputedStyle(document.documentElement);
  return {
    ink: readVar(style, "ink", FALLBACK_COLORS.ink),
    subtle: readVar(style, "text-3", FALLBACK_COLORS.subtle),
    border: readVar(style, "border", FALLBACK_COLORS.border),
    good: readVar(style, "good", FALLBACK_COLORS.good),
    elevated: readVar(style, "elevated", FALLBACK_COLORS.elevated),
    phaseMenstrual: readVar(style, "phase-menstrual", FALLBACK_COLORS.phaseMenstrual),
  };
}

/**
 * Theme-aware token colors for the chart. Re-reads on mount and whenever the
 * `dark` class on <html> changes (theme toggle / OS `prefers-color-scheme`
 * both flip that class — see components/theme-provider.tsx) so the chart
 * never gets stuck showing the wrong theme's palette after a live toggle.
 */
function useChartColors(): ChartColors {
  const [colors, setColors] = useState<ChartColors>(FALLBACK_COLORS);

  useEffect(() => {
    // Initial read of the CSS var colors on mount — SSR has no window/DOM
    // to read, so this can't be computed during render; it's a read of an
    // external system (computed styles), matching the AnimatedNumber /
    // FoodDetailSheet precedent for this pattern.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setColors(readColors());
    const observer = new MutationObserver(() => setColors(readColors()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  return colors;
}

/** "2024-06-10" -> weekday initial-ish ("Mo") for 7d, or day-of-month ("10") for longer ranges. */
function tickLabel(date: string, totalDays: number): string {
  const d = new Date(`${date}T12:00:00`);
  if (totalDays <= 7) return d.toLocaleDateString("en-US", { weekday: "short" }).slice(0, 2);
  return String(d.getDate());
}

interface TooltipPayloadEntry {
  dataKey?: string | number;
  value?: number | string;
}

function ChartTooltip({
  active,
  payload,
  label,
  colors,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
  colors: ChartColors;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const kcal = payload.find((p) => p.dataKey === "kcal")?.value;
  const protein = payload.find((p) => p.dataKey === "protein")?.value;
  return (
    <div
      className="rounded-xl border px-3 py-2 text-[11.5px] shadow-card"
      style={{ backgroundColor: colors.elevated, borderColor: colors.border, color: colors.ink }}
    >
      <p className="font-medium tnum">{label}</p>
      {typeof kcal === "number" && <p className="mt-0.5 tnum">{formatCount(kcal)} kcal</p>}
      {typeof protein === "number" && <p className="tnum" style={{ color: colors.good }}>{formatCount(protein)}g protein</p>}
    </div>
  );
}

interface TrendsChartsProps {
  days: TrendsPayload["days"];
}

/**
 * kcal bars + protein line, combined in one quiet ComposedChart — no
 * gridline noise, tabular numerals, minimal axes. Colors are read from the
 * design-token CSS vars so it stays legible in both themes.
 */
export default function TrendsCharts({ days }: TrendsChartsProps) {
  const colors = useChartColors();
  const totalDays = days.length;
  const tickInterval = totalDays > 10 ? Math.ceil(totalDays / 7) - 1 : 0;
  // Framer's MotionConfig can't reach Recharts' animation engine, so gate its
  // enter animations on the same signal AnimatedNumber uses (OS media query +
  // the manual Profile toggle). Read per render — matching AnimatedNumber's
  // read-at-animation-time convention, no subscription — so a fresh render
  // (new data, remount) picks up the current preference.
  const animate = !prefersReducedMotion();

  return (
    <div className="h-[190px] w-full tnum">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={days} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
          <CartesianGrid vertical={false} stroke={colors.border} strokeDasharray="0" />
          <XAxis
            dataKey="date"
            tickFormatter={(date: string) => tickLabel(date, totalDays)}
            interval={tickInterval}
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 10, fill: colors.subtle }}
          />
          <YAxis
            yAxisId="kcal"
            hide
            domain={[0, (max: number) => Math.max(max * 1.15, 100)]}
          />
          <YAxis yAxisId="protein" orientation="right" hide domain={[0, (max: number) => Math.max(max * 1.6, 20)]} />
          <Tooltip
            content={(props) => (
              <ChartTooltip
                active={props.active}
                payload={props.payload as unknown as TooltipPayloadEntry[] | undefined}
                label={typeof props.label === "string" ? tickLabel(props.label, totalDays) : undefined}
                colors={colors}
              />
            )}
            cursor={{ fill: colors.border, opacity: 0.35 }}
          />
          <Bar
            yAxisId="kcal"
            dataKey="kcal"
            fill={colors.ink}
            opacity={0.85}
            radius={[3, 3, 0, 0]}
            maxBarSize={18}
            isAnimationActive={animate}
          />
          <Line
            yAxisId="protein"
            dataKey="protein"
            stroke={colors.good}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 3 }}
            isAnimationActive={animate}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function WeightTooltip({
  active,
  payload,
  label,
  colors,
  units,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
  colors: ChartColors;
  units: Units;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const weightKg = payload.find((p) => p.dataKey === "weightKg")?.value;
  return (
    <div
      className="rounded-xl border px-3 py-2 text-[11.5px] shadow-card"
      style={{ backgroundColor: colors.elevated, borderColor: colors.border, color: colors.ink }}
    >
      <p className="font-medium tnum">{label}</p>
      {typeof weightKg === "number" && <p className="mt-0.5 tnum">{formatWeight(weightKg, units)}</p>}
    </div>
  );
}

interface WeightChartProps {
  entries: WeightEntry[];
  /** Goal line value in kg; omit/0 hides the ReferenceLine (no target set). */
  targetWeightKg: number;
  units: Units;
}

/**
 * Single weight line + dashed goal ReferenceLine, in the same quiet style as
 * the kcal/protein chart above (theme-aware colors, tabular numerals,
 * reduced-motion gating, minimal axes). A lone entry still renders as a
 * visible dot since a 1-point line draws nothing on its own.
 */
export function WeightChart({ entries, targetWeightKg, units }: WeightChartProps) {
  const colors = useChartColors();
  const totalDays = entries.length;
  const tickInterval = totalDays > 10 ? Math.ceil(totalDays / 7) - 1 : 0;
  const animate = !prefersReducedMotion();
  const hasTarget = targetWeightKg > 0;

  return (
    <div className="h-[140px] w-full tnum">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={entries} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
          <CartesianGrid vertical={false} stroke={colors.border} strokeDasharray="0" />
          <XAxis
            dataKey="date"
            tickFormatter={(date: string) => tickLabel(date, totalDays)}
            interval={tickInterval}
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 10, fill: colors.subtle }}
          />
          <YAxis
            hide
            domain={[
              (dataMin: number) => Math.min(dataMin, hasTarget ? targetWeightKg : dataMin) - 1,
              (dataMax: number) => Math.max(dataMax, hasTarget ? targetWeightKg : dataMax) + 1,
            ]}
          />
          <Tooltip
            content={(props) => (
              <WeightTooltip
                active={props.active}
                payload={props.payload as unknown as TooltipPayloadEntry[] | undefined}
                label={typeof props.label === "string" ? tickLabel(props.label, totalDays) : undefined}
                colors={colors}
                units={units}
              />
            )}
            cursor={{ stroke: colors.border, strokeDasharray: "3 3" }}
          />
          {hasTarget && <ReferenceLine y={targetWeightKg} stroke={colors.subtle} strokeDasharray="4 4" />}
          <Line
            dataKey="weightKg"
            stroke={colors.ink}
            strokeWidth={2}
            dot={entries.length === 1}
            activeDot={{ r: 3 }}
            isAnimationActive={animate}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface MoodPoint {
  date: string;
  score: number | null;
  tags: MoodTag[];
}

/**
 * A MoodPoint proven to carry a numeric score. MoodChart's prop type on
 * purpose — the /api/wellness range payload includes tag-only days
 * (score: null), which have no y-value on a 1-5 line, so the compiler
 * forces every caller through a `score !== null` narrowing (see the
 * type-predicate filter in app/trends/page.tsx) before the chart ever
 * sees the data. Passing the raw unfiltered payload fails tsc.
 */
export type ScoredMoodPoint = MoodPoint & { score: number };

export interface MoodBand {
  start: string;
  end: string;
}

function MoodTooltip({
  active,
  payload,
  label,
  colors,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
  colors: ChartColors;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const score = payload.find((p) => p.dataKey === "score")?.value;
  const scoreNum = typeof score === "number" ? score : undefined;
  return (
    <div
      className="rounded-xl border px-3 py-2 text-[11.5px] shadow-card"
      style={{ backgroundColor: colors.elevated, borderColor: colors.border, color: colors.ink }}
    >
      <p className="font-medium tnum">{label}</p>
      {scoreNum !== undefined && (
        <p className="mt-0.5 tnum">
          {MOOD_LABELS[scoreNum] ?? "Logged"} &middot; {scoreNum}/5
        </p>
      )}
    </div>
  );
}

interface MoodChartProps {
  moods: ScoredMoodPoint[];
  bands: MoodBand[];
}

/**
 * 1-5 mood line with always-on dots, plus honest period-bleed shading: a
 * ReferenceArea per band the caller supplies (already clipped to the
 * fetched window — see app/trends/page.tsx).
 *
 * AXIS FINDING (the flagged risk from the plan's self-review): this chart's
 * XAxis uses `dataKey="date"` with no explicit `type`, same as WeightChart
 * above — Recharts defaults that to a category (band) scale, and
 * RechartsScale.map() (node_modules/recharts/lib/util/scale/RechartsScale.js)
 * resolves a category value via the underlying d3 band scale, which returns
 * `undefined` for any input not in its domain (the exact `date` values
 * present in `moods`). ReferenceArea then treats that undefined coordinate
 * as 0 (Math.min/Math.abs coerce null/undefined to 0), so an x1/x2 that
 * isn't an exact date in `moods` doesn't just fail to render — it can draw
 * a bogus rectangle anchored at the chart's left edge. So: every band's
 * x1/x2 below is snapped to the nearest in-window mood-data date on/after
 * `start` and on/before `end` respectively, guaranteeing exact domain
 * membership.
 *
 * LIMITATION (also asked for explicitly): a band with zero mood entries
 * inside it (e.g. a period logged with no mood entries that stretch) has no
 * honest date pair to draw between and is dropped — not stretched to a
 * neighboring day outside the period, which would tint a day as "bled"
 * that wasn't logged as such.
 */
export function MoodChart({ moods, bands }: MoodChartProps) {
  const colors = useChartColors();
  const totalDays = moods.length;
  const tickInterval = totalDays > 10 ? Math.ceil(totalDays / 7) - 1 : 0;
  const animate = !prefersReducedMotion();

  const dates = moods.map((m) => m.date);
  const renderedBands = bands
    .map((b) => {
      const x1 = dates.find((d) => d >= b.start && d <= b.end);
      const x2 = [...dates].reverse().find((d) => d >= b.start && d <= b.end);
      return x1 !== undefined && x2 !== undefined ? { x1, x2 } : null;
    })
    .filter((b): b is { x1: string; x2: string } => b !== null);

  return (
    <div className="h-[140px] w-full tnum">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={moods} margin={{ top: 4, right: 4, bottom: 0, left: -8 }}>
          <CartesianGrid vertical={false} stroke={colors.border} strokeDasharray="0" />
          <XAxis
            dataKey="date"
            tickFormatter={(date: string) => tickLabel(date, totalDays)}
            interval={tickInterval}
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 10, fill: colors.subtle }}
          />
          <YAxis
            domain={[1, 5]}
            ticks={[1, 2, 3, 4, 5]}
            tickFormatter={(v: number) => MOOD_LABELS[v] ?? ""}
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 9, fill: colors.subtle }}
            width={34}
          />
          <Tooltip
            content={(props) => (
              <MoodTooltip
                active={props.active}
                payload={props.payload as unknown as TooltipPayloadEntry[] | undefined}
                label={typeof props.label === "string" ? tickLabel(props.label, totalDays) : undefined}
                colors={colors}
              />
            )}
            cursor={{ stroke: colors.border, strokeDasharray: "3 3" }}
          />
          {renderedBands.map((b, i) => (
            <ReferenceArea
              key={`${b.x1}-${b.x2}-${i}`}
              x1={b.x1}
              x2={b.x2}
              fill={colors.phaseMenstrual}
              fillOpacity={0.12}
              stroke="none"
            />
          ))}
          <Line
            dataKey="score"
            stroke={colors.ink}
            strokeWidth={2}
            // Always-on dots, unlike the sibling charts: day-to-day mood
            // variance IS the signal here (not noise around a trend, as
            // with kcal/weight), so every logged point stays visible.
            dot={{ r: 2.5 }}
            activeDot={{ r: 3 }}
            isAnimationActive={animate}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
