"use client";

import Link from "next/link";
import { ArrowRight, Factory, Rocket } from "lucide-react";
import { FoundCompanyForm, type FoundLimits } from "@/components/found-company-form";
import { LivePrice, TickerBadge } from "@/components/market/figures";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { compactMoney, money } from "@/lib/format";
import { useLive } from "@/lib/live";

type CorpList = {
  isOperator: boolean;
  canFound: boolean;
  limits: FoundLimits & { maxCompanies: number; founded: number };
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
  const { data, loading, refresh } = useLive<CorpList>("/api/corp");

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Corporate"
        title={data?.isOperator ? "Every company" : "Your companies"}
        description="Run a company: spend its treasury on factories, pay dividends, and talk to the market. The share price follows what you build."
      />

      {loading && !data ? (
        <Skeleton className="h-48" />
      ) : (
        <>
          {data && data.companies.length > 0 && (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {data.companies.map((c) => (
                <Link key={c.symbol} href={`/corp/${c.symbol}`} className="group">
                  <Card className="h-full transition-shadow group-hover:ring-primary/40">
                    <CardHeader className="flex flex-row items-start justify-between">
                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center gap-2">
                          <TickerBadge symbol={c.symbol} tone={c.status === "PRE_IPO" ? "ipo" : "default"} />
                          {c.status === "PRE_IPO" && <Badge className="bg-ipo text-background">Pre-IPO</Badge>}
                          {data.isOperator && c.isMine && <Badge variant="outline">CEO</Badge>}
                        </div>
                        <CardTitle>{c.name}</CardTitle>
                      </div>
                      <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                    </CardHeader>
                    <CardContent className="grid grid-cols-3 gap-3 text-sm">
                      <div>
                        <div className="eyebrow">Price</div>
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
          )}

          {data?.canFound ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Rocket className="size-4 text-ipo" /> Found a company
                </CardTitle>
                <CardDescription>
                  You become its CEO and it opens an IPO book. Once investors have subscribed, list it: the money
                  raised is your starting treasury.
                  {!data.isOperator && data.limits.maxCompanies > 0 && (
                    <> You can run {data.limits.maxCompanies} at a time.</>
                  )}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <FoundCompanyForm limits={data.limits} onDone={refresh} />
              </CardContent>
            </Card>
          ) : (
            data &&
            data.companies.length === 0 && (
              <Card>
                <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
                  <Factory className="size-8 text-muted-foreground" />
                  <p className="max-w-md text-sm text-muted-foreground">
                    You don&apos;t run a company, and founding new ones is switched off. The operator can make you CEO of one.
                  </p>
                </CardContent>
              </Card>
            )
          )}
        </>
      )}
    </div>
  );
}
