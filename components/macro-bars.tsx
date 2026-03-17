"use client";

interface MacroData {
  consumed: number;
  target: number;
}

interface MacroBarsProps {
  protein: MacroData;
  carbs: MacroData;
  fat: MacroData;
  fiber: MacroData;
  saturatedFat: MacroData;
}

function MacroCard({
  label,
  consumed,
  target,
  color,
  warn,
}: {
  label: string;
  consumed: number;
  target: number;
  color: string;
  warn?: boolean;
}) {
  const pct = target > 0 ? Math.min((consumed / target) * 100, 100) : 0;
  const isOver = consumed > target;

  return (
    <div className="bg-surface rounded-2xl p-4 flex flex-col gap-2.5">
      <div className="flex justify-between items-baseline">
        <span className="text-xs text-text-subtle uppercase tracking-wider">{label}</span>
        <span className="text-xs text-text-subtle tabular-nums">{target}g</span>
      </div>
      <div className="flex items-baseline gap-1">
        <span className="font-display text-2xl font-bold tracking-tight">{consumed}</span>
        <span className="text-sm text-text-subtle">g</span>
      </div>
      <div className="h-1.5 bg-white rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-700 ease-out"
          style={{
            width: `${pct}%`,
            backgroundColor: isOver && warn ? "#F87171" : isOver ? "#FBBF24" : color,
          }}
        />
      </div>
    </div>
  );
}

export function MacroBars({ protein, carbs, fat, fiber, saturatedFat }: MacroBarsProps) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <MacroCard label="Protein" consumed={protein.consumed} target={protein.target} color="#0A0A0A" />
        <MacroCard label="Carbs" consumed={carbs.consumed} target={carbs.target} color="#8A8A8A" />
        <MacroCard label="Fat" consumed={fat.consumed} target={fat.target} color="#404040" />
        <MacroCard label="Fiber" consumed={fiber.consumed} target={fiber.target} color="#34D399" />
      </div>
      <div className="bg-surface rounded-2xl p-3 flex items-center gap-3">
        <span className="text-xs text-text-subtle uppercase tracking-wider w-16">Sat. Fat</span>
        <div className="flex-1 h-1.5 bg-white rounded-full overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-700 ease-out"
            style={{
              width: `${Math.min((saturatedFat.consumed / saturatedFat.target) * 100, 100)}%`,
              backgroundColor: saturatedFat.consumed > saturatedFat.target ? "#F87171" : "#404040",
            }}
          />
        </div>
        <span className="text-xs tabular-nums text-text-secondary">
          {saturatedFat.consumed}/{saturatedFat.target}g
        </span>
      </div>
    </div>
  );
}
