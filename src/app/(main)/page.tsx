"use client";

import Link from "next/link";
import {
  ArrowRight,
  CandlestickChart,
  Factory,
  Rocket,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { Change, Delta, LivePrice, Stat, TickerBadge } from "@/components/market/figures";
import { Sparkline } from "@/components/market/sparkline";
import { PageHeader } from "@/components/page-header";
import { PortfolioTable } from "@/components/PortfolioTable";
import { UsernameForm } from "@/components/UsernameForm";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { appConfig, featuresConfig } from "@/lib/config";
import { compactMoney, count, money, timeAgo } from "@/lib/format";
import { useLive } from "@/lib/live";
import { MARKET_REFRESH_MS, useMarketFeed, type MarketFeedRow } from "@/lib/use-market";
import { cn } from "@/lib/utils";

type Dashboard = {
  user: { id: string; username: string; balance: number };
  isOperator: boolean;
  market: { open: boolean };
  runs: Array<{ symbol: string; name: string; status: string }>;
  holdings: Array<{
    symbol: string;
    name: string;
    shares: number;
    latestPrice: number;
    value: number;
    avgCost: number | null;
    gain: number | null;
  }>;
  crypto: Array<{ cryptoId: string; symbol: string; units: number; price: number; value: number }>;
  firmStakes: Array<{ firmId: string; name: string; slug: string; units: number; value: number; isManager: boolean }>;
  ipo: Array<{ symbol: string; name: string; shares: number; amount: number }>;
  recent: Array<{ id: string; type: string; symbol: string; shares: number; price: number; createdAt: string }>;
  cash: number;
  stockValue: number;
  ipoValue: number;
  invested: number;
  netWorth: number;
};

function Landing() {
  const features = [
    {
      icon: CandlestickChart,
      title: "Prices that react",
      body: "Every buy lifts a stock and every sale weighs on it. Big orders move it more.",
    },
    {
      icon: Rocket,
      title: "Get in before the IPO",
      body: "Back a company before it lists. What it raises is the cash it starts with.",
    },
    {
      icon: Factory,
      title: "Run the company",
      body: "As CEO, build factories across ten product lines. The stock is worth what you build.",
    },
  ];

  return (
    <div className="flex flex-col gap-20 py-8 sm:py-14">
      <section className="mx-auto flex max-w-3xl flex-col items-center gap-7 text-center">
        <span className="rounded-full bg-primary/10 px-4 py-1.5 text-sm font-semibold text-primary">
          A live stock market for your class
        </span>
        <h1 className="text-5xl font-extrabold leading-[1.02] tracking-tight sm:text-7xl">
          Trade it. Build it.
          <br />
          <span className="text-gradient">Watch it move.</span>
        </h1>
        <p className="max-w-xl text-lg text-muted-foreground">
          {appConfig.title} is a market where prices come from real decisions: the factories CEOs build and
          the trades everyone makes.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link href="/signin" className={buttonVariants({ size: "lg" })}>
            Start trading <ArrowRight data-icon="inline-end" />
          </Link>
        </div>
      </section>

      <section className="grid gap-5 md:grid-cols-3">
        {features.map(({ icon: Icon, title, body }) => (
          <Card key={title} className="py-7">
            <CardContent className="flex flex-col gap-4 px-7">
              <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Icon className="size-5" />
              </span>
              <div>
                <div className="text-lg font-bold">{title}</div>
                <p className="mt-1.5 text-muted-foreground">{body}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </section>
    </div>
  );
}

function Movers({ rows }: { rows: MarketFeedRow[] }) {
  const listed = rows.filter((r) => r.status === "LISTED");
  const sorted = [...listed].sort((a, b) => b.change24h - a.change24h);
  const gainers = sorted.slice(0, 3).filter((r) => r.change24h > 0);
  const losers = sorted.reverse().slice(0, 3).filter((r) => r.change24h < 0);
  const active = [...listed].sort((a, b) => b.volume24h - a.volume24h).slice(0, 3).filter((r) => r.volume24h > 0);

  const Row = ({ r, right }: { r: MarketFeedRow; right: React.ReactNode }) => (
    <Link
      href={`/markets/${r.symbol}`}
      className="flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-muted/60"
    >
      <TickerBadge symbol={r.symbol} />
      <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{r.name}</span>
      <Sparkline points={r.spark} width={64} height={22} />
      <span className="w-20 text-right">{right}</span>
    </Link>
  );

  const groups = [
    { title: "Gainers", icon: TrendingUp, rows: gainers, right: (r: MarketFeedRow) => <Change value={r.change24h} arrow={false} /> },
    { title: "Losers", icon: TrendingDown, rows: losers, right: (r: MarketFeedRow) => <Change value={r.change24h} arrow={false} /> },
    { title: "Most traded", icon: CandlestickChart, rows: active, right: (r: MarketFeedRow) => <span className="num text-sm">{count(r.volume24h)}</span> },
  ].filter((g) => g.rows.length > 0);

  if (groups.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">Quiet day so far. Be the first to move something.</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      {groups.map(({ title, icon: Icon, rows: list, right }) => (
        <div key={title}>
          <div className="eyebrow mb-1 flex items-center gap-1.5 px-2">
            <Icon className="size-3" /> {title}
          </div>
          {list.map((r) => (
            <Row key={r.symbol} r={r} right={right(r)} />
          ))}
        </div>
      ))}
    </div>
  );
}

export default function DashboardPage() {
  const { data, loading, error } = useLive<Dashboard>("/api/dashboard", { intervalMs: MARKET_REFRESH_MS * 2 });
  const { data: feed } = useMarketFeed(!!data);

  if (loading && !data) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-16 w-80" />
        <div className="grid gap-4 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-96" />
      </div>
    );
  }

  if (!data || error === "HTTP 401") return <Landing />;

  const unrealized = data.holdings.reduce((sum, h) => sum + (h.gain ?? 0), 0);
  const openIpos = feed?.companies.filter((c) => c.status === "PRE_IPO") ?? [];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}
        title={<>Welcome back, {data.user.username}</>}
        description={`Net worth across cash, shares, IPO commitments, crypto and firms.`}
      >
        {data.isOperator && (
          <Link href="/admin" className={buttonVariants({ variant: "outline" })}>
            <ShieldCheck data-icon="inline-start" /> Operator console
          </Link>
        )}
        {featuresConfig.trading && (
          <Link href="/markets" className={buttonVariants()}>
            <CandlestickChart data-icon="inline-start" /> Trade
          </Link>
        )}
      </PageHeader>

      <Card>
        <CardContent className="grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
          <div className="flex flex-col gap-1 sm:col-span-2 lg:col-span-1 lg:border-r lg:pr-6">
            <span className="eyebrow">Net worth</span>
            <LivePrice value={data.netWorth} className="text-4xl font-bold tracking-tight" />
          </div>
          <Stat label="Cash" value={money(data.cash)} />
          <Stat label="Invested" value={money(data.invested)} hint="What the leaderboard ranks" />
          <Stat label="Shares" value={money(data.stockValue)} hint={`${data.holdings.length} position${data.holdings.length === 1 ? "" : "s"}`} />
          <Stat label="Unrealized" value={<Delta value={unrealized} />} hint="On shares, vs what you paid" />
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="flex min-w-0 flex-col gap-6">
          {featuresConfig.portfolios && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>Positions</CardTitle>
                {featuresConfig.leaderboard && (
                  <Link href="/leaderboard" className="text-sm text-primary hover:underline">
                    Leaderboard →
                  </Link>
                )}
              </CardHeader>
              <CardContent>
                <PortfolioTable
                  rows={data.holdings}
                  crypto={data.crypto}
                  firmStakes={data.firmStakes}
                  ipo={data.ipo}
                />
              </CardContent>
            </Card>
          )}

          {data.recent.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Recent activity</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col divide-y">
                {data.recent.map((t) => (
                  <div key={t.id} className="flex items-center gap-3 py-2.5 text-sm">
                    <span
                      className={cn(
                        "eyebrow w-16",
                        t.type === "BUY" ? "text-up" : t.type === "SELL" ? "text-down" : "text-ipo"
                      )}
                    >
                      {t.type === "DIVIDEND" ? "Div" : t.type}
                    </span>
                    <Link href={`/markets/${t.symbol}`} className="num font-medium hover:underline">
                      {t.symbol}
                    </Link>
                    <span className="num text-muted-foreground">
                      {count(t.shares)} × {money(t.price)}
                    </span>
                    <span className="num ml-auto">{money(t.shares * t.price)}</span>
                    <span className="w-16 text-right text-xs text-muted-foreground">{timeAgo(t.createdAt)}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Username</CardTitle>
            </CardHeader>
            <CardContent>
              <UsernameForm initial={data.user.username} />
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          {featuresConfig.trading && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>Today&apos;s movers</CardTitle>
                <Link href="/markets" className="text-sm text-primary hover:underline">
                  All →
                </Link>
              </CardHeader>
              <CardContent>
                {feed ? <Movers rows={feed.companies} /> : <Skeleton className="h-48" />}
              </CardContent>
            </Card>
          )}

          {featuresConfig.ipo && openIpos.length > 0 && (
            <Card className="ring-ipo/35">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <Rocket className="size-4 text-ipo" /> Open IPOs
                </CardTitle>
                <Link href="/ipo" className="text-sm text-ipo hover:underline">
                  Subscribe →
                </Link>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                {openIpos.slice(0, 4).map((c) => (
                  <Link
                    key={c.symbol}
                    href="/ipo"
                    className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-muted/60"
                  >
                    <TickerBadge symbol={c.symbol} tone="ipo" />
                    <span className="min-w-0 flex-1 truncate text-sm">{c.name}</span>
                    <span className="num text-sm text-muted-foreground">{compactMoney(c.ipo?.raised ?? 0)} raised</span>
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}

          {featuresConfig.corporate && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Factory className="size-4 text-primary" /> Corporate
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {data.runs.length > 0 ? (
                  data.runs.map((c) => (
                    <Link
                      key={c.symbol}
                      href={`/corp/${c.symbol}`}
                      className="flex items-center gap-3 rounded-xl border p-3 transition-colors hover:border-primary/40"
                    >
                      <TickerBadge symbol={c.symbol} tone={c.status === "PRE_IPO" ? "ipo" : "default"} />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.name}</span>
                      <ArrowRight className="size-4 text-muted-foreground" />
                    </Link>
                  ))
                ) : (
                  <>
                    <p className="text-sm text-muted-foreground">
                      You don&apos;t run a company yet. Found one, raise money in an IPO, and build it up.
                    </p>
                    <Link href="/corp" className={buttonVariants({ variant: "outline" })}>
                      Go to {appConfig.title} Corporate
                    </Link>
                  </>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
