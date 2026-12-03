"use client";

import { useState } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { money, percent } from "@/lib/format";
import { cn } from "@/lib/utils";

/** A price that flashes green or red for a moment whenever it moves. */
export function LivePrice({
  value,
  className,
  format = money,
}: {
  value: number;
  className?: string;
  format?: (value: number) => string;
}) {
  const [previous, setPrevious] = useState(value);
  const [flash, setFlash] = useState<{ dir: "up" | "down"; key: number } | null>(null);

  // Compare against the last value during render, so the flash lands in the
  // same paint as the new number.
  if (value !== previous) {
    setPrevious(value);
    // Ignore sub-cent jitter so the flash means something.
    if (Math.abs(value - previous) >= 0.005) {
      setFlash((f) => ({ dir: value > previous ? "up" : "down", key: (f?.key ?? 0) + 1 }));
    }
  }

  return (
    <span
      key={flash?.key}
      className={cn(
        "num -mx-1 rounded px-1",
        flash?.dir === "up" && "flash-up",
        flash?.dir === "down" && "flash-down",
        className
      )}
    >
      {format(value)}
    </span>
  );
}

/** Signed percentage, coloured, with an arrow. */
export function Change({
  value,
  className,
  arrow = true,
  digits = 2,
}: {
  value: number;
  className?: string;
  arrow?: boolean;
  digits?: number;
}) {
  const flat = Math.abs(value) < 0.005;
  const up = value > 0;
  return (
    <span
      className={cn(
        "num inline-flex items-center gap-0.5",
        flat ? "text-muted-foreground" : up ? "text-up" : "text-down",
        className
      )}
    >
      {arrow && !flat && (up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />)}
      {percent(value, { digits })}
    </span>
  );
}

/** Signed money amount, coloured. */
export function Delta({ value, className }: { value: number; className?: string }) {
  const flat = Math.abs(value) < 0.005;
  return (
    <span
      className={cn(
        "num",
        flat ? "text-muted-foreground" : value > 0 ? "text-up" : "text-down",
        className
      )}
    >
      {money(value, { sign: true })}
    </span>
  );
}

export function Stat({
  label,
  value,
  hint,
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="eyebrow">{label}</span>
      <span className="num truncate text-lg font-medium">{value}</span>
      {hint && <span className="truncate text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

/** Ticker symbol in its little box. */
export function TickerBadge({
  symbol,
  className,
  tone = "default",
}: {
  symbol: string;
  className?: string;
  tone?: "default" | "ipo";
}) {
  return (
    <span
      className={cn(
        "num inline-flex h-6 min-w-12 items-center justify-center rounded-full px-2.5 text-xs font-bold tracking-wide",
        tone === "ipo" ? "bg-ipo/15 text-ipo" : "bg-primary/10 text-primary",
        className
      )}
    >
      {symbol}
    </span>
  );
}
