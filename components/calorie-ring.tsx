"use client";

import { useEffect, useState } from "react";
import { motion, animate } from "framer-motion";

interface CalorieRingProps {
  consumed: number;
  target: number;
  size?: number;
}

function AnimatedNumber({ value }: { value: number }) {
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    const mv = { v: 0 };
    const controls = animate(mv, { v: value }, {
      duration: 0.6,
      ease: "easeOut",
      onUpdate: () => setDisplay(Math.round(mv.v)),
    });
    return () => controls.stop();
  }, [value]);

  return <>{display}</>;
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
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeW}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset }}
          transition={{ type: "spring", stiffness: 60, damping: 15, delay: 0.2 }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-4xl font-bold tracking-tight">
          <AnimatedNumber value={consumed} />
        </span>
        <span className="text-text-subtle text-xs mt-0.5">of {target} kcal</span>
      </div>
      <p className="text-xs text-text-subtle mt-3 tracking-wide">
        {remaining > 0 ? `${remaining} remaining` : `${Math.abs(remaining)} over`}
      </p>
    </div>
  );
}
