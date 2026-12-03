import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth-utils";
import { assertFeatures } from "@/lib/config";
import { apiError } from "@/lib/api";
import { isOperator } from "@/lib/corp-server";
import { getGameState } from "@/lib/market";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Every open IPO book, how full it is, and the caller's own subscriptions. */
export async function GET() {
  try {
    assertFeatures("ipo");
    const user = await getCurrentUser();

    const [open, recent, game] = await Promise.all([
      prisma.company.findMany({
        where: { status: "PRE_IPO" },
        include: {
          ceo: { select: { username: true } },
          subscriptions: { select: { userId: true, shares: true, amount: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.company.findMany({
        where: { status: "LISTED", listedAt: { not: null }, ipoPrice: { not: null } },
        select: { symbol: true, name: true, ipoPrice: true, listedAt: true, sharesOutstanding: true },
        orderBy: { listedAt: "desc" },
        take: 6,
      }),
      getGameState(),
    ]);

    return NextResponse.json({
      open: game.marketOpen,
      cash: user?.balance ?? null,
      books: open.map((c) => {
        const shares = c.subscriptions.reduce((sum, s) => sum + s.shares, 0);
        const raised = c.subscriptions.reduce((sum, s) => sum + s.amount, 0);
        const mine = user ? c.subscriptions.find((s) => s.userId === user.id) : undefined;
        return {
          symbol: c.symbol,
          name: c.name,
          description: c.description,
          sector: c.sector,
          ceo: c.ceo?.username ?? null,
          isMine: !!user && c.ceoId === user.id,
          canManage: !!user && (c.ceoId === user.id || isOperator(user)),
          createdAt: c.createdAt,
          price: c.ipoPrice ?? 0,
          maxShares: c.ipoMaxShares,
          minRaise: c.ipoMinRaise,
          shares,
          raised,
          investors: c.subscriptions.length,
          mine: mine ? { shares: mine.shares, amount: mine.amount } : null,
        };
      }),
      recent: recent.map((c) => ({
        symbol: c.symbol,
        name: c.name,
        ipoPrice: c.ipoPrice,
        listedAt: c.listedAt,
        raised: (c.ipoPrice ?? 0) * c.sharesOutstanding,
      })),
    });
  } catch (error) {
    return apiError(error, "IPO list error");
  }
}
