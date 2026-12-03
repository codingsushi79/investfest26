"use client";

import Link from "next/link";
import { use, useState } from "react";
import { ArrowLeft, Factory, Megaphone, Rocket } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Change, LivePrice, Stat, TickerBadge } from "@/components/market/figures";
import { MarketStatus } from "@/components/market/market-status";
import { OrderTicket } from "@/components/market/order-ticket";
import { PriceChart, type ChartPoint, type ChartRange } from "@/components/market/price-chart";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { compactMoney, count, money, timeAgo } from "@/lib/format";
import { useLive, useLiveRefresh } from "@/lib/live";
import { MARKET_REFRESH_MS } from "@/lib/use-market";
import { cn } from "@/lib/utils";

type Detail = {
  at: number;
  open: boolean;
  range: ChartRange;
  company: {
    id: string;
    symbol: string;
    name: string;
    description: string | null;
    sector: string | null;
    status: string;
    isHalted: boolean;
    owners: string[];
    listedAt: string | null;
    ipoPrice: number | null;
  };
  quote: {
    price: number;
    fair: number;
    change: number;
    depth: number;
    maxOrder: number;
    sellFeePercent: number;
    sharesOutstanding: number;
    marketCap: number;
  };
  fundamentals: {
    cash: number;
    salvage: number;
    profitPerHour: number;
    earningsValue: number;
    bookPerShare: number;
    factories: number;
    lifetimeRevenue: number;
  };
  series: ChartPoint[];
  tape: Array<{ id: string; at: string; side: string; shares: number; price: number; who: string }>;
  holders: number;
  press: Array<{ id: string; title: string; body: string; createdAt: string }>;
  position: null | { shares: number; cash: number; ipoShares: number; ipoAmount: number };
};

const RANGE_LABEL: Record<ChartRange, string> = { "1H": "past hour", "1D": "past day", "1W": "past week", ALL: "all time" };

