"use client";

import Link from "next/link";
import { ArrowRight, Building2 } from "lucide-react";
import { LivePrice, TickerBadge } from "@/components/market/figures";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { compactMoney, money } from "@/lib/format";
import { useLive } from "@/lib/live";

type CorpList = {
  isOperator: boolean;
  phase: string;
  hasEmail: boolean;
  companies: Array<{
    symbol: string;
    name: string;
    status: string;
    isMine: boolean;
    price: number;
    fair: number;
    cash: number;
    profitPerHour: number;
    marketCap: number;
  }>;
};

export default function CorpPage() {
  const { data, loading } = useLive<CorpList>("/api/corp");

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Corporate"
        title={data?.isOperator ? "Every company" : "Your company"}
        description="Owners spend their company's treasury on factories, pay dividends, and talk to the market. The share price follows what you build."
      />

      {loading && !data ? (
        <Skeleton className="h-48" />
      ) : data && data.companies.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.companies.map((c) => (
            <Link key={c.symbol} href={`/corp/${c.symbol}`} className="group">
              <Card className="h-full transition-shadow group-hover:ring-primary/40">
                <CardHeader className="flex flex-row items-start justify-between">
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-2">
                      <TickerBadge symbol={c.symbol} tone={c.status === "PRE_IPO" ? "ipo" : "default"} />
                      {c.status === "PRE_IPO" && <Badge className="bg-ipo text-background">In IPO</Badge>}
                      {data.isOperator && c.isMine && <Badge variant="outline">You own it</Badge>}
                    </div>
                    <CardTitle>{c.name}</CardTitle>
                  </div>
                  <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </CardHeader>
                <CardContent className="grid grid-cols-3 gap-3 text-sm">
                  <div>
                    <div className="eyebrow">{c.status === "PRE_IPO" ? "Offer" : "Price"}</div>
                    <LivePrice value={c.price} />
                  </div>
                  <div>
                    <div className="eyebrow">Treasury</div>
                    <span className="num">{compactMoney(c.cash)}</span>
                  </div>
                  <div>
                    <div className="eyebrow">Profit/hr</div>
                    <span className="num">{money(c.profitPerHour)}</span>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      ) : (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Building2 className="size-5" />
            </span>
            <p className="font-semibold">You don&apos;t own a company</p>
            <p className="max-w-md text-sm text-muted-foreground">
              {data?.hasEmail
                ? "Companies are run by owners the operator assigns by email. If you should be running one, ask the operator to add the email on your account."
                : "Companies are run by owners the operator assigns by email, and your account has no email on it. Ask the operator to set you up."}
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
