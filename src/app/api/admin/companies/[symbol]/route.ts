import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { requireOperator } from "@/lib/admin";
import { grantCash, normaliseEmail } from "@/lib/corp-server";
import { money } from "@/lib/format";
import { setOffer } from "@/lib/ipo";
import { invalidateMarketFeed } from "@/lib/market-feed";
import { prisma } from "@/lib/prisma";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("halt") }),
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("grant"), amount: z.number(), note: z.string().max(200).optional() }),
  z.object({ action: z.literal("addOwner"), email: z.string().email("That isn't an email address") }),
  z.object({ action: z.literal("removeOwner"), email: z.string() }),
  z.object({
    action: z.literal("offer"),
    price: z.number().positive(),
    maxShares: z.number().int().positive().nullable(),
  }),
]);

/**
 * Operator levers on a single company. None of them set a price: that comes
 * from what the owners build and how the stock trades.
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

    const company = await prisma.company.findUnique({ where: { symbol } });
    if (!company) {
      return NextResponse.json({ error: "Company not found" }, { status: 404 });
    }

    let message: string;
    switch (input.action) {
      case "halt":
      case "resume": {
        await prisma.company.update({
          where: { id: company.id },
          data: { isHalted: input.action === "halt" },
        });
        message = `${symbol} ${input.action === "halt" ? "halted" : "trading again"}`;
        break;
      }
      case "grant": {
        await grantCash(auth.user.id, symbol, input.amount, input.note);
        message = `${input.amount > 0 ? "Granted" : "Fined"} ${symbol} ${money(Math.abs(input.amount))}`;
        break;
      }
      case "addOwner": {
        const email = normaliseEmail(input.email);
        const existing = await prisma.companyOwner.findUnique({
          where: { email },
          include: { company: { select: { symbol: true } } },
        });
        if (existing) {
          const error =
            existing.companyId === company.id
              ? `${email} already owns ${symbol}`
              : `${email} already owns ${existing.company.symbol}. Remove it there first.`;
          return NextResponse.json({ error }, { status: 400 });
        }
        await prisma.companyOwner.create({ data: { companyId: company.id, email } });
        message = `${email} now owns ${symbol}`;
        break;
      }
      case "removeOwner": {
        const email = normaliseEmail(input.email);
        const owner = await prisma.companyOwner.findFirst({
          where: { companyId: company.id, email },
        });
        if (!owner) {
          return NextResponse.json({ error: `${email} doesn't own ${symbol}` }, { status: 404 });
        }
        await prisma.companyOwner.delete({ where: { id: owner.id } });
        message = `${email} no longer owns ${symbol}`;
        break;
      }
      case "offer": {
        await setOffer(symbol, input.price, input.maxShares);
        message = `${symbol} offer set to ${money(input.price)}`;
        break;
      }
    }

    invalidateMarketFeed();
    return NextResponse.json({ success: true, message });
  } catch (error) {
    return apiError(error, "Admin company action error");
  }
}
