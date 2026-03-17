"use client";

interface CalorieRingProps {
  consumed: number;
  target: number;
  size?: number;
}

export function CalorieRing({ consumed, target, size = 160 }: CalorieRingProps) {
  const percentage = Math.min((consumed / target) * 100, 100);
  const radius = (size - 16) / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (percentage / 100) * circumference;

  const remaining = target - consumed;
  const color =
    consumed > target
      ? "var(--color-status-red, #EF4444)"
      : consumed > target * 0.85
        ? "var(--color-status-amber, #F59E0B)"
        : "var(--color-status-green, #22C55E)";

  return (
    <div className="flex flex-col items-center relative">
      <svg width={size} height={size} className="-rotate-90">
        {/* Background ring */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#E5E7EB"
          strokeWidth={8}
        />
        {/* Progress ring */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={8}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          className="transition-all duration-500"
        />
      </svg>
      <div className="absolute flex flex-col items-center justify-center" style={{ width: size, height: size }}>
        <span className="text-3xl font-semibold">{consumed}</span>
        <span className="text-text-subtle text-sm">/ {target} kcal</span>
      </div>
      <p className="text-sm text-text-subtle mt-2">
        {remaining > 0 ? `${remaining} kcal remaining` : `${Math.abs(remaining)} kcal over`}
      </p>
    </div>
  );
}
