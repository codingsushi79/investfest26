import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { requireOperator } from "@/lib/admin";
import { normaliseEmail } from "@/lib/corp-server";
import { money } from "@/lib/format";
import { launchMarket } from "@/lib/ipo";
import { loadMarket, setMarketOpen } from "@/lib/market";
import { invalidateMarketFeed } from "@/lib/market-feed";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** The operator console: game phase, every company, and who owns each one. */
export async function GET() {
  try {
    const auth = await requireOperator();
    if (auth.response) return auth.response;

    const [{ companies, game }, owners, books] = await Promise.all([
      loadMarket(),
      prisma.companyOwner.findMany({ orderBy: { createdAt: "asc" } }),
      prisma.ipoSubscription.groupBy({
        by: ["companyId"],
        _sum: { amount: true, shares: true },
        _count: { _all: true },
      }),
    ]);
    const signedUp = await prisma.user.findMany({
      where: { email: { in: owners.map((o) => o.email), mode: "insensitive" } },
      select: { email: true, username: true },
    });
    const usernameByEmail = new Map(
      signedUp.map((u) => [normaliseEmail(u.email ?? ""), u.username])
    );
    const bookBy = new Map(books.map((b) => [b.companyId, b]));

    return NextResponse.json({
      game: {
        phase: game.phase,
        open: game.marketOpen,
        closedAt: game.closedAt,
        launchedAt: game.launchedAt ?? null,
      },
      companies: companies.map((c) => {
        const book = bookBy.get(c.id);
        return {
          symbol: c.symbol,
          name: c.name,
          status: c.status,
          isHalted: c.isHalted,
          price: c.price,
          fair: c.fair,
          cash: c.cash,
          profitPerHour: c.profitPerHour,
          sharesOutstanding: c.sharesOutstanding,
          ipoPrice: c.ipoPrice,
          ipoMaxShares: c.ipoMaxShares,
          ipo: {
            raised: book?._sum.amount ?? 0,
            shares: book?._sum.shares ?? 0,
            investors: book?._count._all ?? 0,
          },
          owners: owners
            .filter((o) => o.companyId === c.id)
            .map((o) => ({ email: o.email, username: usernameByEmail.get(o.email) ?? null })),
        };
      }),
    });
  } catch (error) {
    return apiError(error, "Admin state error");
  }
}

const actionSchema = z.object({ action: z.enum(["open", "close", "launch"]) });

/** Launch the market out of the IPO, or open and close it afterwards. */
export async function POST(request: NextRequest) {
  try {
    const auth = await requireOperator();
    if (auth.response) return auth.response;
    const { action } = actionSchema.parse(await request.json());

    if (action === "launch") {
      const result = await launchMarket(auth.user.id);
      invalidateMarketFeed();
      const raised = result.companies.reduce((sum, c) => sum + c.raised, 0);
      return NextResponse.json({
        success: true,
        message: `The market is live: ${result.companies.length} companies listed, ${money(raised)} raised in total`,
      });
    }

    const state = await setMarketOpen(action === "open");
    invalidateMarketFeed();
    return NextResponse.json({
      success: true,
      message: state.marketOpen ? "Market is open" : "Market is closed",
    });
  } catch (error) {
    return apiError(error, "Admin session error");
  }
}
