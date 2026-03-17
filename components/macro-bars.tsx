"use client";

interface MacroBarsProps {
  protein: { consumed: number; target: number };
  carbs: { consumed: number; target: number };
  fat: { consumed: number; target: number };
  saturatedFat: { consumed: number; target: number };
}

function Bar({
  label,
  consumed,
  target,
  unit,
  warn,
}: {
  label: string;
  consumed: number;
  target: number;
  unit: string;
  warn?: boolean;
}) {
  const pct = Math.min((consumed / target) * 100, 100);
  const isOver = consumed > target;

  return (
    <div className="flex items-center gap-3">
      <span className="text-sm text-text-subtle w-16">{label}</span>
      <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{
            width: `${pct}%`,
            backgroundColor: isOver && warn
              ? "#EF4444"
              : isOver
                ? "#F59E0B"
                : "#22C55E",
          }}
        />
      </div>
      <span className="text-sm tabular-nums w-24 text-right">
        {consumed}{unit} / {target}{unit}
      </span>
    </div>
  );
}

export function MacroBars({ protein, carbs, fat, saturatedFat }: MacroBarsProps) {
  return (
    <div className="flex flex-col gap-3">
      <Bar label="Protein" consumed={protein.consumed} target={protein.target} unit="g" />
      <Bar label="Carbs" consumed={carbs.consumed} target={carbs.target} unit="g" />
      <Bar label="Fat" consumed={fat.consumed} target={fat.target} unit="g" />
      <Bar label="Sat. Fat" consumed={saturatedFat.consumed} target={saturatedFat.target} unit="g" warn />
    </div>
  );
}
