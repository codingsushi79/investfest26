import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { requireOperator } from "@/lib/admin";
import { loadMarket, setMarketOpen } from "@/lib/market";
import { invalidateMarketFeed } from "@/lib/market-feed";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** The operator console: market session, every company, and who could run one. */
export async function GET() {
  try {
    const auth = await requireOperator();
    if (auth.response) return auth.response;

    const [{ companies, game }, users] = await Promise.all([
      loadMarket(),
      prisma.user.findMany({
        select: { id: true, username: true },
        orderBy: { username: "asc" },
      }),
    ]);
    const usernameById = new Map(users.map((u) => [u.id, u.username]));

    return NextResponse.json({
      market: { open: game.marketOpen, closedAt: game.closedAt },
      users: users.map((u) => u.username),
      companies: companies
        .filter((c) => c.status !== "CANCELLED")
        .map((c) => ({
          symbol: c.symbol,
          name: c.name,
          status: c.status,
          isHalted: c.isHalted,
          ceo: c.ceoId ? usernameById.get(c.ceoId) ?? null : null,
          price: c.price,
          fair: c.fair,
          cash: c.cash,
          profitPerHour: c.profitPerHour,
          sharesOutstanding: c.sharesOutstanding,
          ipoPrice: c.ipoPrice,
        })),
    });
  } catch (error) {
    return apiError(error, "Admin state error");
  }
}

const sessionSchema = z.object({ action: z.enum(["open", "close"]) });

/** Open or close the market for everyone. */
export async function POST(request: NextRequest) {
  try {
    const auth = await requireOperator();
    if (auth.response) return auth.response;
    const { action } = sessionSchema.parse(await request.json());
    const state = await setMarketOpen(action === "open");
    invalidateMarketFeed();
    return NextResponse.json({
      success: true,
      open: state.marketOpen,
      message: state.marketOpen ? "Market is open" : "Market is closed",
    });
  } catch (error) {
    return apiError(error, "Admin session error");
  }
}
