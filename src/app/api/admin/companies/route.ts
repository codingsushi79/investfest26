import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { requireOperator } from "@/lib/admin";
import { createCompany } from "@/lib/ipo";
import { randomSeed, recordOpeningAnchor } from "@/lib/market";
import { invalidateMarketFeed } from "@/lib/market-feed";
import { prisma } from "@/lib/prisma";

const createSchema = z.object({
  symbol: z.string().min(2).max(6),
  name: z.string().min(2).max(60),
  description: z.string().max(500).optional(),
  sector: z.string().max(40).optional(),
  ceo: z.string().nullable().optional(),
  /** "ipo" opens a subscription book; "direct" lists straight away. */
  mode: z.enum(["ipo", "direct"]).default("ipo"),
  ipoPrice: z.number().positive().optional(),
  ipoMaxShares: z.number().int().positive().nullable().optional(),
  ipoMinRaise: z.number().nonnegative().nullable().optional(),
  price: z.number().positive().optional(),
  shares: z.number().int().positive().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const auth = await requireOperator();
    if (auth.response) return auth.response;
    const input = createSchema.parse(await request.json());

    let ceoId: string | null = null;
    if (input.ceo) {
      const ceo = await prisma.user.findUnique({ where: { username: input.ceo } });
      if (!ceo) return NextResponse.json({ error: `No player called ${input.ceo}` }, { status: 404 });
      ceoId = ceo.id;
    }

    const company = await createCompany({
      symbol: input.symbol,
      name: input.name,
      description: input.description,
      sector: input.sector,
      ipoPrice: input.ipoPrice ?? input.price,
      ipoMaxShares: input.ipoMaxShares,
      ipoMinRaise: input.ipoMinRaise,
      ceoId,
    });

    if (input.mode === "direct") {
      // Listed at once, backed by a treasury worth exactly its market value,
      // so the opening price is its fair value and the CEO has cash to build.
      const price = input.price ?? company.ipoPrice ?? 10;
      const shares = input.shares ?? 100;
      const treasury = price * shares;
      const now = new Date();
      await prisma.$transaction(async (tx) => {
        await tx.company.update({
          where: { id: company.id },
          data: {
            status: "LISTED",
            listedAt: now,
            ipoPrice: null,
            basePrice: price,
            sharesOutstanding: shares,
            cash: treasury,
            priceAnchorAt: now,
            lastAccruedAt: now,
            noiseSeed: randomSeed(),
          },
        });
        await tx.companyLedger.create({
          data: { companyId: company.id, kind: "GRANT", amount: treasury, note: "Starting treasury", actorId: auth.user.id },
        });
        await recordOpeningAnchor(tx, company.id, price, "ADJUST", "Direct listing");
      });
    }

    invalidateMarketFeed();
    return NextResponse.json({ success: true, symbol: company.symbol });
  } catch (error) {
    return apiError(error, "Admin create company error");
  }
}
