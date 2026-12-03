import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth-utils";
import { getFeaturesConfig } from "@/lib/config";
import { isOperator, ownedCompanyId } from "@/lib/corp-server";
import { getCryptoBagsByUser } from "@/lib/crypto-data";
import { getFirmStakesByUser } from "@/lib/firm-data";
import { loadMarket } from "@/lib/market";
import { prisma } from "@/lib/prisma";

/**
 * Average cost per share still held, walking the player's fills in order.
 * Sales take shares out at the running average, so it never moves on a sale.
 */
function costBasis(
  transactions: Array<{ companyId: string; type: string; shares: number; price: number }>
) {
  const book = new Map<string, { shares: number; cost: number }>();
  for (const t of transactions) {
    const entry = book.get(t.companyId) ?? { shares: 0, cost: 0 };
    if (t.type === "BUY") {
      entry.shares += t.shares;
      entry.cost += t.shares * t.price;
    } else if (t.type === "SELL" && entry.shares > 0) {
      const avg = entry.cost / entry.shares;
      const sold = Math.min(t.shares, entry.shares);
      entry.shares -= sold;
      entry.cost -= sold * avg;
    }
    book.set(t.companyId, entry);
  }
  return book;
}

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const features = getFeaturesConfig();
    const [market, holdings, transactions, subscriptions, runs, cryptoBags, firmStakes] =
      await Promise.all([
        loadMarket(),
        prisma.holding.findMany({
          where: { userId: user.id, shares: { gt: 0 } },
          include: { company: { select: { symbol: true, name: true } } },
        }),
        prisma.transaction.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: "asc" },
          include: { company: { select: { symbol: true } } },
        }),
        features.ipo
          ? prisma.ipoSubscription.findMany({
              where: { userId: user.id },
              include: { company: { select: { symbol: true, name: true } } },
            })
          : Promise.resolve([]),
        ownedCompanyId(user).then((id) =>
          id
            ? prisma.company.findMany({
                where: { id },
                select: { symbol: true, name: true, status: true },
              })
            : []
        ),
        features.crypto ? getCryptoBagsByUser() : Promise.resolve(new Map()),
        features.firms ? getFirmStakesByUser() : Promise.resolve(new Map()),
      ]);

    const priceById = new Map(market.companies.map((c) => [c.id, c.price]));
    const basis = costBasis(transactions);

    const stockRows = holdings.map((h) => {
      const price = priceById.get(h.companyId) ?? 0;
      const book = basis.get(h.companyId);
      const avgCost = book && book.shares > 0 ? book.cost / book.shares : null;
      return {
        symbol: h.company.symbol,
        name: h.company.name,
        shares: h.shares,
        latestPrice: price,
        value: h.shares * price,
        avgCost,
        gain: avgCost !== null ? (price - avgCost) * h.shares : null,
      };
    });

    const myCrypto = cryptoBags.get(user.id) ?? [];
    const myFirms = firmStakes.get(user.id) ?? [];

    const stockValue = stockRows.reduce((sum, h) => sum + h.value, 0);
    const cryptoValue = myCrypto.reduce((sum: number, b: { value: number }) => sum + b.value, 0);
    const firmValue = myFirms.reduce((sum: number, s: { value: number }) => sum + s.value, 0);
    const ipoValue = subscriptions.reduce((sum, s) => sum + s.amount, 0);
    const invested = stockValue + cryptoValue + firmValue + ipoValue;

    return NextResponse.json({
      user: { id: user.id, username: user.username, balance: user.balance },
      isOperator: isOperator(user),
      market: { open: market.game.marketOpen, phase: market.game.phase },
      runs,
      holdings: stockRows.sort((a, b) => b.value - a.value),
      crypto: myCrypto,
      firmStakes: myFirms,
      ipo: subscriptions.map((s) => ({
        symbol: s.company.symbol,
        name: s.company.name,
        shares: s.shares,
        amount: s.amount,
      })),
      recent: transactions
        .slice(-8)
        .reverse()
        .map((t) => ({
          id: t.id,
          type: t.type,
          symbol: t.company.symbol,
          shares: t.shares,
          price: t.price,
          createdAt: t.createdAt,
        })),
      cash: user.balance,
      stockValue,
      cryptoValue,
      firmValue,
      ipoValue,
      invested,
      // Ranked on the leaderboard by what is invested; net worth adds cash.
      portfolioValue: invested,
      netWorth: invested + user.balance,
    });
  } catch (error) {
    console.error("Dashboard error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
