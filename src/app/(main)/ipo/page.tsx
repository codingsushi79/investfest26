"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Factory, Rocket, Users } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Change, TickerBadge } from "@/components/market/figures";
import { MarketStatus } from "@/components/market/market-status";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AC } from "@/lib/autocomplete";
import { featuresConfig } from "@/lib/config";
import { compactMoney, count, money, timeAgo } from "@/lib/format";
import { useLive, useLiveRefresh } from "@/lib/live";
import { MARKET_REFRESH_MS, useMarketFeed } from "@/lib/use-market";
import { cn } from "@/lib/utils";

type Book = {
  symbol: string;
  name: string;
  description: string | null;
  sector: string | null;
  ceo: string | null;
  isMine: boolean;
  canManage: boolean;
  createdAt: string;
  price: number;
  maxShares: number | null;
  minRaise: number | null;
  shares: number;
  raised: number;
  investors: number;
  mine: { shares: number; amount: number } | null;
};

type IpoState = {
  open: boolean;
  cash: number | null;
  books: Book[];
  recent: Array<{ symbol: string; name: string; ipoPrice: number; listedAt: string; raised: number }>;
};

async function post(symbol: string, body: object) {
  const response = await fetch(`/api/ipo/${symbol}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "That didn't work");
  return data.message as string;
}

function BookCard({ book, cash, marketOpen, onChange }: { book: Book; cash: number; marketOpen: boolean; onChange: () => void }) {
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const shares = Math.max(0, Math.floor(Number(raw) || 0));
  const cost = shares * book.price;
  const left = book.maxShares ? Math.max(0, book.maxShares - book.shares) : null;
  const affordable = Math.floor(cash / book.price);
  const max = left !== null ? Math.min(left, affordable) : affordable;

  const target = book.minRaise ?? (book.maxShares ? book.maxShares * book.price : null);
  const progress = target ? Math.min(100, (book.raised / target) * 100) : null;
  const metMinimum = !book.minRaise || book.raised >= book.minRaise;

  async function run(label: string, body: object) {
    setBusy(label);
    try {
      toast.success(await post(book.symbol, body));
      setRaw("");
      onChange();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That didn't work");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className={cn(book.mine && "ring-ipo/40")}>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <TickerBadge symbol={book.symbol} tone="ipo" />
            {book.sector && <Badge variant="outline">{book.sector}</Badge>}
            {book.isMine && <Badge className="bg-ipo text-background">Your company</Badge>}
          </div>
          <CardTitle className="text-lg">{book.name}</CardTitle>
          <p className="text-xs text-muted-foreground">
            {book.ceo ? `CEO ${book.ceo}` : "No CEO yet"} · book opened {timeAgo(book.createdAt)}
          </p>
        </div>
        <div className="text-right">
          <div className="eyebrow">Offer price</div>
          <div className="num text-2xl font-semibold">{money(book.price)}</div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {book.description && <p className="text-sm text-muted-foreground">{book.description}</p>}

        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between text-sm">
            <span className="num text-lg font-medium">{money(book.raised)}</span>
            <span className="text-xs text-muted-foreground">
              {book.minRaise ? <>needs {money(book.minRaise)} to list</> : book.maxShares ? <>cap {count(book.maxShares)} shares</> : "no cap"}
            </span>
          </div>
          {progress !== null && (
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className={cn("h-full rounded-full transition-all", metMinimum ? "bg-up" : "bg-ipo")}
                style={{ width: `${progress}%` }}
              />
            </div>
          )}
          <div className="num flex gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1"><Users className="size-3" /> {count(book.investors)} investor{book.investors === 1 ? "" : "s"}</span>
            <span>{count(book.shares)} shares reserved</span>
            {left !== null && <span>{count(left)} left</span>}
          </div>
        </div>

        {book.mine && (
          <div className="flex items-center justify-between rounded-md border border-ipo/30 bg-ipo/8 px-3 py-2 text-sm">
            <span>
              You&apos;re in for <span className="num font-medium">{count(book.mine.shares)}</span> shares (
              <span className="num">{money(book.mine.amount)}</span>)
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={!!busy}
              onClick={() => run("withdraw", { action: "withdraw" })}
            >
              {busy === "withdraw" ? "…" : "Withdraw"}
            </Button>
          </div>
        )}

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (shares > 0) run("subscribe", { action: "subscribe", shares });
          }}
        >
          <div className="relative flex-1">
            <Input
              inputMode="numeric"
              placeholder="Shares"
              value={raw}
              onChange={(e) => setRaw(e.target.value.replace(/[^\d]/g, ""))}
              className="num pr-14"
              autoComplete={AC.off}
              aria-label={`Shares of ${book.symbol} to subscribe for`}
            />
            <button
              type="button"
              className="eyebrow absolute right-2 top-1/2 -translate-y-1/2 hover:text-foreground"
              onClick={() => setRaw(String(Math.max(0, max)))}
            >
              Max
            </button>
          </div>
          <Button
            type="submit"
            disabled={!marketOpen || !!busy || shares === 0 || cost > cash || (left !== null && shares > left)}
            className="bg-ipo text-background hover:bg-ipo/90"
          >
            {busy === "subscribe" ? "…" : shares > 0 ? `Subscribe · ${money(cost)}` : "Subscribe"}
          </Button>
        </form>

        {book.canManage && (
          <div className="flex flex-wrap items-center gap-2 border-t pt-4">
            <span className="eyebrow mr-auto">CEO controls</span>
            <Button
              size="sm"
              variant="outline"
              disabled={!!busy || book.shares === 0 || !metMinimum}
              onClick={() => run("list", { action: "list" })}
            >
              <Rocket data-icon="inline-start" /> {busy === "list" ? "Listing…" : "List now"}
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={!!busy}
              onClick={() => {
                if (window.confirm(`Cancel the ${book.symbol} IPO and refund everyone?`)) run("cancel", { action: "cancel" });
              }}
            >
              Cancel IPO
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function IpoPage() {
  const { data, loading, refresh } = useLive<IpoState>("/api/ipo", { intervalMs: MARKET_REFRESH_MS * 2 });
  const { data: feed } = useMarketFeed();
  const refreshAll = useLiveRefresh();
  const priceOf = new Map(feed?.companies.map((c) => [c.symbol, c.price]) ?? []);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Primary market"
        title="IPOs"
        description="Back a company before it lists. Everyone pays the same offer price, and whatever the book raises is the cash the company starts with."
      >
        <MarketStatus open={data?.open} />
        {featuresConfig.corporate && featuresConfig.companyFounding && (
          <Link href="/corp" className={buttonVariants({ variant: "outline" })}>
            <Factory data-icon="inline-start" /> Found a company
          </Link>
        )}
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="flex flex-col gap-4">
          {loading && !data ? (
            <Skeleton className="h-72" />
          ) : !data || data.books.length === 0 ? (
            <EmptyState
              icon={Rocket}
              title="No IPOs open right now"
              description="When a company opens its book it shows up here. Or found one yourself."
              action={featuresConfig.companyFounding ? { href: "/corp", label: "Found a company" } : undefined}
            />
          ) : (
            data.books.map((book) => (
              <BookCard
                key={book.symbol}
                book={book}
                cash={data.cash ?? 0}
                marketOpen={data.open}
                onChange={() => {
                  refresh();
                  refreshAll();
                }}
              />
            ))
          )}
        </div>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>How it works</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="flex flex-col gap-3 text-sm text-muted-foreground">
                {[
                  "Reserve shares at the offer price. Your cash goes into escrow and still counts toward your portfolio.",
                  "Change your mind? Withdraw any time before listing for a full refund.",
                  "When the CEO lists, you get your shares and the company gets the cash as its treasury.",
                  "From then on it trades on the live market, and the CEO spends the treasury on factories.",
                ].map((step, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="num flex size-6 shrink-0 items-center justify-center rounded-full bg-ipo/15 text-xs font-bold text-ipo">
                      {i + 1}
                    </span>
                    {step}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>

          {data && data.recent.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Recent listings</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-1">
                {data.recent.map((r) => {
                  const now = priceOf.get(r.symbol);
                  return (
                    <Link
                      key={r.symbol}
                      href={`/markets/${r.symbol}`}
                      className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-muted/60"
                    >
                      <TickerBadge symbol={r.symbol} />
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-sm">{r.name}</span>
                        <span className="num text-xs text-muted-foreground">
                          IPO {money(r.ipoPrice)} · raised {compactMoney(r.raised)}
                        </span>
                      </div>
                      {now !== undefined && <Change value={((now - r.ipoPrice) / r.ipoPrice) * 100} arrow={false} />}
                    </Link>
                  );
                })}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