export default function StockPage({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol: raw } = use(params);
  const symbol = raw.toUpperCase();
  const [range, setRange] = useState<ChartRange>("1D");
  const url = `/api/market/${symbol}?range=${range}`;
  const { data, error, refresh } = useLive<Detail>(url, { intervalMs: MARKET_REFRESH_MS });
  const refreshAll = useLiveRefresh();

  if (error === "HTTP 404") {
    return (
      <EmptyState
        icon={Factory}
        title={`No company called ${symbol}`}
        description="It may have been delisted, or the ticker is mistyped."
        action={{ href: "/markets", label: "Back to markets" }}
      />
    );
  }

  if (!data) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-20 w-96" />
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <Skeleton className="h-[420px]" />
          <Skeleton className="h-[420px]" />
        </div>
      </div>
    );
  }

  const { company, quote, fundamentals: f } = data;
  const preIpo = company.status === "PRE_IPO";
  const gap = ((quote.price - quote.fair) / quote.fair) * 100;

  return (
    <div className="flex flex-col gap-6">
      <Link href="/markets" className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Markets
      </Link>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <TickerBadge symbol={company.symbol} tone={preIpo ? "ipo" : "default"} className="h-7 text-sm" />
            {company.sector && <Badge variant="outline">{company.sector}</Badge>}
            {company.isHalted && <Badge variant="destructive">Halted</Badge>}
            {preIpo && <Badge className="bg-ipo text-background">Pre-IPO</Badge>}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{company.name}</h1>
          <p className="text-sm text-muted-foreground">
            {company.owners.length > 0 ? <>Run by <span className="text-foreground">{company.owners.join(", ")}</span></> : "No owners yet"}
            {company.listedAt && <> · listed {new Date(company.listedAt).toLocaleDateString()}</>}
          </p>
        </div>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <LivePrice value={quote.price} className="text-4xl font-semibold" />
          {!preIpo && (
            <div className="flex items-center gap-2 text-sm">
              <Change value={quote.change} />
              <span className="text-muted-foreground">{RANGE_LABEL[range]}</span>
            </div>
          )}
        </div>
      </div>

      {preIpo ? (
        <Card className="ring-ipo/35">
          <CardContent className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Rocket className="mt-0.5 size-5 text-ipo" />
              <div>
                <p className="font-medium">The market hasn&apos;t launched yet.</p>
                <p className="text-sm text-muted-foreground">
                  Reserve {company.symbol} in the IPO at {money(company.ipoPrice ?? quote.price)} a share. Every company
                  lists at the same moment, and what each raises becomes its starting treasury.
                  {data.position && data.position.ipoShares > 0 && (
                    <> You have <span className="num text-foreground">{count(data.position.ipoShares)}</span> shares reserved.</>
                  )}
                </p>
              </div>
            </div>
            <Link href="/ipo" className={cn(buttonVariants(), "bg-ipo text-background hover:bg-ipo/90")}>
              Go to IPOs
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <Card>
            <CardContent>
              <PriceChart points={data.series} range={range} onRangeChange={setRange} fair={quote.fair} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Order</CardTitle>
              <MarketStatus open={data.open} />
            </CardHeader>
            <CardContent>
              {data.position ? (
                <OrderTicket
                  symbol={company.symbol}
                  price={quote.price}
                  depth={quote.depth}
                  maxOrder={quote.maxOrder}
                  sellFeePercent={quote.sellFeePercent}
                  ownedShares={data.position.shares}
                  cash={data.position.cash}
                  marketOpen={data.open}
                  halted={company.isHalted}
                  onFilled={() => {
                    refresh();
                    refreshAll();
                  }}
                />
              ) : (
                <Link href="/signin" className={buttonVariants({ className: "w-full" })}>
                  Sign in to trade
                </Link>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {!preIpo && (
        <Card>
          <CardContent className="grid grid-cols-2 gap-6 sm:grid-cols-4 lg:grid-cols-8">
            <Stat label="Your shares" value={count(data.position?.shares ?? 0)} hint={data.position ? money((data.position.shares ?? 0) * quote.price) : undefined} />
            <Stat label="Market cap" value={compactMoney(quote.marketCap)} />
            <Stat
              label="Fair value"
              value={money(quote.fair)}
              hint={
                Math.abs(gap) < 0.5 ? "Trading at fair" : (
                  <span className={gap < 0 ? "text-up" : "text-down"}>
                    {Math.abs(gap).toFixed(1)}% {gap < 0 ? "below" : "above"}
                  </span>
                )
              }
            />
            <Stat label="Shares out" value={count(quote.sharesOutstanding)} />
            <Stat label="Holders" value={count(data.holders)} />
            <Stat label="10% move" value={count(Math.round(quote.depth * Math.log(1.1)))} hint="Shares it takes to buy" />
            <Stat label="Max order" value={count(quote.maxOrder)} />
            <Stat label="Treasury" value={compactMoney(f.cash)} hint={f.profitPerHour > 0 ? `${money(f.profitPerHour)}/hr` : "No production"} />
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>What drives the price</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
              {company.description && <p className="text-muted-foreground">{company.description}</p>}
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  { label: "Treasury", value: f.cash, hint: "Cash in the bank" },
                  { label: "Factories", value: f.salvage, hint: `Half of what ${count(f.factories)} cost to build` },
                  { label: "Earnings power", value: f.earningsValue, hint: `${money(f.profitPerHour)}/hr of output` },
                ].map((part) => (
                  <div key={part.label} className="rounded-xl border bg-panel p-3">
                    <div className="eyebrow mb-1">{part.label}</div>
                    <div className="num text-lg">{compactMoney(part.value)}</div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{part.hint}</p>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Added up and split over {count(quote.sharesOutstanding)} shares, that&apos;s a fair value of{" "}
                <span className="num text-foreground">{money(f.bookPerShare)}</span> a share. Nobody sets it: it
                rises as the company&apos;s factories earn. Buying pushes the price above it and selling below it,
                and it drifts back over time.
              </p>
            </CardContent>
          </Card>

          {data.press.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Megaphone className="size-4 text-primary" /> Press releases
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col divide-y">
                {data.press.map((p) => (
                  <article key={p.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="font-medium">{p.title}</h3>
                      <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(p.createdAt)}</span>
                    </div>
                    <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{p.body}</p>
                  </article>
                ))}
              </CardContent>
            </Card>
          )}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Time &amp; sales</CardTitle>
          </CardHeader>
          <CardContent>
            {data.tape.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No trades yet.</p>
            ) : (
              <div className="num flex flex-col text-xs">
                <div className="eyebrow grid grid-cols-[3rem_1fr_auto_auto] gap-3 border-b pb-2">
                  <span>Side</span>
                  <span>Who</span>
                  <span className="text-right">Qty</span>
                  <span className="w-16 text-right">Price</span>
                </div>
                {data.tape.map((t) => (
                  <div key={t.id} className="grid grid-cols-[3rem_1fr_auto_auto] items-center gap-3 border-b border-border/50 py-1.5 last:border-0">
                    <span className={t.side === "BUY" ? "text-up" : "text-down"}>{t.side}</span>
                    <span className="truncate font-sans text-muted-foreground" title={timeAgo(t.at)}>
                      {t.who}
                    </span>
                    <span className="text-right">{count(t.shares)}</span>
                    <span className="w-16 text-right">{money(t.price)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
