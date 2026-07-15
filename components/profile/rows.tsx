"use client";

import { cn } from "@/lib/cn";
import { Chip } from "@/components/ui/chip";
import { IconChevronRight } from "@/components/icons";

/** Caps-label section header + its outline group (design spec §3.4 / profile.html). */
export function Section({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("mt-6", className)}>
      <div className="caps-label !text-[10px] mb-2">{label}</div>
      {children}
    </section>
  );
}

/** Outline container whose direct children are separated by hairline dividers. */
export function Group({ children }: { children: React.ReactNode }) {
  return (
    <div className="divide-y divide-border overflow-hidden rounded-[20px] border border-border bg-bg">
      {children}
    </div>
  );
}

/**
 * A single row: label on the left, value/control on the right. When `onClick`
 * is set the whole row is a button and shows a chevron (navigational look).
 */
export function SettingRow({
  label,
  value,
  danger,
  disabled,
  onClick,
  children,
}: {
  label: string;
  value?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children?: React.ReactNode;
}) {
  const inner = (
    <>
      <span className={cn("text-[13px] font-medium", danger && "text-danger")}>{label}</span>
      <span className="flex items-center gap-1.5 text-[12.5px] text-text-subtle">
        {value}
        {children}
        {onClick && !disabled && <IconChevronRight size={13} className="text-border" />}
      </span>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className="flex w-full items-center justify-between px-4 py-3.5 text-left disabled:opacity-50"
      >
        {inner}
      </button>
    );
  }
  return <div className="flex items-center justify-between px-4 py-3.5">{inner}</div>;
}

/** Label + iOS-style toggle (matches the review-list save toggle). */
export function ToggleRow({
  label,
  sub,
  on,
  disabled,
  onChange,
}: {
  label: string;
  sub?: string;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="flex w-full items-center justify-between px-4 py-3.5 text-left disabled:opacity-50"
    >
      <span className="min-w-0">
        <span className="block text-[13px] font-medium">{label}</span>
        {sub && <span className="mt-0.5 block text-[11.5px] text-text-subtle">{sub}</span>}
      </span>
      <span
        className={cn(
          "relative h-[22px] w-9 flex-none rounded-full transition-colors",
          on ? "bg-accent" : "bg-border"
        )}
      >
        <span
          className={cn(
            "absolute top-[3px] h-4 w-4 rounded-full bg-bg shadow ring-1 ring-text-primary/20 transition-all",
            on ? "right-[3px]" : "left-[3px]"
          )}
        />
      </span>
    </button>
  );
}

/**
 * Label + a set of selectable chips. `stack` puts the chips on their own line
 * (for long option sets like dietary patterns); otherwise they sit right-aligned.
 */
export function ChipRow<T extends string>({
  label,
  options,
  value,
  disabled,
  stack,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T | undefined;
  disabled?: boolean;
  stack?: boolean;
  onChange: (value: T) => void;
}) {
  const chips = options.map((o) => (
    <Chip
      key={o.value}
      selected={value === o.value}
      disabled={disabled}
      onClick={() => onChange(o.value)}
    >
      {o.label}
    </Chip>
  ));

  if (stack) {
    return (
      <div className="px-4 py-3.5">
        <span className="text-[13px] font-medium">{label}</span>
        <div className="mt-2.5 flex flex-wrap gap-1.5">{chips}</div>
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <span className="flex-none text-[13px] font-medium">{label}</span>
      <div className="flex flex-wrap justify-end gap-1.5">{chips}</div>
    </div>
  );
}

/** Stacked label + full-width text input row (commits on blur). */
export function TextRow({
  label,
  value,
  placeholder,
  onChange,
  onCommit,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
  onCommit: () => void;
}) {
  return (
    <div className="px-4 py-3">
      <label className="text-[13px] font-medium">
        {label}
        <input
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onCommit}
          className="mt-1.5 w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-[13px] outline-none transition-colors placeholder:text-text-subtle focus:border-text-subtle"
        />
      </label>
    </div>
  );
}
