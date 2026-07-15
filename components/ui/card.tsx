import { cn } from "@/lib/cn";

/** Outline card — design spec §3.4. Grey fills are reserved for chips/insets. */
export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-[22px] border border-border bg-bg p-4", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardLabel({ children }: { children: React.ReactNode }) {
  return <div className="caps-label !text-[10px]">{children}</div>;
}

export function CardValue({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("font-display font-bold text-[22px] leading-none tracking-[-0.01em] tnum mt-2.5", className)}>
      {children}
    </div>
  );
}

export function CardSupport({ children }: { children: React.ReactNode }) {
  return <div className="text-[11.5px] text-text-subtle mt-1.5">{children}</div>;
}
