import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth-utils";
import { assertFeatures } from "@/lib/config";
import { apiError } from "@/lib/api";
import { companyForManager } from "@/lib/corp-server";
import { cancelIpo, listCompany, subscribe, withdraw } from "@/lib/ipo";
import { invalidateMarketFeed } from "@/lib/market-feed";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("subscribe"), shares: z.number().int().positive() }),
  z.object({ action: z.literal("withdraw"), shares: z.number().int().positive().optional() }),
  z.object({ action: z.literal("list") }),
  z.object({ action: z.literal("cancel") }),
]);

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

    switch (input.action) {
      case "subscribe": {
        const sub = await subscribe(user.id, symbol, input.shares);
        invalidateMarketFeed();
        return NextResponse.json({
          success: true,
          message: `You now hold ${sub.shares} ${symbol} in the IPO book`,
        });
      }
      case "withdraw": {
        const result = await withdraw(user.id, symbol, input.shares);
        invalidateMarketFeed();
        return NextResponse.json({
          success: true,
          message: `Withdrew ${result.shares} shares; $${result.refund.toFixed(2)} is back in your cash`,
        });
      }
      case "list": {
        await companyForManager(user, symbol);
        const result = await listCompany(symbol, user.id);
        invalidateMarketFeed();
        return NextResponse.json({
          success: true,
          message: `${symbol} is live: $${result.raised.toFixed(2)} raised from ${result.investors} investor${result.investors === 1 ? "" : "s"}, opening at $${result.price.toFixed(2)}`,
        });
      }
      case "cancel": {
        await companyForManager(user, symbol);
        const result = await cancelIpo(symbol);
        invalidateMarketFeed();
        return NextResponse.json({
          success: true,
          message: `IPO cancelled; $${result.refunded.toFixed(2)} refunded to ${result.investors} investor${result.investors === 1 ? "" : "s"}`,
        });
      }
    }
  } catch (error) {
    return apiError(error, "IPO action error");
  }
}
