"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle } from "lucide-react";
import { AS_SELF, ActingAsSelect, useManagedFirms } from "@/components/acting-as-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AC } from "@/lib/autocomplete";
import { count, money, percent } from "@/lib/format";
import { quoteOrder, sharesForBudget, type Side } from "@/lib/market-math";
import { cn } from "@/lib/utils";

/** How far the fill may drift from the quote before the server refuses it. */
const SLIPPAGE = 0.02;

export function OrderTicket({
  symbol,
  price,
  depth,
  maxOrder,
  sellFeePercent,
  ownedShares,
  cash,
  marketOpen,
  halted,
  onFilled,
}: {
  symbol: string;
  price: number;
  depth: number;
  maxOrder: number;
  sellFeePercent: number;
  ownedShares: number;
  cash: number;
  marketOpen: boolean;
  halted: boolean;
  onFilled: () => void;
}) {
  const [side, setSide] = useState<Side>("BUY");
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const firms = useManagedFirms();
  const [actingAs, setActingAs] = useState(AS_SELF);
  const firm = actingAs === AS_SELF ? null : firms.find((f) => f.id === actingAs) ?? null;

  const available = firm ? firm.balance : cash;
  const owned = firm ? firm.holdings.find((h) => h.symbol === symbol)?.shares ?? 0 : ownedShares;
  const shares = Math.max(0, Math.floor(Number(raw) || 0));

  const affordable = Math.min(maxOrder, sharesForBudget(price, available, depth));
  const sellable = Math.min(maxOrder, owned);
  const maxShares = side === "BUY" ? affordable : sellable;

  const quote = useMemo(
    () => (shares > 0 ? quoteOrder(side, price, shares, depth, sellFeePercent) : null),
    [side, price, shares, depth, sellFeePercent]
  );

  const problem = !marketOpen
    ? "The market is closed."
    : halted
      ? `Trading in ${symbol} is halted.`
      : shares > maxOrder
        ? `Orders are capped at ${count(maxOrder)} shares so one trade can't swing the price too far.`
        : side === "BUY" && quote && quote.total > available
          ? `Not enough cash: this costs ${money(quote.total)}.`
          : side === "SELL" && shares > owned
            ? `${firm ? "The firm holds" : "You hold"} ${count(owned)} ${symbol}.`
            : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!quote || problem) return;
    setBusy(true);
    try {
      const guard =
        side === "BUY"
          ? { maxTotal: quote.total * (1 + SLIPPAGE) }
          : { minTotal: quote.total * (1 - SLIPPAGE) };
      const response = await fetch(firm ? `/api/firms/${firm.id}/trade` : "/api/trade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          firm
            ? { assetType: "STOCK", symbol, units: shares, type: side, ...guard }
            : { symbol, shares, type: side, ...guard }
        ),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Order failed");
      const fill = data.fill as { shares: number; averagePrice: number; total: number };
      toast.success(
        `${firm ? `${firm.name}: ` : ""}${side === "BUY" ? "Bought" : "Sold"} ${fill.shares} ${symbol} @ ${money(fill.averagePrice)}`,
        { description: `${side === "BUY" ? "Paid" : "Received"} ${money(fill.total)}` }
      );
      setRaw("");
      onFilled();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Order failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-1 rounded-full border bg-panel p-1">
        {(["BUY", "SELL"] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSide(s)}
            className={cn(
              "rounded-full py-2 text-sm font-semibold transition-colors",
              side === s
                ? s === "BUY"
                  ? "bg-up text-background"
                  : "bg-down text-background"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {s === "BUY" ? "Buy" : "Sell"}
          </button>
        ))}
      </div>

      <ActingAsSelect
        id={`ticket-${symbol}-as`}
        label="Trading as"
        firms={firms}
        value={actingAs}
        onChange={(v) => {
          setActingAs(v);
          setRaw("");
        }}
        selfBalance={cash}
      />

      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between">
          <Label htmlFor={`ticket-${symbol}-shares`}>Shares</Label>
          <span className="num text-xs text-muted-foreground">
            {side === "BUY" ? `${money(available)} cash` : `${count(owned)} held`}
          </span>
        </div>
        <Input
          id={`ticket-${symbol}-shares`}
          inputMode="numeric"
          placeholder="0"
          value={raw}
          onChange={(e) => setRaw(e.target.value.replace(/[^\d]/g, ""))}
          autoComplete={AC.off}
          className="num h-11 text-lg"
        />
        <div className="grid grid-cols-4 gap-1">
          {[
            { label: "1", value: 1 },
            { label: "10", value: 10 },
            { label: "Half", value: Math.floor(maxShares / 2) },
            { label: "Max", value: maxShares },
          ].map((preset) => (
            <Button
              key={preset.label}
              type="button"
              variant="outline"
              size="sm"
              disabled={preset.value <= 0}
              onClick={() => setRaw(String(preset.value))}
            >
              {preset.label}
            </Button>
          ))}
        </div>
      </div>

      <dl className="num flex flex-col gap-1.5 rounded-lg border bg-panel p-3 text-sm">
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Market price</dt>
          <dd>{money(price)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Avg fill</dt>
          <dd>{quote ? money(quote.averagePrice) : "—"}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Price after</dt>
          <dd className={cn(quote && (side === "BUY" ? "text-up" : "text-down"))}>
            {quote ? `${money(quote.priceAfter)} (${percent(quote.impactPercent)})` : "—"}
          </dd>
        </div>
        {side === "SELL" && sellFeePercent > 0 && (
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Fee ({sellFeePercent}%)</dt>
            <dd>{quote ? money(-quote.fee) : "—"}</dd>
          </div>
        )}
        <div className="mt-1 flex justify-between border-t pt-2 text-base font-semibold">
          <dt>{side === "BUY" ? "You pay" : "You receive"}</dt>
          <dd>{quote ? money(quote.total) : "—"}</dd>
        </div>
      </dl>

      {problem && shares > 0 && (
        <p className="flex items-start gap-2 text-xs text-down">
          <AlertTriangle className="mt-px size-3.5 shrink-0" />
          {problem}
        </p>
      )}
      {!problem && quote && Math.abs(quote.impactPercent) > 5 && (
        <p className="flex items-start gap-2 text-xs text-ipo">
          <AlertTriangle className="mt-px size-3.5 shrink-0" />
          Big order: it moves the price {percent(Math.abs(quote.impactPercent), { sign: false })}, and you pay the average along the way.
        </p>
      )}

      <Button
        type="submit"
        size="lg"
        disabled={busy || !quote || !!problem}
        className={cn(
          "h-11 text-base font-semibold",
          side === "BUY" ? "bg-up text-background hover:bg-up/90" : "bg-down text-background hover:bg-down/90"
        )}
      >
        {busy ? "Sending…" : `${side === "BUY" ? "Buy" : "Sell"} ${shares > 0 ? count(shares) : ""} ${symbol}`}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        Market order. Your trade moves the price; it drifts back toward fair value over time.
      </p>
    </form>
  );
}
