import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth-utils";
import { assertFeatures } from "@/lib/config";
import { apiError } from "@/lib/api";
import { executeOrder } from "@/lib/market";
import { invalidateMarketFeed } from "@/lib/market-feed";

const tradeSchema = z.object({
  symbol: z.string().min(1),
  shares: z.number().int().positive(),
  type: z.enum(["BUY", "SELL"]),
  /** Refuse the fill if the quote moved past these. */
  maxTotal: z.number().positive().optional(),
  minTotal: z.number().nonnegative().optional(),
});

/** Market order for the signed-in player. The fill moves the price. */
export async function POST(request: NextRequest) {
  try {
    assertFeatures("trading");
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    if (user.isBanned) {
      return NextResponse.json({ error: "Your account has been banned from trading" }, { status: 403 });
    }
    if (user.isPaused) {
      return NextResponse.json({ error: "Your account is currently paused from trading" }, { status: 403 });
    }

    const input = tradeSchema.parse(await request.json());
    const fill = await executeOrder({
      symbol: input.symbol.trim().toUpperCase(),
      side: input.type,
      shares: input.shares,
      account: { kind: "user", userId: user.id },
      maxTotal: input.maxTotal,
      minTotal: input.minTotal,
    });

    invalidateMarketFeed();
    return NextResponse.json({
      success: true,
      fill,
      message: `${fill.side === "BUY" ? "Bought" : "Sold"} ${fill.shares} ${fill.symbol} at $${fill.averagePrice.toFixed(2)} avg`,
    });
  } catch (error) {
    return apiError(error, "Trade error");
  }
}
