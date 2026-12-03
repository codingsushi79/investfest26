"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ChevronDown, Lock, Newspaper, Pause, Play, Plus, ShieldCheck } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { LivePrice, TickerBadge } from "@/components/market/figures";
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
import { featuresConfig } from "@/lib/config";
import { compactMoney, money } from "@/lib/format";
import { useLive, useLiveRefresh } from "@/lib/live";
import { cn } from "@/lib/utils";

type AdminCompany = {
  symbol: string;
  name: string;
  status: string;
  isHalted: boolean;
  ceo: string | null;
  price: number;
  fair: number;
  cash: number;
  profitPerHour: number;
  sharesOutstanding: number;
  ipoPrice: number | null;
};

/** Same columns for the header and every row. */
const ROW_GRID =
  "grid grid-cols-[minmax(0,1fr)_6rem_6.5rem_2.5rem] items-center sm:grid-cols-[minmax(0,1fr)_8rem_6.5rem_6.5rem_2.5rem] md:grid-cols-[minmax(0,1fr)_8rem_6.5rem_6.5rem_7rem_6.5rem_2.5rem]";

type AdminState = {
  market: { open: boolean; closedAt: string | null };
  users: string[];
  companies: AdminCompany[];
};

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
  users,
  onDone,
}: {
  company: AdminCompany;
  users: string[];
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [grant, setGrant] = useState("");
  const [ceo, setCeo] = useState(company.ceo ?? "");
  const url = `/api/admin/companies/${company.symbol}`;
  const listed = company.status === "LISTED";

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
        <div className="eyebrow">Treasury</div>
        <p className="text-xs text-muted-foreground">
          <span className="num">{money(company.cash)}</span> ·{" "}
          <span className="num">{money(company.profitPerHour)}/hr</span>. A grant or fine changes fair value
          per share by the amount over {company.sharesOutstanding.toLocaleString()} shares.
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
            size="sm"
            variant="outline"
            className="h-8"
            disabled={busy || !listed || !Number(grant)}
            onClick={() => run({ action: "grant", amount: Number(grant) }, () => setGrant(""))}
          >
            Apply
          </Button>
        </div>
        <Link href={`/corp/${company.symbol}`} className="text-xs text-primary hover:underline">
          Open its CEO dashboard →
        </Link>
      </div>

      <div className="flex flex-col gap-3">
        <div className="eyebrow">CEO &amp; trading</div>
        <div className="flex gap-2">
          <Input
            list="admin-usernames"
            placeholder="No CEO"
            value={ceo}
            onChange={(e) => setCeo(e.target.value)}
            autoComplete={AC.off}
          />
          <Button
            size="sm"
            variant="outline"
            className="h-8"
            disabled={busy || ceo === (company.ceo ?? "")}
            onClick={() => run({ action: "ceo", username: ceo.trim() || null })}
          >
            Save
          </Button>
        </div>
        {users.length > 0 && (
          <datalist id="admin-usernames">
            {users.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        )}
        <Button
          size="sm"
          variant={company.isHalted ? "default" : "destructive"}
          disabled={busy || !listed}
          onClick={() => run({ action: company.isHalted ? "resume" : "halt" })}
        >
          {company.isHalted ? <Play data-icon="inline-start" /> : <Pause data-icon="inline-start" />}
          {company.isHalted ? "Resume trading" : `Halt ${company.symbol}`}
        </Button>
      </div>
    </div>
  );
}

