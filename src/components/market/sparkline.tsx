"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";

/** A day of price in a few pixels, with a soft fill underneath. */
export function Sparkline({
  points,
  width = 112,
  height = 32,
  className,
}: {
  points: number[];
  width?: number;
  height?: number;
  className?: string;
}) {
  const id = useId();
  if (points.length < 2) {
    return <div className={cn("rounded bg-muted/50", className)} style={{ width, height }} aria-hidden />;
  }

  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const pad = 2;
  const step = width / (points.length - 1);
  const y = (v: number) => pad + (height - pad * 2) * (1 - (v - min) / span);
  const line = points.map((v, i) => `${i === 0 ? "M" : "L"}${(i * step).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
  const area = `${line} L${width},${height} L0,${height} Z`;
  const rising = points[points.length - 1] >= points[0];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn(rising ? "text-up" : "text-down", className)}
      role="img"
      aria-label={rising ? "Up over the day" : "Down over the day"}
    >
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity={0.25} />
          <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
