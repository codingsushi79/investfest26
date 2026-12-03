import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth-utils";
import { assertFeatures } from "@/lib/config";
import { apiError } from "@/lib/api";
import { ownedCompanyId, ownerNamesByCompany } from "@/lib/corp-server";
import { getGameState } from "@/lib/market";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** The game-wide IPO: every company's book and the caller's subscriptions. */
export async function GET() {
  try {
    assertFeatures("ipo");
    const user = await getCurrentUser();

    const [companies, game, mine] = await Promise.all([
      prisma.company.findMany({
        where: { status: "PRE_IPO" },
        include: { subscriptions: { select: { userId: true, shares: true, amount: true } } },
        orderBy: { symbol: "asc" },
      }),
      getGameState(),
      user ? ownedCompanyId(user) : Promise.resolve(null),
    ]);
    const owners = await ownerNamesByCompany(companies.map((c) => c.id));

    return NextResponse.json({
      phase: game.phase,
      launchedAt: game.launchedAt ?? null,
      cash: user?.balance ?? null,
      books: companies.map((c) => {
        const shares = c.subscriptions.reduce((sum, s) => sum + s.shares, 0);
        const raised = c.subscriptions.reduce((sum, s) => sum + s.amount, 0);
        const own = user ? c.subscriptions.find((s) => s.userId === user.id) : undefined;
        return {
          symbol: c.symbol,
          name: c.name,
          description: c.description,
          sector: c.sector,
          owners: owners.get(c.id) ?? [],
          isMine: mine === c.id,
          price: c.ipoPrice ?? 0,
          maxShares: c.ipoMaxShares,
          shares,
          raised,
          investors: c.subscriptions.length,
          mine: own ? { shares: own.shares, amount: own.amount } : null,
        };
      }),
    });
  } catch (error) {
    return apiError(error, "IPO list error");
  }
}
