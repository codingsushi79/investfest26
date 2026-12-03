"use client";

import { cn } from "@/lib/utils";

export function MarketStatus({ open, className }: { open: boolean | undefined; className?: string }) {
  if (open === undefined) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold",
        open ? "bg-up/12 text-up" : "bg-down/12 text-down",
        className
      )}
    >
      <span className={cn("size-1.5 rounded-full bg-current", open && "live-dot")} />
      {open ? "Market open" : "Market closed"}
    </span>
  );
}
