"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ChevronDown, Lock, Mail, Newspaper, Pause, Play, Rocket, ShieldCheck, X } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { LivePrice, TickerBadge } from "@/components/market/figures";
import { MarketStatus } from "@/components/market/market-status";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AC } from "@/lib/autocomplete";
import { featuresConfig } from "@/lib/config";
import { compactMoney, count, money } from "@/lib/format";
import { useLive, useLiveRefresh } from "@/lib/live";
import { cn } from "@/lib/utils";

type AdminCompany = {
  symbol: string;
  name: string;
  status: string;
  isHalted: boolean;
  price: number;
  fair: number;
  cash: number;
  profitPerHour: number;
  sharesOutstanding: number;
  ipoPrice: number | null;
  ipoMaxShares: number | null;
  ipo: { raised: number; shares: number; investors: number };
  owners: Array<{ email: string; username: string | null }>;
};

type AdminState = {
  game: { phase: string; open: boolean; closedAt: string | null; launchedAt: string | null };
  companies: AdminCompany[];
};

/** Same columns for the header and every row. */
const ROW_GRID =
  "grid grid-cols-[minmax(0,1fr)_6.5rem_2.5rem] items-center sm:grid-cols-[minmax(0,1fr)_10rem_6.5rem_2.5rem] md:grid-cols-[minmax(0,1fr)_10rem_6.5rem_7rem_7rem_2.5rem]";

async function send(url: string, body: object) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "That didn't work");
  return data.message as string | undefined;
}

