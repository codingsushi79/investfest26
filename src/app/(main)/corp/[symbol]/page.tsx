"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  Banknote,
  Building2,
  CandlestickChart,
  Hammer,
  Megaphone,
  Rocket,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Delta, LivePrice, Stat, TickerBadge } from "@/components/market/figures";
import { MarketStatus } from "@/components/market/market-status";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { AC } from "@/lib/autocomplete";
import { compactMoney, count, duration, money, timeAgo } from "@/lib/format";
import { useLive, useLiveRefresh } from "@/lib/live";
import { cn } from "@/lib/utils";

type CorpDashboard = {
  at: number;
  open: boolean;
  company: {
    symbol: string;
    name: string;
    description: string | null;
    sector: string | null;
    status: string;
    ceo: string | null;
    listedAt: string | null;
    ipoPrice: number | null;
    ipoMaxShares: number | null;
    ipoMinRaise: number | null;
    ipoRaised: number;
    ipoShares: number;
    ipoInvestors: number;
  };
  market: { price: number; fair: number; sharesOutstanding: number; marketCap: number };
  treasury: {
    cash: number;
    profitPerHourNow: number;
    profitPerHourCommitted: number;
    salvage: number;
    earningsValue: number;
    equity: number;
    bookPerShare: number;
    lifetimeRevenue: number;
    heldShares: number;
    earningsMultipleHours: number;
  };
  factories: Array<{
    id: string;
    type: string;
    name: string;
    level: number;
    invested: number;
    readyAt: number;
    building: boolean;
    profitPerHour: number;
    upgradeCost: number | null;
    salvage: number;
  }>;
  catalog: Array<{
    kind: string;
    name: string;
    owned: number;
    cost: number;
    buildMinutes: number;
    profitPerHour: number;
    impactPerShare: number;
  }>;
  maxLevel: number;
  shareholders: Array<{ name: string; kind: string; shares: number }>;
  ledger: Array<{ id: string; kind: string; amount: number; note: string | null; createdAt: string }>;
  press: Array<{ id: string; title: string; body: string; createdAt: string }>;
};

/** A clock that ticks once a second, for countdowns and the live treasury. */
function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

