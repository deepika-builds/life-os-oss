"use client";

interface StepsRingProps {
  steps: number;
  target: number;
  size?: number;
}

export function StepsRing({ steps, target, size = 140 }: StepsRingProps) {
  const percentage = Math.min((steps / target) * 100, 100);
  const strokeW = 8;
  const radius = (size - strokeW * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (percentage / 100) * circumference;

  const color =
    steps >= target
      ? "#34D399"
      : steps >= target * 0.7
        ? "#FBBF24"
        : "#F87171";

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
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-3xl font-bold tracking-tight">
          {steps.toLocaleString()}
        </span>
        <span className="text-text-subtle text-[10px] mt-0.5">
          of {target.toLocaleString()} steps
        </span>
      </div>
    </div>
  );
}
