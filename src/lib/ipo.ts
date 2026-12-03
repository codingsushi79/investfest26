import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { getCorpConfig } from "./config";
import { money } from "./format";
import { MarketError, getGameState, recordOpeningAnchor } from "./market";

/**
 * The game opens with one IPO for every company at once. While it runs,
 * anyone can subscribe to any company at its offer price, with the cash held
 * in escrow, and change their mind freely. When the operator launches the
 * market, every company lists in the same moment: subscribers get their
 * shares, each company starts with exactly what it raised, and trading opens
 * for everyone together.
 */

async function lockBySymbol(tx: Prisma.TransactionClient, symbol: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM "Company" WHERE symbol = ${symbol} FOR UPDATE`;
  if (rows.length === 0) throw new MarketError("Company not found", 404);
  return tx.company.findUniqueOrThrow({ where: { id: rows[0].id } });
}

export async function subscribe(userId: string, symbol: string, shares: number) {
  const count = Math.floor(shares);
  if (!Number.isFinite(count) || count <= 0) {
    throw new MarketError("Shares must be a whole number above zero");
  }

  return prisma.$transaction(async (tx) => {
    const game = await getGameState(tx);
    if (game.phase !== "IPO") throw new MarketError("The IPO is over; buy on the market instead");

    const company = await lockBySymbol(tx, symbol);
    if (company.status !== "PRE_IPO" || !company.ipoPrice) {
      throw new MarketError(`${company.symbol} is not taking IPO subscriptions`);
    }

    if (company.ipoMaxShares) {
      const taken = await tx.ipoSubscription.aggregate({
        where: { companyId: company.id },
        _sum: { shares: true },
      });
      const left = company.ipoMaxShares - (taken._sum.shares ?? 0);
      if (left <= 0) throw new MarketError(`${company.symbol}'s IPO is fully subscribed`);
      if (count > left) throw new MarketError(`Only ${left} ${company.symbol} shares are left in the IPO`);
    }

    const amount = count * company.ipoPrice;
    const debited = await tx.user.updateMany({
      where: { id: userId, balance: { gte: amount } },
      data: { balance: { decrement: amount } },
    });
    if (debited.count === 0) throw new MarketError("Not enough cash");

    return tx.ipoSubscription.upsert({
      where: { companyId_userId: { companyId: company.id, userId } },
      update: { shares: { increment: count }, amount: { increment: amount } },
      create: { companyId: company.id, userId, shares: count, amount },
    });
  });
}

/** Take back some or all of a subscription, any time before launch. */
export async function withdraw(userId: string, symbol: string, shares?: number) {
  return prisma.$transaction(async (tx) => {
    const game = await getGameState(tx);
    if (game.phase !== "IPO") throw new MarketError("The IPO is over; sell on the market instead");

    const company = await lockBySymbol(tx, symbol);
    const sub = await tx.ipoSubscription.findUnique({
      where: { companyId_userId: { companyId: company.id, userId } },
    });
    if (!sub) throw new MarketError("You have no subscription here");

    const count = shares === undefined ? sub.shares : Math.floor(shares);
    if (count <= 0 || count > sub.shares) {
      throw new MarketError(`You can withdraw between 1 and ${sub.shares} shares`);
    }

    const refund = (sub.amount / sub.shares) * count;
    if (count === sub.shares) {
      await tx.ipoSubscription.delete({ where: { id: sub.id } });
    } else {
      await tx.ipoSubscription.update({
        where: { id: sub.id },
        data: { shares: { decrement: count }, amount: { decrement: refund } },
      });
    }
    await tx.user.update({ where: { id: userId }, data: { balance: { increment: refund } } });
    return { refund, shares: count };
  });
}