function CreateCompany({ users, onDone }: { users: string[]; onDone: () => void }) {
  const [mode, setMode] = useState<"ipo" | "direct">("ipo");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    symbol: "",
    name: "",
    sector: "",
    description: "",
    ceo: "",
    price: "10",
    shares: "1000",
    ipoMaxShares: "",
    ipoMinRaise: "",
  });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await send("/api/admin/companies", {
        mode,
        symbol: form.symbol,
        name: form.name,
        sector: form.sector || undefined,
        description: form.description || undefined,
        ceo: form.ceo.trim() || null,
        ...(mode === "ipo"
          ? {
              ipoPrice: Number(form.price),
              ipoMaxShares: form.ipoMaxShares ? Number(form.ipoMaxShares) : null,
              ipoMinRaise: form.ipoMinRaise ? Number(form.ipoMinRaise) : null,
            }
          : { price: Number(form.price), shares: Number(form.shares) }),
      });
      toast.success(mode === "ipo" ? `${form.symbol} IPO book opened` : `${form.symbol} is trading`);
      setForm((f) => ({ ...f, symbol: "", name: "", description: "", sector: "" }));
      onDone();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't work");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid w-fit grid-cols-2 gap-1 rounded-full border bg-panel p-1">
        {(["ipo", "direct"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={cn(
              "rounded-full px-4 py-1.5 text-sm font-medium transition-colors",
              mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {m === "ipo" ? "Open an IPO" : "List directly"}
          </button>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="new-name">Name</Label>
          <Input id="new-name" value={form.name} onChange={set("name")} required autoComplete={AC.off} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="new-symbol">Ticker</Label>
          <Input
            id="new-symbol"
            value={form.symbol}
            onChange={(e) => setForm((f) => ({ ...f, symbol: e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 5) }))}
            className="num"
            required
            autoComplete={AC.off}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="new-sector">Sector</Label>
          <Input id="new-sector" value={form.sector} onChange={set("sector")} autoComplete={AC.off} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="new-ceo">CEO (username)</Label>
          <Input id="new-ceo" list="admin-usernames-create" value={form.ceo} onChange={set("ceo")} placeholder="None" autoComplete={AC.off} />
          <datalist id="admin-usernames-create">
            {users.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="new-price">{mode === "ipo" ? "Offer price" : "Opening price"}</Label>
          <Input id="new-price" type="number" step="0.01" min="0.01" value={form.price} onChange={set("price")} className="num" required autoComplete={AC.off} />
        </div>
        {mode === "ipo" ? (
          <>
            <div className="flex flex-col gap-2">
              <Label htmlFor="new-cap">Share cap</Label>
              <Input id="new-cap" type="number" min={1} value={form.ipoMaxShares} onChange={set("ipoMaxShares")} placeholder="No cap" className="num" autoComplete={AC.off} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="new-min">Minimum raise</Label>
              <Input id="new-min" type="number" min={0} value={form.ipoMinRaise} onChange={set("ipoMinRaise")} placeholder="None" className="num" autoComplete={AC.off} />
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <Label htmlFor="new-shares">Shares outstanding</Label>
              <Input id="new-shares" type="number" min={1} value={form.shares} onChange={set("shares")} className="num" required autoComplete={AC.off} />
            </div>
            <div className="flex flex-col gap-2">
              <Label>Starting treasury</Label>
              <p className="num flex h-9 items-center text-sm text-muted-foreground">
                {money((Number(form.price) || 0) * (Number(form.shares) || 0))}
              </p>
            </div>
          </>
        )}
        <div className="flex flex-col gap-2 sm:col-span-2 lg:col-span-4">
          <Label htmlFor="new-desc">Description</Label>
          <Textarea id="new-desc" value={form.description} onChange={set("description")} rows={2} />
        </div>
      </div>
      <Button type="submit" disabled={busy} className="w-fit">
        <Plus data-icon="inline-start" /> {mode === "ipo" ? "Open IPO book" : "List company"}
      </Button>
    </form>
  );
}

export default function AdminPage() {
  const { data, error, refresh } = useLive<AdminState>("/api/admin", { intervalMs: 5000 });
  const refreshAll = useLiveRefresh();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);

  const done = () => {
    refresh();
    refreshAll();
  };

  if (error === "HTTP 403" || error === "HTTP 401") {
    return (
      <EmptyState icon={Lock} title="Operator only" description="This console is for whoever runs the game." action={{ href: "/", label: "Back to dashboard" }} />
    );
  }
  if (!data) return <Skeleton className="h-96" />;

  async function toggleMarket() {
    if (!data) return;
    setToggling(true);
    try {
      toast.success((await send("/api/admin", { action: data.market.open ? "close" : "open" })) ?? "Done");
      done();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't work");
    } finally {
      setToggling(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={<span className="flex items-center gap-1.5 text-primary"><ShieldCheck className="size-3.5" /> Operator</span>}
        title="Control room"
        description="Open and close the market and set companies up. Prices aren't yours to set: they come from what each CEO builds and how the stock trades."
      >
        {featuresConfig.news && (
          <Link href="/news" className={buttonVariants({ variant: "outline" })}>
            <Newspaper data-icon="inline-start" /> Post news
          </Link>
        )}
      </PageHeader>

      <Card className={cn(data.market.open ? "ring-up/30" : "ring-down/30")}>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-2">
            <MarketStatus open={data.market.open} className="w-fit" />
            <p className="max-w-xl text-sm text-muted-foreground">
              {data.market.open
                ? "Players can trade, subscribe to IPOs, and factories are producing. Closing freezes all of that; prices keep drifting toward fair value overnight."
                : `Closed${data.market.closedAt ? ` since ${new Date(data.market.closedAt).toLocaleString()}` : ""}. No trading, no IPO subscriptions, and production is paused. Construction timers resume where they left off.`}
            </p>
          </div>
          <Button
            size="lg"
            onClick={toggleMarket}
            disabled={toggling}
            className={cn("h-11 px-5", data.market.open ? "bg-down text-background hover:bg-down/90" : "bg-up text-background hover:bg-up/90")}
          >
            {data.market.open ? <Pause data-icon="inline-start" /> : <Play data-icon="inline-start" />}
            {toggling ? "…" : data.market.open ? "Close the market" : "Open the market"}
          </Button>
        </CardContent>
      </Card>

      <Card className="py-0">
        <CardHeader className="pt-4">
          <CardTitle>Companies</CardTitle>
          <CardDescription>Click a row for treasury, CEO and trading controls.</CardDescription>
        </CardHeader>
        <div className="text-sm">
          <div className={cn(ROW_GRID, "eyebrow border-y")}>
            <span className="px-4 py-2.5">Company</span>
            <span className="px-4 py-2.5">CEO</span>
            <span className="px-4 py-2.5 text-right">Price</span>
            <span className="hidden px-4 py-2.5 text-right sm:block">Fair</span>
            <span className="hidden px-4 py-2.5 text-right md:block">Treasury</span>
            <span className="hidden px-4 py-2.5 text-right md:block">Profit/hr</span>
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
                  <span className="flex min-w-0 items-center gap-3 px-4 py-3">
                    <TickerBadge symbol={c.symbol} tone={c.status === "PRE_IPO" ? "ipo" : "default"} />
                    <span className="truncate font-medium">{c.name}</span>
                    {c.status === "PRE_IPO" && <Badge className="bg-ipo text-background">IPO</Badge>}
                    {c.isHalted && <Badge variant="destructive">halted</Badge>}
                  </span>
                  <span className="truncate px-4 py-3 text-muted-foreground">{c.ceo ?? "—"}</span>
                  <span className="px-4 py-3 text-right">
                    <LivePrice value={c.price} />
                  </span>
                  <span className="num hidden px-4 py-3 text-right text-muted-foreground sm:block">{money(c.fair)}</span>
                  <span className="num hidden px-4 py-3 text-right md:block">{compactMoney(c.cash)}</span>
                  <span className="num hidden px-4 py-3 text-right md:block">{money(c.profitPerHour)}</span>
                  <span className="flex justify-center">
                    <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
                  </span>
                </button>
                {open && <CompanyControls company={c} users={data.users} onDone={done} />}
              </div>
            );
          })}
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Add a company</CardTitle>
          <CardDescription>
            Open an IPO and let players fund it, or list one directly: it starts with a treasury worth its market value.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CreateCompany users={data.users} onDone={done} />
        </CardContent>
      </Card>
    </div>
  );
}
