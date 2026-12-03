import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth-utils";
import { assertFeatures } from "@/lib/config";
import { apiError } from "@/lib/api";
import {
  FACTORY_CATALOG,
  FACTORY_KINDS,
  MAX_FACTORY_LEVEL,
  buildCost,
  buildImpactPerShare,
  buildMinutes,
  fundamentals,
  profitRateAt,
  specFor,
  upgradeCost,
} from "@/lib/corp";
import {
  buildFactory,
  companyForManager,
  demolishFactory,
  ownerNamesByCompany,
  payDividend,
  publishPressRelease,
} from "@/lib/corp-server";
import {
  accruedCash,
  corpTuning,
  fairValue,
  getGameState,
  livePrice,
} from "@/lib/market";
import { invalidateMarketFeed } from "@/lib/market-feed";
import { upgradeFactory } from "@/lib/corp-server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** The owners' view of their company. */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ symbol: string }> }
) {
  try {
    assertFeatures("corporate");
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    const symbol = (await params).symbol.toUpperCase();
    await companyForManager(user, symbol);

    const company = await prisma.company.findUniqueOrThrow({
      where: { symbol },
      include: {
        factories: { orderBy: { createdAt: "asc" } },
        owners: { select: { email: true } },
        ledger: { orderBy: { createdAt: "desc" }, take: 30 },
        pressReleases: { orderBy: { createdAt: "desc" }, take: 10 },
        subscriptions: { select: { shares: true, amount: true } },
      },
    });

    const now = new Date();
    const nowMs = now.getTime();
    const game = await getGameState();
    const tuning = corpTuning();
    const fair = fairValue(company, game, now, tuning);
    const price = livePrice(company, fair, now);
    const { cash } = accruedCash(company, game, now, tuning);
    const f = fundamentals(cash, company.factories, company.sharesOutstanding, tuning);
    const liveRate = profitRateAt(company.factories, nowMs, tuning);

    const [holders, firmHolders, ownerNames] = await Promise.all([
      prisma.holding.findMany({
        where: { companyId: company.id, shares: { gt: 0 } },
        include: { user: { select: { username: true } } },
        orderBy: { shares: "desc" },
      }),
      prisma.firmHolding.findMany({
        where: { companyId: company.id, shares: { gt: 0 } },
        include: { firm: { select: { name: true } } },
        orderBy: { shares: "desc" },
      }),
      ownerNamesByCompany([company.id]),
    ]);
    const heldShares =
      holders.reduce((s, h) => s + h.shares, 0) + firmHolders.reduce((s, h) => s + h.shares, 0);

    const counts = new Map<string, number>();
    for (const factory of company.factories) {
      counts.set(factory.type, (counts.get(factory.type) ?? 0) + 1);
    }

    return NextResponse.json({
      at: nowMs,
      open: game.marketOpen,
      phase: game.phase,
      company: {
        symbol: company.symbol,
        name: company.name,
        description: company.description,
        sector: company.sector,
        status: company.status,
        owners: ownerNames.get(company.id) ?? [],
        invitedOwners: company.owners.length,
        listedAt: company.listedAt,
        ipoPrice: company.ipoPrice,
        ipoMaxShares: company.ipoMaxShares,
        ipoRaised: company.subscriptions.reduce((s, x) => s + x.amount, 0),
        ipoShares: company.subscriptions.reduce((s, x) => s + x.shares, 0),
        ipoInvestors: company.subscriptions.length,
      },
      market: {
        price,
        fair,
        sharesOutstanding: company.sharesOutstanding,
        marketCap: price * company.sharesOutstanding,
      },
      treasury: {
        cash,
        profitPerHourNow: liveRate,
        profitPerHourCommitted: f.profitPerHour,
        salvage: f.salvage,
        earningsValue: f.earningsValue,
        equity: f.equity,
        bookPerShare: f.perShare,
        lifetimeRevenue: company.lifetimeRevenue + (cash - company.cash),
        heldShares,
        earningsMultipleHours: tuning.earningsMultipleHours,
        profitMultiplier: tuning.profitMultiplier,
      },
      factories: company.factories.map((factory) => {
        const spec = specFor(factory.type);
        const readyAt = factory.readyAt.getTime();
        return {
          id: factory.id,
          type: factory.type,
          name: spec?.name ?? factory.type,
          level: factory.level,
          invested: factory.invested,
          readyAt,
          building: readyAt > nowMs,
          profitPerHour: (spec?.profitPerHour ?? 0) * factory.level * tuning.profitMultiplier,
          upgradeCost: factory.level < MAX_FACTORY_LEVEL ? upgradeCost(factory.type, factory.level) : null,
          salvage: factory.invested * (tuning.salvagePercent / 100),
        };
      }),
      catalog: FACTORY_KINDS.map((kind) => {
        const spec = FACTORY_CATALOG[kind];
        const owned = counts.get(kind) ?? 0;
        const cost = buildCost(kind, owned);
        return {
          kind,
          name: spec.name,
          owned,
          cost,
          buildMinutes: buildMinutes(kind, tuning),
          profitPerHour: spec.profitPerHour * tuning.profitMultiplier,
          impactPerShare:
            company.sharesOutstanding > 0
              ? buildImpactPerShare(kind, cost, company.factories, company.sharesOutstanding, tuning)
              : 0,
        };
      }),
      maxLevel: MAX_FACTORY_LEVEL,
      shareholders: [
        ...holders.map((h) => ({ name: h.user.username, kind: "player", shares: h.shares })),
        ...firmHolders.map((h) => ({ name: h.firm.name, kind: "firm", shares: h.shares })),
      ]
        .sort((a, b) => b.shares - a.shares)
        .slice(0, 12),
      ledger: company.ledger.map((entry) => ({
        id: entry.id,
        kind: entry.kind,
        amount: entry.amount,
        note: entry.note,
        createdAt: entry.createdAt,
      })),
      press: company.pressReleases.map((p) => ({
        id: p.id,
        title: p.title,
        body: p.body,
        createdAt: p.createdAt,
      })),
    });
  } catch (error) {
    return apiError(error, "Corporate dashboard error");
  }
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("build"), kind: z.string() }),
  z.object({ action: z.literal("upgrade"), factoryId: z.string() }),
  z.object({ action: z.literal("demolish"), factoryId: z.string() }),
  z.object({ action: z.literal("dividend"), perShare: z.number().positive() }),
  z.object({
    action: z.literal("press"),
    title: z.string(),
    body: z.string(),
  }),
]);

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ symbol: string }> }
) {
  try {
    assertFeatures("corporate");
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    if (user.isBanned) {
      return NextResponse.json({ error: "Your account is banned" }, { status: 403 });
    }
    const symbol = (await params).symbol.toUpperCase();
    const input = actionSchema.parse(await request.json());

    let message: string;
    switch (input.action) {
      case "build": {
        const result = await buildFactory(user, symbol, input.kind);
        message = `Construction started: $${result.cost.toLocaleString()} spent`;
        break;
      }
      case "upgrade": {
        const result = await upgradeFactory(user, symbol, input.factoryId);
        message = `Upgraded for $${result.cost.toLocaleString()}`;
        break;
      }
      case "demolish": {
        const result = await demolishFactory(user, symbol, input.factoryId);
        message = `Sold off for $${result.salvage.toFixed(2)}`;
        break;
      }
      case "dividend": {
        const result = await payDividend(user, symbol, input.perShare);
        message = `Paid $${result.total.toFixed(2)} to ${result.holders} shareholder${result.holders === 1 ? "" : "s"}`;
        break;
      }
      case "press": {
        await publishPressRelease(user, symbol, input.title, input.body);
        message = "Press release published";
        break;
      }
    }

    invalidateMarketFeed();
    return NextResponse.json({ success: true, message });
  } catch (error) {
    return apiError(error, "Corporate action error");
  }
}
