"use client";

import Link from "next/link";
import { Change } from "@/components/market/figures";
import { money } from "@/lib/format";
import { useMarketFeed } from "@/lib/use-market";

/** Every listed stock scrolling past, live. Hover to stop it. */
export function TickerTape() {
  const { data } = useMarketFeed();
  const listed = data?.companies.filter((c) => c.status === "LISTED") ?? [];

  if (listed.length === 0) {
    return <div className="h-9 border-b border-border bg-card/60" aria-hidden />;
  }

  // Repeat a short list until one copy spans a wide screen, then put two
  // copies back to back and slide by half for a seamless loop.
  const copies = Math.max(1, Math.ceil(14 / listed.length));
  const lap = Array.from({ length: copies }, () => listed).flat();
  const items = [...lap, ...lap];
  const duration = Math.max(30, lap.length * 5);

  return (
    <div
      className="group relative h-9 overflow-hidden border-b border-border bg-card/60 backdrop-blur"
      aria-label="Live prices"
    >
      <div
        className="flex h-full w-max animate-ticker items-center group-hover:[animation-play-state:paused] motion-reduce:animate-none"
        style={{ ["--ticker-duration" as string]: `${duration}s` }}
      >
        {items.map((c, i) => (
          <Link
            key={`${c.symbol}-${i}`}
            href={`/markets/${c.symbol}`}
            tabIndex={i >= listed.length ? -1 : undefined}
            aria-hidden={i >= listed.length || undefined}
            className="flex h-full items-center gap-2 px-5 text-xs transition-colors hover:bg-muted/60"
          >
            <span className="font-bold">{c.symbol}</span>
            <span className="num text-muted-foreground">{money(c.price)}</span>
            <Change value={c.change24h} arrow={false} className="text-xs" />
            {c.isHalted && <span className="eyebrow text-down">halted</span>}
          </Link>
        ))}
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-background to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-background to-transparent" />
    </div>
  );
}