/** The operator sets a company's offer price and share cap while its book is empty. */
export async function setOffer(symbol: string, price: number, maxShares: number | null) {
  const config = getCorpConfig();
  if (!Number.isFinite(price) || price < config.minIpoPrice || price > config.maxIpoPrice) {
    throw new MarketError(
      `Offer price must be between ${money(config.minIpoPrice)} and ${money(config.maxIpoPrice)}`
    );
  }
  if (maxShares !== null && (!Number.isInteger(maxShares) || maxShares < 1)) {
    throw new MarketError("Share cap must be a whole number of at least 1");
  }

  return prisma.$transaction(async (tx) => {
    const game = await getGameState(tx);
    if (game.phase !== "IPO") throw new MarketError("Offers can only change before launch");
    const company = await lockBySymbol(tx, symbol);
    const subs = await tx.ipoSubscription.aggregate({
      where: { companyId: company.id },
      _sum: { shares: true },
      _count: { _all: true },
    });
    if (price !== company.ipoPrice && subs._count._all > 0) {
      throw new MarketError("People have already subscribed at the current price");
    }
    if (maxShares !== null && maxShares < (subs._sum.shares ?? 0)) {
      throw new MarketError(`${subs._sum.shares} shares are already subscribed`);
    }
    return tx.company.update({
      where: { id: company.id },
      data: { ipoPrice: price, basePrice: price, ipoMaxShares: maxShares },
    });
  });
}

export type LaunchResult = {
  companies: Array<{ symbol: string; raised: number; shares: number; investors: number }>;
};

/**
 * Close the IPO and list every company at once. Refused while any company
 * has nobody in its book: a company with no shareholders has no share price.
 */
export async function launchMarket(actorId: string): Promise<LaunchResult> {
  return prisma.$transaction(
    async (tx) => {
      const game = await getGameState(tx);
      if (game.phase !== "IPO") throw new MarketError("The market has already launched");

      await tx.$queryRaw`SELECT id FROM "Company" WHERE status = 'PRE_IPO' FOR UPDATE`;
      const companies = await tx.company.findMany({
        where: { status: "PRE_IPO" },
        include: { subscriptions: true },
        orderBy: { symbol: "asc" },
      });
      if (companies.length === 0) throw new MarketError("There are no companies to list");

      const empty = companies.filter((c) => c.subscriptions.length === 0).map((c) => c.symbol);
      if (empty.length > 0) {
        throw new MarketError(
          `Nobody has subscribed to ${empty.join(", ")} yet. Every company needs at least one investor to list.`
        );
      }

      const now = new Date();
      const result: LaunchResult = { companies: [] };

      for (const company of companies) {
        const subs = company.subscriptions;
        const shares = subs.reduce((sum, s) => sum + s.shares, 0);
        const raised = subs.reduce((sum, s) => sum + s.amount, 0);
        const price = raised / shares;

        for (const sub of subs) {
          await tx.holding.upsert({
            where: { userId_companyId: { userId: sub.userId, companyId: company.id } },
            update: { shares: { increment: sub.shares } },
            create: { userId: sub.userId, companyId: company.id, shares: sub.shares },
          });
          await tx.transaction.create({
            data: {
              userId: sub.userId,
              companyId: company.id,
              type: "BUY",
              shares: sub.shares,
              price: sub.amount / sub.shares,
            },
          });
        }

        await tx.company.update({
          where: { id: company.id },
          data: {
            status: "LISTED",
            listedAt: now,
            cash: raised,
            sharesOutstanding: shares,
            basePrice: price,
            priceAnchorAt: now,
            lastAccruedAt: now,
          },
        });
        await tx.companyLedger.create({
          data: {
            companyId: company.id,
            kind: "IPO",
            amount: raised,
            note: `${shares} shares to ${subs.length} investor${subs.length === 1 ? "" : "s"} at ${money(price)}`,
            actorId,
          },
        });
        await recordOpeningAnchor(tx, company.id, price, "IPO", "Listed", raised);
        result.companies.push({ symbol: company.symbol, raised, shares, investors: subs.length });
      }

      await tx.ipoSubscription.deleteMany({});
      await tx.gameState.update({
        where: { id: "game" },
        data: { phase: "LIVE", launchedAt: now, marketOpen: true, closedAt: null },
      });

      return result;
    },
    { timeout: 60_000 }
  );
}
