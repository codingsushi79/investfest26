import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth-utils";
import { assertFeatures } from "@/lib/config";
import { apiError } from "@/lib/api";
import { subscribe, withdraw } from "@/lib/ipo";
import { invalidateMarketFeed } from "@/lib/market-feed";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("subscribe"), shares: z.number().int().positive() }),
  z.object({ action: z.literal("withdraw"), shares: z.number().int().positive().optional() }),
]);

/** Subscribe to, or withdraw from, a company's book in the game-wide IPO. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ symbol: string }> }
) {
  try {
    assertFeatures("ipo");
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    if (user.isBanned || user.isPaused) {
      return NextResponse.json({ error: "Your account cannot trade right now" }, { status: 403 });
    }

    const symbol = (await params).symbol.toUpperCase();
    const input = actionSchema.parse(await request.json());

    if (input.action === "subscribe") {
      const sub = await subscribe(user.id, symbol, input.shares);
      invalidateMarketFeed();
      return NextResponse.json({
        success: true,
        message: `You now have ${sub.shares} ${symbol} reserved in the IPO`,
      });
    }

    const result = await withdraw(user.id, symbol, input.shares);
    invalidateMarketFeed();
    return NextResponse.json({
      success: true,
      message: `Withdrew ${result.shares} shares; $${result.refund.toFixed(2)} is back in your cash`,
    });
  } catch (error) {
    return apiError(error, "IPO action error");
  }
}
