import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth-utils";
import { getStockPrices } from "@/lib/market";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const [holdings, prices] = await Promise.all([
      prisma.holding.findMany({
        where: { userId: user.id, shares: { gt: 0 } },
        include: { company: { select: { symbol: true, name: true } } },
      }),
      getStockPrices(),
    ]);

    return NextResponse.json({
      id: user.id,
      username: user.username,
      balance: user.balance,
      holdings: holdings.map((h) => ({
        companyId: h.companyId,
        symbol: h.company.symbol,
        name: h.company.name,
        shares: h.shares,
        latestPrice: prices.get(h.companyId) ?? 0,
      })),
    });
  } catch (error) {
    console.error("User API error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
