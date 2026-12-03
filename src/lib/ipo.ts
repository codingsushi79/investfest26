import { prisma } from "./prisma";
import { getCorpConfig } from "./config";
import {
  MarketError,
  getGameState,
  randomSeed,
  recordOpeningAnchor,
} from "./market";

/**
 * Before a company lists, anyone can subscribe to its IPO at a fixed offer
 * price. The cash is held in escrow. When the company lists, every
 * subscriber gets their shares and the company starts life with exactly what
 * was raised: that is its treasury, its share count, and its opening price.
 */

export const SYMBOL_PATTERN = /^[A-Z]{2,5}$/;

export function normaliseSymbol(raw: string) {
  return raw.trim().toUpperCase().replace(/^\$/, "");
}

export async function subscribe(userId: string, symbol: string, shares: number) {
  const count = Math.floor(shares);
  if (!Number.isFinite(count) || count <= 0) {
    throw new MarketError("Shares must be a whole number above zero");
  }

  return prisma.$transaction(async (tx) => {
    const game = await getGameState(tx);
    if (!game.marketOpen) throw new MarketError("The market is closed");

    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Company" WHERE symbol = ${symbol} FOR UPDATE`;
    if (rows.length === 0) throw new MarketError("Company not found", 404);
    const company = await tx.company.findUniqueOrThrow({ where: { id: rows[0].id } });

    if (company.status !== "PRE_IPO" || !company.ipoPrice) {
      throw new MarketError(`${company.symbol} is not taking IPO subscriptions`);
    }

    if (company.ipoMaxShares) {
      const taken = await tx.ipoSubscription.aggregate({
        where: { companyId: company.id },
        _sum: { shares: true },
      });
      const left = company.ipoMaxShares - (taken._sum.shares ?? 0);
      if (left <= 0) throw new MarketError("This IPO is fully subscribed");
      if (count > left) {
        throw new MarketError(`Only ${left} shares are left in this IPO`);
      }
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

/** Take back some or all of a subscription. Only possible before listing. */
export async function withdraw(userId: string, symbol: string, shares?: number) {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Company" WHERE symbol = ${symbol} FOR UPDATE`;
    if (rows.length === 0) throw new MarketError("Company not found", 404);
    const company = await tx.company.findUniqueOrThrow({ where: { id: rows[0].id } });
    if (company.status !== "PRE_IPO") {
      throw new MarketError("The IPO is over; sell on the market instead");
    }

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
    await tx.user.update({
      where: { id: userId },
      data: { balance: { increment: refund } },
    });
    return { refund, shares: count };
  });
}

/** Close the book, hand out shares, and start trading. */
export async function listCompany(symbol: string, actorId: string) {
  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "Company" WHERE symbol = ${symbol} FOR UPDATE`;
      if (rows.length === 0) throw new MarketError("Company not found", 404);
      const company = await tx.company.findUniqueOrThrow({ where: { id: rows[0].id } });
      if (company.status !== "PRE_IPO" || !company.ipoPrice) {
        throw new MarketError(`${company.symbol} is not in its IPO`);
      }

      const subs = await tx.ipoSubscription.findMany({ where: { companyId: company.id } });
      const shares = subs.reduce((sum, s) => sum + s.shares, 0);
      const raised = subs.reduce((sum, s) => sum + s.amount, 0);

      if (shares === 0) throw new MarketError("Nobody has subscribed yet");
      if (company.ipoMinRaise && raised + 1e-6 < company.ipoMinRaise) {
        throw new MarketError(
          `The IPO has raised $${raised.toFixed(2)} of the $${company.ipoMinRaise.toFixed(2)} it needs`
        );
      }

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
      await tx.ipoSubscription.deleteMany({ where: { companyId: company.id } });

      const now = new Date();
      const price = raised / shares;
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
          note: `${shares} shares to ${subs.length} investor${subs.length === 1 ? "" : "s"} at $${price.toFixed(2)}`,
          actorId,
        },
      });
      await recordOpeningAnchor(tx, company.id, price, "IPO", "Listed", raised);

      return { raised, shares, investors: subs.length, price };
    },
    { timeout: 30_000 }
  );
}

/** Call the IPO off and give everyone their money back. */
export async function cancelIpo(symbol: string) {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Company" WHERE symbol = ${symbol} FOR UPDATE`;
    if (rows.length === 0) throw new MarketError("Company not found", 404);
    const company = await tx.company.findUniqueOrThrow({ where: { id: rows[0].id } });
    if (company.status !== "PRE_IPO") throw new MarketError("Only an open IPO can be cancelled");

    const subs = await tx.ipoSubscription.findMany({ where: { companyId: company.id } });
    for (const sub of subs) {
      await tx.user.update({
        where: { id: sub.userId },
        data: { balance: { increment: sub.amount } },
      });
    }
    await tx.ipoSubscription.deleteMany({ where: { companyId: company.id } });
    await tx.company.update({ where: { id: company.id }, data: { status: "CANCELLED" } });
    return { refunded: subs.reduce((sum, s) => sum + s.amount, 0), investors: subs.length };
  });
}

export type NewCompanyInput = {
  symbol: string;
  name: string;
  description?: string;
  sector?: string;
  ipoPrice?: number;
  ipoMaxShares?: number | null;
  ipoMinRaise?: number | null;
  ceoId?: string | null;
};

/** Open a new company's IPO book. */
export async function createCompany(input: NewCompanyInput) {
  const config = getCorpConfig();
  const symbol = normaliseSymbol(input.symbol);
  if (!SYMBOL_PATTERN.test(symbol)) {
    throw new MarketError("Ticker must be 2 to 5 letters");
  }
  const name = input.name.trim();
  if (name.length < 2 || name.length > 60) {
    throw new MarketError("Name must be 2 to 60 characters");
  }

  const ipoPrice = input.ipoPrice ?? config.defaultIpoPrice;
  if (ipoPrice < config.minIpoPrice || ipoPrice > config.maxIpoPrice) {
    throw new MarketError(
      `Offer price must be between $${config.minIpoPrice} and $${config.maxIpoPrice}`
    );
  }
  if (input.ipoMaxShares != null && input.ipoMaxShares < 1) {
    throw new MarketError("Share cap must be at least 1");
  }
  if (input.ipoMinRaise != null && input.ipoMinRaise < 0) {
    throw new MarketError("Minimum raise cannot be negative");
  }

  const taken = await prisma.company.findFirst({
    where: { OR: [{ symbol }, { name: { equals: name, mode: "insensitive" } }] },
  });
  if (taken) throw new MarketError("That ticker or name is taken");

  return prisma.company.create({
    data: {
      symbol,
      name,
      description: input.description?.trim() || null,
      sector: input.sector?.trim() || null,
      status: "PRE_IPO",
      ceoId: input.ceoId ?? null,
      ipoPrice,
      ipoMaxShares: input.ipoMaxShares ?? null,
      ipoMinRaise: input.ipoMinRaise ?? null,
      basePrice: ipoPrice,
      sharesOutstanding: 0,
      noiseSeed: randomSeed(),
    },
  });
}
