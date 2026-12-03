import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { requireOperator } from "@/lib/admin";
import { grantCash } from "@/lib/corp-server";
import { invalidateMarketFeed } from "@/lib/market-feed";
import { prisma } from "@/lib/prisma";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("halt") }),
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("grant"), amount: z.number(), note: z.string().max(200).optional() }),
  z.object({ action: z.literal("ceo"), username: z.string().nullable() }),
]);

/**
 * Operator levers on a single company. None of them set a price: that comes
 * from what the company builds and how its stock is traded.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ symbol: string }> }
) {
  try {
    const auth = await requireOperator();
    if (auth.response) return auth.response;
    const symbol = (await params).symbol.toUpperCase();
    const input = actionSchema.parse(await request.json());

    let message: string;
    switch (input.action) {
      case "halt":
      case "resume": {
        await prisma.company.update({
          where: { symbol },
          data: { isHalted: input.action === "halt" },
        });
        message = `${symbol} ${input.action === "halt" ? "halted" : "trading again"}`;
        break;
      }
      case "grant": {
        await grantCash(auth.user.id, symbol, input.amount, input.note);
        message = `${input.amount > 0 ? "Granted" : "Fined"} ${symbol} $${Math.abs(input.amount).toFixed(2)}`;
        break;
      }
      case "ceo": {
        let ceoId: string | null = null;
        if (input.username) {
          const ceo = await prisma.user.findUnique({ where: { username: input.username } });
          if (!ceo) {
            return NextResponse.json({ error: `No player called ${input.username}` }, { status: 404 });
          }
          ceoId = ceo.id;
        }
        await prisma.company.update({ where: { symbol }, data: { ceoId } });
        message = input.username ? `${input.username} now runs ${symbol}` : `${symbol} has no CEO`;
        break;
      }
    }

    invalidateMarketFeed();
    return NextResponse.json({ success: true, message });
  } catch (error) {
    return apiError(error, "Admin company action error");
  }
}
