import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth-utils";
import { assertFeatures } from "@/lib/config";
import { apiError } from "@/lib/api";
import { isOperator, ownedCompanyId } from "@/lib/corp-server";
import { loadMarket } from "@/lib/market";

export const dynamic = "force-dynamic";

/** The company the caller's email owns, or every company for the operator. */
export async function GET() {
  try {
    assertFeatures("corporate");
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const operator = isOperator(user);
    const [{ companies, game }, mine] = await Promise.all([loadMarket(), ownedCompanyId(user)]);

    return NextResponse.json({
      isOperator: operator,
      phase: game.phase,
      hasEmail: !!user.email,
      companies: companies
        .filter((c) => operator || c.id === mine)
        .map((c) => ({
          symbol: c.symbol,
          name: c.name,
          status: c.status,
          isMine: c.id === mine,
          price: c.price,
          fair: c.fair,
          cash: c.cash,
          profitPerHour: c.profitPerHour,
          marketCap: c.marketCap,
        })),
    });
  } catch (error) {
    return apiError(error, "Corporate list error");
  }
}
