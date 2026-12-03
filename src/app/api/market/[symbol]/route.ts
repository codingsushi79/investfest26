import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth-utils";
import { getMarketConfig, getTradingConfig } from "@/lib/config";
import { fundamentals } from "@/lib/corp";
import {
  accruedCash,
  corpTuning,
  depthFor,
  fairValue,
  getGameState,
  getSeries,
  livePrice,
  type Range,
} from "@/lib/market";
import { maxOrderShares, percentChange } from "@/lib/market-math";
import { ownerNamesByCompany } from "@/lib/corp-server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const RANGES: Range[] = ["1H", "1D", "1W", "ALL"];

/** Everything the stock page needs: live quote, chart, tape, and your position. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ symbol: string }> }
) {
  try {
    const { symbol } = await params;
    const rangeParam = (request.nextUrl.searchParams.get("range") ?? "1D").toUpperCase();
    const range = (RANGES as string[]).includes(rangeParam) ? (rangeParam as Range) : "1D";

    const company = await prisma.company.findUnique({
      where: { symbol: symbol.toUpperCase() },
      include: {
        factories: true,
        pressReleases: { orderBy: { createdAt: "desc" }, take: 5 },
      },
    });
    if (!company) {
      return NextResponse.json({ error: "Company not found" }, { status: 404 });
    }

    const now = new Date();
    const user = await getCurrentUser();
    const game = await getGameState();
    const tuning = corpTuning();
    const fair = fairValue(company, game, now, tuning);
    const price = livePrice(company, fair, now);
    const { cash } = accruedCash(company, game, now, tuning);
    const f = fundamentals(cash, company.factories, company.sharesOutstanding, tuning);
    const depth = depthFor(company);
    const { maxOrderMovePercent } = getMarketConfig();

    const [series, tape, holders, position, subscription, owners] = await Promise.all([
      company.status === "LISTED"
        ? getSeries(company, range, 120, price, now)
        : Promise.resolve([]),
      prisma.marketEvent.findMany({
        where: { companyId: company.id, kind: { in: ["BUY", "SELL"] } },
        orderBy: { at: "desc" },
        take: 25,
      }),
      prisma.holding.aggregate({
        where: { companyId: company.id, shares: { gt: 0 } },
        _count: { _all: true },
        _sum: { shares: true },
      }),
      user
        ? prisma.holding.findUnique({
            where: { userId_companyId: { userId: user.id, companyId: company.id } },
          })
        : Promise.resolve(null),
      user
        ? prisma.ipoSubscription.findUnique({
            where: { companyId_userId: { companyId: company.id, userId: user.id } },
          })
        : Promise.resolve(null),
      ownerNamesByCompany([company.id]),
    ]);

    // Name the traders on the tape; firms trade under the firm's name.
    const [traders, firms] = await Promise.all([
      prisma.user.findMany({
        where: { id: { in: tape.map((t) => t.userId).filter((id): id is string => !!id) } },
        select: { id: true, username: true },
      }),
      prisma.firm.findMany({
        where: { id: { in: tape.map((t) => t.firmId).filter((id): id is string => !!id) } },
        select: { id: true, name: true },
      }),
    ]);
    const traderName = new Map(traders.map((u) => [u.id, u.username]));
    const firmName = new Map(firms.map((x) => [x.id, x.name]));

    const first = series[0]?.price ?? price;

    return NextResponse.json({
      at: now.getTime(),
      open: game.marketOpen,
      range,
      company: {
        id: company.id,
        symbol: company.symbol,
        name: company.name,
        description: company.description,
        sector: company.sector,
        status: company.status,
        isHalted: company.isHalted,
        owners: owners.get(company.id) ?? [],
        listedAt: company.listedAt,
        ipoPrice: company.ipoPrice,
      },
      quote: {
        price,
        fair,
        change: percentChange(first, price),
        depth,
        maxOrder: maxOrderShares(depth, maxOrderMovePercent),
        sellFeePercent: 100 - getTradingConfig().sellToMarketPercentage,
        sharesOutstanding: company.sharesOutstanding,
        marketCap: price * company.sharesOutstanding,
      },
      fundamentals: {
        cash: f.cash,
        salvage: f.salvage,
        profitPerHour: f.profitPerHour,
        earningsValue: f.earningsValue,
        bookPerShare: f.perShare,
        factories: company.factories.length,
        lifetimeRevenue: company.lifetimeRevenue,
      },
      series,
      tape: tape.map((t) => ({
        id: t.id,
        at: t.at,
        side: t.kind,
        shares: t.shares,
        price: t.fillPrice ?? t.priceAfter,
        who: t.firmId ? firmName.get(t.firmId) ?? "A firm" : traderName.get(t.userId ?? "") ?? "Someone",
      })),
      holders: holders._count._all,
      press: company.pressReleases.map((p) => ({
        id: p.id,
        title: p.title,
        body: p.body,
        createdAt: p.createdAt,
      })),
      position: user
        ? {
            shares: position?.shares ?? 0,
            cash: user.balance,
            ipoShares: subscription?.shares ?? 0,
            ipoAmount: subscription?.amount ?? 0,
          }
        : null,
    });
  } catch (error) {
    console.error("Market detail error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
