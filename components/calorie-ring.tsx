"use client";

interface CalorieRingProps {
  consumed: number;
  target: number;
  size?: number;
}

export function CalorieRing({ consumed, target, size = 180 }: CalorieRingProps) {
  const percentage = Math.min((consumed / target) * 100, 100);
  const strokeW = 10;
  const radius = (size - strokeW * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (percentage / 100) * circumference;

  const remaining = target - consumed;
  const color =
    consumed > target
      ? "#F87171"
      : consumed > target * 0.85
        ? "#FBBF24"
        : "#0A0A0A";

  return (
    <div className="flex flex-col items-center relative">
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#F0F0F0"
          strokeWidth={strokeW}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeW}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          className="transition-all duration-700 ease-out"
        />
      </svg>
      <div
        className="absolute inset-0 flex flex-col items-center justify-center"
      >
        <span className="font-display text-4xl font-bold tracking-tight">{consumed}</span>
        <span className="text-text-subtle text-xs mt-0.5">of {target} kcal</span>
      </div>
      <p className="text-xs text-text-subtle mt-3 tracking-wide">
        {remaining > 0 ? `${remaining} remaining` : `${Math.abs(remaining)} over`}
      </p>
    </div>
  );
}
