"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Rocket, Search } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Change, LivePrice, TickerBadge } from "@/components/market/figures";
import { MarketStatus } from "@/components/market/market-status";
import { Sparkline } from "@/components/market/sparkline";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AC } from "@/lib/autocomplete";
import { featuresConfig } from "@/lib/config";
import { compactMoney, count, percent } from "@/lib/format";
import { useMarketFeed, type MarketFeedRow } from "@/lib/use-market";
import { cn } from "@/lib/utils";

type SortKey = "symbol" | "gainers" | "losers" | "active" | "cap" | "value";

const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: "symbol", label: "All" },
  { key: "gainers", label: "Gainers" },
  { key: "losers", label: "Losers" },
  { key: "active", label: "Most active" },
  { key: "cap", label: "Biggest" },
  { key: "value", label: "Below fair value" },
];

function sortRows(rows: MarketFeedRow[], key: SortKey) {
  const list = [...rows];
  switch (key) {
    case "gainers":
      return list.sort((a, b) => b.change24h - a.change24h);
    case "losers":
      return list.sort((a, b) => a.change24h - b.change24h);
    case "active":
      return list.sort((a, b) => b.volume24h - a.volume24h);
    case "cap":
      return list.sort((a, b) => b.marketCap - a.marketCap);
    case "value":
      return list.sort((a, b) => a.price / a.fair - b.price / b.fair);
    default:
      return list.sort((a, b) => a.symbol.localeCompare(b.symbol));
  }
}

/** How far the price sits from fair value. Negative is a discount. */
function FairGap({ row }: { row: MarketFeedRow }) {
  const gap = ((row.price - row.fair) / row.fair) * 100;
  if (Math.abs(gap) < 0.5) return <span className="eyebrow">at fair</span>;
  return (
    <span className={cn("num text-xs", gap < 0 ? "text-up" : "text-down")}>
      {percent(Math.abs(gap), { sign: false, digits: 1 })} {gap < 0 ? "below" : "above"}
    </span>
  );
}

export default function MarketsPage() {
  const { data, loading } = useMarketFeed();
  const [sort, setSort] = useState<SortKey>("symbol");
  const [query, setQuery] = useState("");

  const listed = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = (data?.companies ?? []).filter(
      (c) =>
        c.status === "LISTED" &&
        (!q || c.symbol.toLowerCase().includes(q) || c.name.toLowerCase().includes(q))
    );
    return sortRows(rows, sort);
  }, [data, sort, query]);

  const ipos = data?.companies.filter((c) => c.status === "PRE_IPO") ?? [];
  const volume = data?.companies.reduce((sum, c) => sum + c.volume24h, 0) ?? 0;
  const cap = data?.companies.filter((c) => c.status === "LISTED").reduce((sum, c) => sum + c.marketCap, 0) ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Equities"
        title="Markets"
        description="Prices react to every order: buying pushes them up, selling pushes them down, and fair value pulls them back over time."
      >
        <MarketStatus open={data?.open} />
      </PageHeader>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card size="sm" className="px-4">
          <span className="eyebrow">Market cap</span>
          <span className="num text-xl font-medium">{compactMoney(cap)}</span>
        </Card>
        <Card size="sm" className="px-4">
          <span className="eyebrow">24h volume</span>
          <span className="num text-xl font-medium">{count(volume)} shares</span>
        </Card>
        <Card size="sm" className="px-4">
          <span className="eyebrow">Sell fee</span>
          <span className="num text-xl font-medium">{data ? `${data.sellFeePercent}%` : "—"}</span>
        </Card>
      </div>

      {featuresConfig.ipo && data?.phase === "IPO" && (
        <Link
          href="/ipo"
          className="flex flex-wrap items-center gap-3 rounded-2xl bg-ipo/10 px-5 py-4 transition-colors hover:bg-ipo/15"
        >
          <Rocket className="size-5 text-ipo" />
          <span className="text-sm">
            <span className="font-semibold">The market hasn&apos;t launched yet.</span>{" "}
            <span className="text-muted-foreground">
              All {ipos.length} companies are in the IPO and go public together when the operator launches.
            </span>
          </span>
          <span className="ml-auto text-sm font-semibold text-ipo">Reserve shares →</span>
        </Link>
      )}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1">
          {SORTS.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setSort(s.key)}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                sort === s.key
                  ? "border-primary/40 bg-primary/12 text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="relative lg:w-64">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search ticker or name"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pl-9"
            autoComplete={AC.off}
          />
        </div>
      </div>

      {loading && !data ? (
        <Skeleton className="h-96" />
      ) : listed.length === 0 ? (
        <EmptyState
          icon={Search}
          title={query ? "No matches" : "Nothing trading yet"}
          description={query ? "Try another ticker or name." : "Every company starts trading together when the market launches."}
        />
      ) : (
        <Card className="py-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="eyebrow px-4 py-3 font-medium">Company</th>
                  <th className="eyebrow hidden px-4 py-3 font-medium md:table-cell">24h</th>
                  <th className="eyebrow px-4 py-3 text-right font-medium">Price</th>
                  <th className="eyebrow hidden px-4 py-3 text-right font-medium sm:table-cell">1h</th>
                  <th className="eyebrow px-4 py-3 text-right font-medium">24h</th>
                  <th className="eyebrow hidden px-4 py-3 text-right font-medium lg:table-cell">Volume</th>
                  <th className="eyebrow hidden px-4 py-3 text-right font-medium lg:table-cell">Mkt cap</th>
                  <th className="eyebrow hidden px-4 py-3 text-right font-medium xl:table-cell">vs fair</th>
                </tr>
              </thead>
              <tbody>
                {listed.map((c) => (
                  <tr key={c.symbol} className="group border-b last:border-0 transition-colors hover:bg-muted/40">
                    <td className="px-4 py-3">
                      <Link href={`/markets/${c.symbol}`} className="flex items-center gap-3">
                        <TickerBadge symbol={c.symbol} />
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate font-medium group-hover:text-primary">{c.name}</span>
                          <span className="truncate text-xs text-muted-foreground">
                            {c.sector ?? (c.owners.length ? `Run by ${c.owners.join(", ")}` : "No owners yet")}
                            {c.isHalted && <Badge variant="destructive" className="ml-2">halted</Badge>}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td className="hidden px-4 py-3 md:table-cell">
                      <Sparkline points={c.spark} width={100} height={28} />
                    </td>
                    <td className="px-4 py-3 text-right font-medium">
                      <LivePrice value={c.price} />
                    </td>
                    <td className="hidden px-4 py-3 text-right sm:table-cell">
                      <Change value={c.change1h} arrow={false} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Change value={c.change24h} />
                    </td>
                    <td className="num hidden px-4 py-3 text-right text-muted-foreground lg:table-cell">
                      {count(c.volume24h)}
                    </td>
                    <td className="num hidden px-4 py-3 text-right lg:table-cell">{compactMoney(c.marketCap)}</td>
                    <td className="hidden px-4 py-3 text-right xl:table-cell">
                      <FairGap row={c} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