async function act(symbol: string, body: object) {
  const response = await fetch(`/api/corp/${symbol}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "That didn't work");
  return data.message as string;
}

function ValuationBar({ d }: { d: CorpDashboard }) {
  const shares = Math.max(d.market.sharesOutstanding, 1);
  const parts = [
    { label: "Cash", value: d.treasury.cash / shares, color: "bg-chart-3" },
    { label: "Plant", value: d.treasury.salvage / shares, color: "bg-chart-4" },
    { label: `Earnings (${d.treasury.earningsMultipleHours}h)`, value: d.treasury.earningsValue / shares, color: "bg-up" },
  ];
  const total = parts.reduce((sum, p) => sum + Math.abs(p.value), 0) || 1;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex h-3 overflow-hidden rounded-full bg-muted">
        {parts.map((p) =>
          Math.abs(p.value) > 0 ? (
            <div key={p.label} className={cn(p.color, "h-full")} style={{ width: `${(Math.abs(p.value) / total) * 100}%` }} />
          ) : null
        )}
      </div>
      <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-3">
        {parts.map((p) => (
          <div key={p.label} className="flex items-center gap-2 text-xs">
            <span className={cn("size-2 rounded-sm", p.color)} />
            <span className="text-muted-foreground">{p.label}</span>
            <span className="num ml-auto">{money(p.value)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function CorporateDashboard({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol: raw } = use(params);
  const symbol = raw.toUpperCase();
  const { data, error, refresh } = useLive<CorpDashboard>(`/api/corp/${symbol}`, { intervalMs: 5000 });
  const refreshAll = useLiveRefresh();
  const now = useNow();
  const [busy, setBusy] = useState<string | null>(null);
  const [dps, setDps] = useState("");
  const [press, setPress] = useState({ title: "", body: "" });

  async function run(key: string, body: object, after?: () => void) {
    setBusy(key);
    try {
      toast.success(await act(symbol, body));
      after?.();
      refresh();
      refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't work");
    } finally {
      setBusy(null);
    }
  }

  async function ipo(action: "list" | "cancel") {
    setBusy(action);
    try {
      const response = await fetch(`/api/ipo/${symbol}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      toast.success(result.message);
      refresh();
      refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't work");
    } finally {
      setBusy(null);
    }
  }

  if (error === "HTTP 403" || error === "HTTP 404") {
    return (
      <EmptyState
        icon={Building2}
        title={error === "HTTP 403" ? "Not your company" : `No company called ${symbol}`}
        description={error === "HTTP 403" ? "Only the CEO (or the operator) can open this dashboard." : "Check the ticker."}
        action={{ href: "/corp", label: "Back to corporate" }}
      />
    );
  }

  if (!data) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-16 w-96" />
        <Skeleton className="h-32" />
        <Skeleton className="h-96" />
      </div>
    );
  }

  const { company, market, treasury: t } = data;
  const listed = company.status === "LISTED";
  // Production keeps landing between polls, so run the treasury forward locally.
  const elapsedHours = data.open ? Math.max(0, now - data.at) / 3_600_000 : 0;
  const liveCash = t.cash + t.profitPerHourNow * elapsedHours;
  const dividendPerShare = Math.max(0, Number(dps) || 0);
  const dividendTotal = dividendPerShare * t.heldShares;

  return (
    <div className="flex flex-col gap-6">
      <Link href="/corp" className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Corporate
      </Link>

      <PageHeader
        eyebrow={
          <span className="flex items-center gap-2">
            <TickerBadge symbol={company.symbol} tone={listed ? "default" : "ipo"} />
            <span>CEO dashboard</span>
          </span>
        }
        title={company.name}
        description={company.description ?? undefined}
      >
        <MarketStatus open={data.open} />
        {listed && (
          <Link href={`/markets/${company.symbol}`} className={buttonVariants({ variant: "outline" })}>
            <CandlestickChart data-icon="inline-start" /> Stock page
          </Link>
        )}
      </PageHeader>

      {!listed && (
        <Card className="ring-ipo/35">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Rocket className="size-4 text-ipo" /> IPO book is open
            </CardTitle>
            <CardDescription>
              Investors are subscribing at {money(company.ipoPrice ?? 0)} a share. When you list, they get their
              shares and you get the cash. Factories unlock once you&apos;re listed.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Raised" value={money(company.ipoRaised)} />
              <Stat label="Shares" value={count(company.ipoShares)} hint={company.ipoMaxShares ? `of ${count(company.ipoMaxShares)}` : "no cap"} />
              <Stat label="Investors" value={count(company.ipoInvestors)} />
              <Stat label="Minimum" value={company.ipoMinRaise ? money(company.ipoMinRaise) : "None"} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => ipo("list")}
                disabled={!!busy || company.ipoShares === 0 || (!!company.ipoMinRaise && company.ipoRaised < company.ipoMinRaise)}
                className="bg-ipo text-background hover:bg-ipo/90"
              >
                <Rocket data-icon="inline-start" /> {busy === "list" ? "Listing…" : `List ${company.symbol} now`}
              </Button>
              <Button
                variant="destructive"
                disabled={!!busy}
                onClick={() => {
                  if (window.confirm(`Cancel the ${company.symbol} IPO and refund everyone?`)) ipo("cancel");
                }}
              >
                Cancel IPO
              </Button>
              <Link href="/ipo" className={buttonVariants({ variant: "ghost" })}>
                See the book
              </Link>
            </div>
          </CardContent>
        </Card>
      )}

      {listed && (
        <>
          <Card>
            <CardContent className="grid grid-cols-2 gap-6 md:grid-cols-3 lg:grid-cols-6">
              <div className="col-span-2 flex flex-col gap-1 md:col-span-1 lg:col-span-2 lg:border-r lg:pr-6">
                <span className="eyebrow">Treasury</span>
                <span className="num text-3xl font-semibold">{money(liveCash)}</span>
                <span className="num text-xs text-up">
                  {t.profitPerHourNow > 0 ? `+${money(t.profitPerHourNow)}/hr` : data.open ? "Nothing producing yet" : "Production paused"}
                </span>
              </div>
              <Stat label="Share price" value={<LivePrice value={market.price} />} />
              <Stat label="Fair value" value={money(market.fair)} hint={market.price < market.fair ? "Stock should drift up" : market.price > market.fair ? "Stock should drift down" : "At fair"} />
              <Stat label="Market cap" value={compactMoney(market.marketCap)} hint={`${count(market.sharesOutstanding)} shares`} />
              <Stat label="Lifetime revenue" value={compactMoney(t.lifetimeRevenue)} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>What sets your share price</CardTitle>
              <CardDescription>
                Nobody types in a price. Fair value per share is your treasury, half of what you&apos;ve sunk into
                factories, and {t.earningsMultipleHours} hours of committed profit, split over your shares. Trading
                pushes the price around that, and it drifts back. Build well and the stock climbs as you earn.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ValuationBar d={data} />
            </CardContent>
          </Card>

          <div className="flex flex-col gap-3">
            <div className="flex items-end justify-between">
              <div>
                <h2 className="text-lg font-semibold">Factories</h2>
                <p className="text-sm text-muted-foreground">
                  {data.factories.length === 0 ? "Nothing built yet." : `${data.factories.length} factor${data.factories.length === 1 ? "y" : "ies"} · ${money(t.profitPerHourCommitted)}/hr when all are running`}
                </p>
              </div>
            </div>
            {data.factories.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {data.factories.map((f) => {
                  const remaining = f.readyAt - now;
                  const building = remaining > 0;
                  return (
                    <Card key={f.id} size="sm">
                      <CardContent className="flex flex-col gap-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <span className={cn("flex size-9 items-center justify-center rounded-md", building ? "bg-ipo/12 text-ipo" : "bg-primary/12 text-primary")}>
                              {building ? <Hammer className="size-4" /> : <Building2 className="size-4" />}
                            </span>
                            <div>
                              <div className="font-medium">{f.name}</div>
                              <div className="flex gap-0.5 pt-1" aria-label={`Level ${f.level} of ${data.maxLevel}`}>
                                {Array.from({ length: data.maxLevel }, (_, i) => (
                                  <span key={i} className={cn("h-1 w-4 rounded-full", i < f.level ? "bg-primary" : "bg-muted")} />
                                ))}
                              </div>
                            </div>
                          </div>
                          <div className="text-right">
                            {building ? (
                              <>
                                <div className="eyebrow text-ipo">Building</div>
                                <div className="num text-sm">{duration(remaining)}</div>
                              </>
                            ) : (
                              <>
                                <div className="eyebrow">Output</div>
                                <div className="num text-sm text-up">{money(f.profitPerHour)}/hr</div>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1"
                            disabled={building || f.upgradeCost === null || !!busy || liveCash < (f.upgradeCost ?? Infinity)}
                            onClick={() => run(`up-${f.id}`, { action: "upgrade", factoryId: f.id })}
                          >
                            <TrendingUp data-icon="inline-start" />
                            {f.upgradeCost === null ? "Max level" : `Upgrade · ${compactMoney(f.upgradeCost)}`}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Sell off this ${f.name} factory for ${money(f.salvage)}`}
                            title={`Sell off for ${money(f.salvage)}`}
                            disabled={!!busy}
                            onClick={() => {
                              if (window.confirm(`Sell off this ${f.name} factory for ${money(f.salvage)}?`)) {
                                run(`rm-${f.id}`, { action: "demolish", factoryId: f.id });
                              }
                            }}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-3">
            <div>
              <h2 className="text-lg font-semibold">Build</h2>
              <p className="text-sm text-muted-foreground">
                Ten product lines, cheapest first. A second factory of the same kind costs 15% more. &ldquo;Fair
                value&rdquo; is how much the build moves your fair value per share the moment you commit; after that,
                every hour it runs adds more.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              {data.catalog.map((c) => {
                const payback = c.profitPerHour > 0 ? c.cost / c.profitPerHour : null;
                const affordable = liveCash >= c.cost;
                return (
                  <Card key={c.kind} size="sm" className={cn(!affordable && "opacity-70")}>
                    <CardContent className="flex h-full flex-col gap-3">
                      <div className="flex items-start justify-between">
                        <div className="font-medium">{c.name}</div>
                        {c.owned > 0 && <Badge variant="outline">×{c.owned}</Badge>}
                      </div>
                      <dl className="num mt-auto grid grid-cols-2 gap-y-1 text-xs">
                        <dt className="text-muted-foreground">Cost</dt>
                        <dd className="text-right">{money(c.cost, { cents: false })}</dd>
                        <dt className="text-muted-foreground">Build</dt>
                        <dd className="text-right">{duration(c.buildMinutes * 60_000)}</dd>
                        <dt className="text-muted-foreground">Output</dt>
                        <dd className="text-right text-up">{money(c.profitPerHour)}/hr</dd>
                        {payback !== null && (
                          <>
                            <dt className="text-muted-foreground">Pays back</dt>
                            <dd className="text-right">{payback.toFixed(1)}h</dd>
                          </>
                        )}
                        <dt className="text-muted-foreground">Fair value</dt>
                        <dd className="text-right">
                          <Delta value={c.impactPerShare} />
                        </dd>
                      </dl>
                      <Button
                        size="sm"
                        disabled={!affordable || !!busy}
                        onClick={() => run(`build-${c.kind}`, { action: "build", kind: c.kind })}
                      >
                        <Hammer data-icon="inline-start" />
                        {busy === `build-${c.kind}` ? "Starting…" : affordable ? "Build" : "Can't afford"}
                      </Button>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Banknote className="size-4 text-up" /> Pay a dividend
                </CardTitle>
                <CardDescription>
                  Cash from the treasury goes to every shareholder, players and firms alike. The stock drops by the
                  dividend, the way a real one goes ex-dividend.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  className="flex flex-col gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (dividendPerShare > 0) run("dividend", { action: "dividend", perShare: dividendPerShare }, () => setDps(""));
                  }}
                >
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="dps">Per share</Label>
                    <Input
                      id="dps"
                      type="number"
                      min={0.01}
                      step="0.01"
                      value={dps}
                      onChange={(e) => setDps(e.target.value)}
                      placeholder="0.50"
                      className="num"
                      autoComplete={AC.off}
                    />
                  </div>
                  <div className="num flex justify-between rounded-md border bg-panel px-3 py-2 text-sm">
                    <span className="text-muted-foreground">{count(t.heldShares)} shares held</span>
                    <span>Total {money(dividendTotal)}</span>
                  </div>
                  <Button type="submit" disabled={!!busy || dividendTotal <= 0 || dividendTotal > liveCash}>
                    {busy === "dividend" ? "Paying…" : dividendTotal > liveCash ? "More than the treasury holds" : "Pay dividend"}
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Shareholders</CardTitle>
              </CardHeader>
              <CardContent>
                {data.shareholders.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nobody holds shares yet.</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {data.shareholders.map((h) => (
                      <div key={`${h.kind}-${h.name}`} className="flex items-center gap-3 text-sm">
                        <span className="min-w-0 flex-1 truncate">
                          {h.name}
                          {h.kind === "firm" && <Badge variant="outline" className="ml-2">firm</Badge>}
                        </span>
                        <div className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-muted sm:block">
                          <div className="h-full bg-primary" style={{ width: `${(h.shares / Math.max(t.heldShares, 1)) * 100}%` }} />
                        </div>
                        <span className="num w-20 text-right">{count(h.shares)}</span>
                        <span className="num w-14 text-right text-xs text-muted-foreground">
                          {((h.shares / Math.max(market.sharesOutstanding, 1)) * 100).toFixed(1)}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Megaphone className="size-4 text-primary" /> Press releases
            </CardTitle>
            <CardDescription>Shown on your stock page. Tell investors what you&apos;re building.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                run("press", { action: "press", ...press }, () => setPress({ title: "", body: "" }));
              }}
            >
              <Input
                placeholder="Headline"
                value={press.title}
                onChange={(e) => setPress((p) => ({ ...p, title: e.target.value }))}
                maxLength={120}
                autoComplete={AC.off}
              />
              <Textarea
                placeholder="What's new?"
                value={press.body}
                onChange={(e) => setPress((p) => ({ ...p, body: e.target.value }))}
                rows={3}
                maxLength={4000}
              />
              <Button type="submit" variant="outline" disabled={!!busy || press.title.trim().length < 3 || !press.body.trim()}>
                Publish
              </Button>
            </form>
            {data.press.map((p) => (
              <article key={p.id} className="border-t pt-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-medium">{p.title}</h3>
                  <span className="text-xs text-muted-foreground">{timeAgo(p.createdAt)}</span>
                </div>
                <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{p.body}</p>
              </article>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Ledger</CardTitle>
            <CardDescription>Every movement of the treasury. Production is counted continuously and isn&apos;t listed line by line.</CardDescription>
          </CardHeader>
          <CardContent>
            {data.ledger.length === 0 ? (
              <p className="text-sm text-muted-foreground">No entries yet.</p>
            ) : (
              <div className="flex flex-col divide-y text-sm">
                {data.ledger.map((entry) => (
                  <div key={entry.id} className="flex items-center gap-3 py-2">
                    <span className="eyebrow w-20">{entry.kind}</span>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">{entry.note}</span>
                    <Delta value={entry.amount} />
                    <span className="w-16 text-right text-xs text-muted-foreground">{timeAgo(entry.createdAt)}</span>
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