function CompanyControls({
  company,
  phase,
  onDone,
}: {
  company: AdminCompany;
  phase: string;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [grant, setGrant] = useState("");
  const [offer, setOffer] = useState({
    price: String(company.ipoPrice ?? ""),
    cap: company.ipoMaxShares ? String(company.ipoMaxShares) : "",
  });
  const url = `/api/admin/companies/${company.symbol}`;
  const live = phase === "LIVE";

  async function run(body: object, reset?: () => void) {
    setBusy(true);
    try {
      toast.success((await send(url, body)) ?? "Done");
      reset?.();
      onDone();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't work");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 border-t bg-panel/60 p-5 md:grid-cols-2">
      <div className="flex flex-col gap-3">
        <div className="eyebrow">Owners</div>
        <p className="text-xs text-muted-foreground">
          Anyone who signs in with one of these emails runs {company.symbol}. An email can own one company.
        </p>
        {company.owners.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {company.owners.map((o) => (
              <li
                key={o.email}
                className="flex items-center gap-2 rounded-xl bg-card px-3 py-2 text-sm ring-1 ring-foreground/[0.06]"
              >
                <Mail className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{o.email}</span>
                {o.username ? (
                  <Badge variant="secondary">@{o.username}</Badge>
                ) : (
                  <Badge variant="outline">not signed up</Badge>
                )}
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`Remove ${o.email}`}
                  disabled={busy}
                  onClick={() => run({ action: "removeOwner", email: o.email })}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (email.trim()) run({ action: "addOwner", email: email.trim() }, () => setEmail(""));
          }}
        >
          <Input
            type="email"
            placeholder="owner@school.edu"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete={AC.off}
          />
          <Button type="submit" variant="outline" disabled={busy || !email.trim()}>
            Add owner
          </Button>
        </form>
      </div>

      {live ? (
        <div className="flex flex-col gap-3">
          <div className="eyebrow">Treasury</div>
          <p className="text-xs text-muted-foreground">
            <span className="num">{money(company.cash)}</span> ·{" "}
            <span className="num">{money(company.profitPerHour)}/hr</span>. A grant or fine moves fair value by the
            amount over {count(company.sharesOutstanding)} shares.
          </p>
          <div className="flex gap-2">
            <Input
              type="number"
              step="0.01"
              placeholder="+ grant / − fine"
              value={grant}
              onChange={(e) => setGrant(e.target.value)}
              className="num"
              autoComplete={AC.off}
            />
            <Button
              variant="outline"
              disabled={busy || !Number(grant)}
              onClick={() => run({ action: "grant", amount: Number(grant) }, () => setGrant(""))}
            >
              Apply
            </Button>
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              size="sm"
              variant={company.isHalted ? "default" : "destructive"}
              disabled={busy}
              onClick={() => run({ action: company.isHalted ? "resume" : "halt" })}
            >
              {company.isHalted ? <Play data-icon="inline-start" /> : <Pause data-icon="inline-start" />}
              {company.isHalted ? "Resume trading" : `Halt ${company.symbol}`}
            </Button>
            <Link href={`/corp/${company.symbol}`} className={buttonVariants({ size: "sm", variant: "ghost" })}>
              Owner dashboard →
            </Link>
          </div>
        </div>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            run({ action: "offer", price: Number(offer.price), maxShares: offer.cap ? Number(offer.cap) : null });
          }}
        >
          <div className="eyebrow">IPO offer</div>
          <p className="text-xs text-muted-foreground">
            {company.ipo.investors > 0
              ? "People have reserved shares, so the price is locked. You can still change the cap."
              : "What every investor pays per share, and an optional cap on how many the IPO sells."}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Input
              type="number"
              step="0.01"
              min="0.01"
              aria-label="Offer price"
              placeholder="Price"
              value={offer.price}
              disabled={company.ipo.investors > 0}
              onChange={(e) => setOffer((o) => ({ ...o, price: e.target.value }))}
              className="num"
              autoComplete={AC.off}
            />
            <Input
              type="number"
              min={1}
              step={1}
              aria-label="Share cap"
              placeholder="No cap"
              value={offer.cap}
              onChange={(e) => setOffer((o) => ({ ...o, cap: e.target.value }))}
              className="num"
              autoComplete={AC.off}
            />
          </div>
          <Button type="submit" variant="outline" disabled={busy || !(Number(offer.price) > 0)} className="w-fit">
            Save offer
          </Button>
        </form>
      )}
    </div>
  );
}

export default function AdminPage() {
  const { data, error, refresh } = useLive<AdminState>("/api/admin", { intervalMs: 5000 });
  const refreshAll = useLiveRefresh();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [acting, setActing] = useState(false);

  const done = () => {
    refresh();
    refreshAll();
  };

  if (error === "HTTP 403" || error === "HTTP 401") {
    return (
      <EmptyState
        icon={Lock}
        title="Operator only"
        description="This console is for whoever runs the game."
        action={{ href: "/", label: "Back to dashboard" }}
      />
    );
  }
  if (!data) return <Skeleton className="h-96" />;

  const live = data.game.phase === "LIVE";
  const empty = data.companies.filter((c) => c.status === "PRE_IPO" && c.ipo.investors === 0);
  const raised = data.companies.reduce((sum, c) => sum + c.ipo.raised, 0);
  const unowned = data.companies.filter((c) => c.owners.length === 0);

  async function sessionAction(action: "open" | "close" | "launch") {
    setActing(true);
    try {
      toast.success((await send("/api/admin", { action })) ?? "Done");
      done();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't work");
    } finally {
      setActing(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={
          <span className="flex items-center gap-1.5 text-primary">
            <ShieldCheck className="size-3.5" /> Operator
          </span>
        }
        title="Control room"
        description="Assign owners, run the IPO, and open the market. Prices aren't yours to set: they come from what owners build and how each stock trades."
      >
        {featuresConfig.news && (
          <Link href="/news" className={buttonVariants({ variant: "outline" })}>
            <Newspaper data-icon="inline-start" /> Post news
          </Link>
        )}
      </PageHeader>

      {live ? (
        <Card className={cn(data.game.open ? "ring-up/30" : "ring-down/30")}>
          <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-2">
              <MarketStatus open={data.game.open} className="w-fit" />
              <p className="max-w-xl text-sm text-muted-foreground">
                {data.game.open
                  ? "Players can trade and factories are producing. Closing pauses both; prices keep drifting toward fair value while it's shut."
                  : `Closed${data.game.closedAt ? ` since ${new Date(data.game.closedAt).toLocaleString()}` : ""}. No trading, and production is paused. Construction timers resume where they left off.`}
              </p>
            </div>
            <Button
              size="lg"
              onClick={() => sessionAction(data.game.open ? "close" : "open")}
              disabled={acting}
              className={cn(
                data.game.open ? "bg-down text-background hover:bg-down/90" : "bg-up text-background hover:bg-up/90"
              )}
            >
              {data.game.open ? <Pause data-icon="inline-start" /> : <Play data-icon="inline-start" />}
              {acting ? "…" : data.game.open ? "Close the market" : "Open the market"}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="ring-ipo/35">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Rocket className="size-4 text-ipo" /> The IPO is open
            </CardTitle>
            <CardDescription>
              Players are reserving shares. Launching lists every company at once and opens trading for everyone.
              It can&apos;t be undone.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <div>
                <div className="eyebrow">Raised</div>
                <div className="num text-xl font-bold">{money(raised)}</div>
              </div>
              <div>
                <div className="eyebrow">Companies ready</div>
                <div className="num text-xl font-bold">
                  {data.companies.length - empty.length} / {data.companies.length}
                </div>
              </div>
              <div>
                <div className="eyebrow">Without owners</div>
                <div className="num text-xl font-bold">{unowned.length}</div>
              </div>
            </div>
            {empty.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Every company needs at least one investor before launch. Still empty:{" "}
                <span className="num font-semibold text-foreground">{empty.map((c) => c.symbol).join(", ")}</span>.
              </p>
            )}
            <Button
              size="lg"
              className="w-fit bg-ipo text-background hover:bg-ipo/90"
              disabled={acting || empty.length > 0}
              onClick={() => {
                if (window.confirm("Launch the market? Every company lists now and trading opens for everyone.")) {
                  sessionAction("launch");
                }
              }}
            >
              <Rocket data-icon="inline-start" /> {acting ? "Launching…" : "Launch the market"}
            </Button>
          </CardContent>
        </Card>
      )}

      <Card className="py-0">
        <CardHeader className="pt-5">
          <CardTitle>Companies</CardTitle>
          <CardDescription>
            Click a row to assign owners{live ? ", adjust a treasury, or halt trading" : " and set its IPO offer"}.
          </CardDescription>
        </CardHeader>
        <div className="text-sm">
          <div className={cn(ROW_GRID, "eyebrow border-y")}>
            <span className="px-5 py-2.5">Company</span>
            <span className="hidden px-4 py-2.5 sm:block">Owners</span>
            <span className="px-4 py-2.5 text-right">{live ? "Price" : "Offer"}</span>
            <span className="hidden px-4 py-2.5 text-right md:block">{live ? "Fair" : "Raised"}</span>
            <span className="hidden px-4 py-2.5 text-right md:block">{live ? "Treasury" : "Investors"}</span>
            <span />
          </div>
          {data.companies.map((c) => {
            const open = expanded === c.symbol;
            return (
              <div key={c.symbol} className="border-b last:border-0">
                <button
                  type="button"
                  onClick={() => setExpanded(open ? null : c.symbol)}
                  aria-expanded={open}
                  className={cn(ROW_GRID, "w-full text-left transition-colors hover:bg-muted/40")}
                >
                  <span className="flex min-w-0 items-center gap-3 px-5 py-3">
                    <TickerBadge symbol={c.symbol} tone={c.status === "PRE_IPO" ? "ipo" : "default"} />
                    <span className="truncate font-medium">{c.name}</span>
                    {c.isHalted && <Badge variant="destructive">halted</Badge>}
                  </span>
                  <span className="hidden truncate px-4 py-3 text-muted-foreground sm:block">
                    {c.owners.length === 0
                      ? "None yet"
                      : c.owners.map((o) => o.username ?? o.email.split("@")[0]).join(", ")}
                  </span>
                  <span className="px-4 py-3 text-right">
                    {live ? <LivePrice value={c.price} /> : <span className="num">{money(c.ipoPrice ?? 0)}</span>}
                  </span>
                  <span className="num hidden px-4 py-3 text-right text-muted-foreground md:block">
                    {live ? money(c.fair) : compactMoney(c.ipo.raised)}
                  </span>
                  <span className="num hidden px-4 py-3 text-right md:block">
                    {live ? compactMoney(c.cash) : count(c.ipo.investors)}
                  </span>
                  <span className="flex justify-center">
                    <ChevronDown
                      className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")}
                    />
                  </span>
                </button>
                {open && <CompanyControls company={c} phase={data.game.phase} onDone={done} />}
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
