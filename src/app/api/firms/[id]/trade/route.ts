import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth-utils";
import { apiError } from "@/lib/api";
import { assertFeatures, getFirmConfig, getCryptoConfig } from "@/lib/config";
import { getCryptoPrice } from "@/lib/crypto";
import { executeOrder } from "@/lib/market";
import { invalidateMarketFeed } from "@/lib/market-feed";
import { prisma } from "@/lib/prisma";

const tradeSchema = z.object({
  assetType: z.enum(["STOCK", "CRYPTO"]).default("STOCK"),
  symbol: z.string().min(1),
  units: z.number().positive().finite(),
  type: z.enum(["BUY", "SELL"]),
  maxTotal: z.number().positive().optional(),
  minTotal: z.number().nonnegative().optional(),
});

/** The manager trades pooled client capital. Gains and losses land on the NAV. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    assertFeatures("firms", "firmTrading");

    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    if (user.isBanned || user.isPaused) {
      return NextResponse.json(
        { error: "Your account cannot trade right now" },
        { status: 403 }
      );
    }

    const { id } = await params;
    const input = tradeSchema.parse(await request.json());

    const firm = await prisma.firm.findFirst({
      where: { OR: [{ id }, { slug: id }] },
    });
    if (!firm) {
      return NextResponse.json({ error: "Firm not found" }, { status: 404 });
    }
    if (firm.managerId !== user.id) {
      return NextResponse.json(
        { error: "Only the firm's manager can trade its capital" },
        { status: 403 }
      );
    }
    if (firm.isClosed) {
      return NextResponse.json({ error: "This firm is closed" }, { status: 400 });
    }

    const symbol = input.symbol.trim().toUpperCase().replace(/^\$/, "");

    if (input.assetType === "CRYPTO") {
      const firmConfig = getFirmConfig();
      if (!firmConfig.allowCrypto) {
        return NextResponse.json(
          { error: "Firms cannot trade crypto" },
          { status: 403 }
        );
      }
      assertFeatures("crypto", "cryptoTrading");

      const coin = await prisma.crypto.findUnique({ where: { symbol } });
      if (!coin) {
        return NextResponse.json({ error: "Coin not found" }, { status: 404 });
      }
      if (!coin.isActive && input.type === "BUY") {
        return NextResponse.json({ error: `$${coin.symbol} is delisted` }, { status: 400 });
      }

      const cryptoConfig = getCryptoConfig();
      const price = getCryptoPrice(coin, cryptoConfig.tickSeconds);
      const units = Math.round(input.units * 1e6) / 1e6;

      if (input.type === "BUY") {
        const cost = price * units;
        if (firm.balance < cost) {
          return NextResponse.json(
            { error: "The firm does not have enough cash" },
            { status: 400 }
          );
        }

        await prisma.$transaction(async (tx) => {
          await tx.firm.update({
            where: { id: firm.id },
            data: { balance: { decrement: cost } },
          });
          await tx.firmCryptoHolding.upsert({
            where: { firmId_cryptoId: { firmId: firm.id, cryptoId: coin.id } },
            update: { units: { increment: units } },
            create: { firmId: firm.id, cryptoId: coin.id, units },
          });
          await tx.firmTransaction.create({
            data: {
              firmId: firm.id,
              type: "BUY",
              assetType: "CRYPTO",
              assetId: coin.id,
              symbol: coin.symbol,
              units,
              price,
              amount: cost,
              actorId: user.id,
            },
          });
        });

        return NextResponse.json({
          success: true,
          message: `Bought ${units} $${coin.symbol} for $${cost.toFixed(2)}`,
        });
      }

      const holding = await prisma.firmCryptoHolding.findUnique({
        where: { firmId_cryptoId: { firmId: firm.id, cryptoId: coin.id } },
      });
      if (!holding || holding.units + 1e-9 < units) {
        return NextResponse.json({ error: "The firm does not hold that many" }, { status: 400 });
      }

      const proceeds = price * units * (1 - cryptoConfig.sellFeePercentage / 100);
      const remaining = Math.round((holding.units - units) * 1e6) / 1e6;

      await prisma.$transaction(async (tx) => {
        await tx.firm.update({
          where: { id: firm.id },
          data: { balance: { increment: proceeds } },
        });
        if (remaining <= 0) {
          await tx.firmCryptoHolding.delete({
            where: { firmId_cryptoId: { firmId: firm.id, cryptoId: coin.id } },
          });
        } else {
          await tx.firmCryptoHolding.update({
            where: { firmId_cryptoId: { firmId: firm.id, cryptoId: coin.id } },
            data: { units: remaining },
          });
        }
        await tx.firmTransaction.create({
          data: {
            firmId: firm.id,
            type: "SELL",
            assetType: "CRYPTO",
            assetId: coin.id,
            symbol: coin.symbol,
            units,
            price,
            amount: proceeds,
            actorId: user.id,
          },
        });
      });

      return NextResponse.json({
        success: true,
        message: `Sold ${units} $${coin.symbol} for $${proceeds.toFixed(2)}`,
      });
    }

    // Stocks trade in whole shares through the same market as everyone else,
    // so a firm's orders move the price just like a student's.
    assertFeatures("trading");
    const fill = await executeOrder({
      symbol,
      side: input.type,
      shares: Math.floor(input.units),
      account: { kind: "firm", firmId: firm.id, actorId: user.id },
      maxTotal: input.maxTotal,
      minTotal: input.minTotal,
    });

    invalidateMarketFeed();
    return NextResponse.json({
      success: true,
      fill,
      message: `${fill.side === "BUY" ? "Bought" : "Sold"} ${fill.shares} ${fill.symbol} for $${fill.total.toFixed(2)}`,
    });
  } catch (error) {
    return apiError(error, "Firm trade error");
  }
}
