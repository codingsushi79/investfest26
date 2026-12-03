"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { CandlestickChart, Rocket, Users } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { TickerBadge } from "@/components/market/figures";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AC } from "@/lib/autocomplete";
import { compactMoney, count, money } from "@/lib/format";
import { useLive, useLiveRefresh } from "@/lib/live";
import { MARKET_REFRESH_MS } from "@/lib/use-market";
import { cn } from "@/lib/utils";

type Book = {
  symbol: string;
  name: string;
  description: string | null;
  sector: string | null;
  owners: string[];
  isMine: boolean;
  price: number;
  maxShares: number | null;
  shares: number;
  raised: number;
  investors: number;
  mine: { shares: number; amount: number } | null;
};

type IpoState = {
  phase: string;
  launchedAt: string | null;
  cash: number | null;
  books: Book[];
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

function BookCard({ book, cash, onChange }: { book: Book; cash: number; onChange: () => void }) {
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const shares = Math.max(0, Math.floor(Number(raw) || 0));
  const cost = shares * book.price;
  const left = book.maxShares ? Math.max(0, book.maxShares - book.shares) : null;
  const affordable = Math.floor(cash / book.price);
  const max = left !== null ? Math.min(left, affordable) : affordable;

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
            {book.isMine && <Badge className="bg-ipo text-background">You own it</Badge>}
          </div>
          <CardTitle className="text-lg">{book.name}</CardTitle>
          <p className="text-xs text-muted-foreground">
            {book.owners.length > 0 ? `Run by ${book.owners.join(", ")}` : "Owners not signed up yet"}
          </p>
        </div>
        <div className="text-right">
          <div className="eyebrow">Offer price</div>
          <div className="num text-2xl font-bold">{money(book.price)}</div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {book.description && <p className="text-sm text-muted-foreground">{book.description}</p>}

        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between text-sm">
            <span className="num text-lg font-semibold">{money(book.raised)}</span>
            <span className="text-xs text-muted-foreground">
              {book.maxShares ? <>cap {count(book.maxShares)} shares</> : "raised so far"}
            </span>
          </div>
          {book.maxShares && (
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-ipo transition-all"
                style={{ width: `${Math.min(100, (book.shares / book.maxShares) * 100)}%` }}
              />
            </div>
          )}
          <div className="num flex gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <Users className="size-3" /> {count(book.investors)} investor{book.investors === 1 ? "" : "s"}
            </span>
            <span>{count(book.shares)} shares reserved</span>
            {left !== null && <span>{count(left)} left</span>}
          </div>
        </div>

        {book.mine && (
          <div className="flex items-center justify-between rounded-xl bg-ipo/10 px-3 py-2 text-sm">
            <span>
              You have <span className="num font-semibold">{count(book.mine.shares)}</span> shares reserved (
              <span className="num">{money(book.mine.amount)}</span>)
            </span>
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => run("withdraw", { action: "withdraw" })}>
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
              aria-label={`Shares of ${book.symbol} to reserve`}
            />
            <button
              type="button"
              className="eyebrow absolute right-3 top-1/2 -translate-y-1/2 hover:text-foreground"
              onClick={() => setRaw(String(Math.max(0, max)))}
            >
              Max
            </button>
          </div>
          <Button
            type="submit"
            disabled={!!busy || shares === 0 || cost > cash || (left !== null && shares > left)}
            className="bg-ipo text-background hover:bg-ipo/90"
          >
            {busy === "subscribe" ? "…" : shares > 0 ? `Reserve · ${money(cost)}` : "Reserve"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export default function IpoPage() {
  const { data, loading, refresh } = useLive<IpoState>("/api/ipo", { intervalMs: MARKET_REFRESH_MS * 2 });
  const refreshAll = useLiveRefresh();
  const live = data?.phase === "LIVE";
  const totalRaised = data?.books.reduce((sum, b) => sum + b.raised, 0) ?? 0;
  const committed = data?.books.reduce((sum, b) => sum + (b.mine?.amount ?? 0), 0) ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Pre-market"
        title="The IPO"
        description="Every company goes public at the same moment. Until then, reserve shares in any of them at their offer price. What each company raises is the cash it starts with."
      />

      {loading && !data ? (
        <Skeleton className="h-72" />
      ) : live ? (
        <EmptyState
          icon={CandlestickChart}
          title="The market is live"
          description={`Every company listed together${data?.launchedAt ? ` on ${new Date(data.launchedAt).toLocaleString()}` : ""}. Shares now trade on the market.`}
          action={{ href: "/markets", label: "Go to the market" }}
        />
      ) : (
        <>
          <Card className="ring-ipo/35">
            <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-ipo/15 text-ipo">
                  <Rocket className="size-5" />
                </span>
                <div>
                  <p className="font-semibold">The IPO is open</p>
                  <p className="text-sm text-muted-foreground">
                    Trading starts for everyone when the operator launches the market. You can change your mind
                    and withdraw until then.
                  </p>
                </div>
              </div>
              <div className="flex gap-6 sm:text-right">
                <div>
                  <div className="eyebrow">Raised so far</div>
                  <div className="num text-xl font-bold">{compactMoney(totalRaised)}</div>
                </div>
                <div>
                  <div className="eyebrow">You&apos;ve reserved</div>
                  <div className="num text-xl font-bold">{money(committed)}</div>
                </div>
              </div>
            </CardContent>
          </Card>

          {data && data.books.length === 0 ? (
            <EmptyState icon={Rocket} title="No companies yet" description="The operator hasn't set any companies up." />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {data?.books.map((book) => (
                <BookCard
                  key={book.symbol}
                  book={book}
                  cash={data.cash ?? 0}
                  onChange={() => {
                    refresh();
                    refreshAll();
                  }}
                />
              ))}
            </div>
          )}

          <Card>
            <CardHeader>
              <CardTitle>How it works</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="grid gap-4 text-sm text-muted-foreground sm:grid-cols-2 lg:grid-cols-4">
                {[
                  "Reserve shares in any company at its offer price. The cash is held for you and still counts toward your portfolio.",
                  "Change your mind? Withdraw any time before launch for a full refund.",
                  "At launch every company lists at once. You get your shares, and each company gets what it raised as its treasury.",
                  "Then the market opens for everyone, and owners spend their treasury on factories that drive the share price.",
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

          <p className="text-center text-sm text-muted-foreground">
            Run a company? Its dashboard is under{" "}
            <Link href="/corp" className={cn(buttonVariants({ variant: "link" }), "h-auto p-0")}>
              Corporate
            </Link>
            .
          </p>
        </>
      )}
    </div>
  );
}
