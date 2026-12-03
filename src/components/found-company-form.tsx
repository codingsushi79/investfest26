"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AC } from "@/lib/autocomplete";
import { money } from "@/lib/format";

export type FoundLimits = {
  defaultIpoPrice: number;
  minIpoPrice: number;
  maxIpoPrice: number;
};

/** Open a new company's IPO book with the founder as CEO. */
export function FoundCompanyForm({ limits, onDone }: { limits: FoundLimits; onDone?: () => void }) {
  const router = useRouter();
  const [form, setForm] = useState({
    symbol: "",
    name: "",
    sector: "",
    description: "",
    ipoPrice: String(limits.defaultIpoPrice),
    ipoMaxShares: "",
    ipoMinRaise: "",
  });
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const response = await fetch("/api/corp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: form.symbol,
          name: form.name,
          sector: form.sector || undefined,
          description: form.description || undefined,
          ipoPrice: Number(form.ipoPrice),
          ipoMaxShares: form.ipoMaxShares ? Number(form.ipoMaxShares) : null,
          ipoMinRaise: form.ipoMinRaise ? Number(form.ipoMinRaise) : null,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Couldn't found the company");
      toast.success(`${data.symbol} is open for IPO subscriptions`);
      onDone?.();
      router.push(`/corp/${data.symbol}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't found the company");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <div className="flex flex-col gap-2">
        <Label htmlFor="found-name">Company name</Label>
        <Input id="found-name" value={form.name} onChange={set("name")} placeholder="Northwind Robotics" required maxLength={60} autoComplete={AC.off} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="found-symbol">Ticker</Label>
        <Input
          id="found-symbol"
          value={form.symbol}
          onChange={(e) => setForm((f) => ({ ...f, symbol: e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 5) }))}
          placeholder="NWR"
          className="num uppercase"
          required
          autoComplete={AC.off}
        />
        <p className="text-xs text-muted-foreground">2 to 5 letters.</p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="found-sector">Sector</Label>
        <Input id="found-sector" value={form.sector} onChange={set("sector")} placeholder="Industrials" maxLength={40} autoComplete={AC.off} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="found-price">Offer price per share</Label>
        <Input
          id="found-price"
          type="number"
          min={limits.minIpoPrice}
          max={limits.maxIpoPrice}
          step="0.01"
          value={form.ipoPrice}
          onChange={set("ipoPrice")}
          className="num"
          required
          autoComplete={AC.off}
        />
        <p className="text-xs text-muted-foreground">
          {money(limits.minIpoPrice)} to {money(limits.maxIpoPrice)}. Investors all pay this.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="found-cap">Most shares to sell (optional)</Label>
        <Input id="found-cap" type="number" min={1} step={1} value={form.ipoMaxShares} onChange={set("ipoMaxShares")} className="num" placeholder="No cap" autoComplete={AC.off} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="found-min">Least it must raise (optional)</Label>
        <Input id="found-min" type="number" min={0} step="0.01" value={form.ipoMinRaise} onChange={set("ipoMinRaise")} className="num" placeholder="No minimum" autoComplete={AC.off} />
      </div>
      <div className="flex flex-col gap-2 sm:col-span-2">
        <Label htmlFor="found-desc">Pitch</Label>
        <Textarea id="found-desc" value={form.description} onChange={set("description")} placeholder="What you'll build and why investors should back you." maxLength={500} rows={3} />
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Founding…" : "Found company & open IPO"}
        </Button>
      </div>
    </form>
  );
}
