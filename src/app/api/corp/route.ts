import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth-utils";
import { assertFeatures, getCorpConfig, getFeaturesConfig } from "@/lib/config";
import { apiError } from "@/lib/api";
import { isOperator } from "@/lib/corp-server";
import { createCompany } from "@/lib/ipo";
import { loadMarket } from "@/lib/market";
import { invalidateMarketFeed } from "@/lib/market-feed";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Companies the caller runs (all of them, for the operator). */
export async function GET() {
  try {
    assertFeatures("corporate");
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const operator = isOperator(user);
    const config = getCorpConfig();
    const features = getFeaturesConfig();
    const { companies } = await loadMarket();
    const mine = companies.filter(
      (c) =>
        (c.status === "LISTED" || c.status === "PRE_IPO") &&
        (c.ceoId === user.id || operator)
    );
    const founded = await prisma.company.count({
      where: { ceoId: user.id, status: { in: ["PRE_IPO", "LISTED"] } },
    });

    return NextResponse.json({
      isOperator: operator,
      canFound:
        features.companyFounding &&
        features.ipo &&
        (operator || founded < config.maxCompaniesPerFounder),
      limits: {
        maxCompanies: config.maxCompaniesPerFounder,
        founded,
        defaultIpoPrice: config.defaultIpoPrice,
        minIpoPrice: config.minIpoPrice,
        maxIpoPrice: config.maxIpoPrice,
      },
      companies: mine.map((c) => ({
        symbol: c.symbol,
        name: c.name,
        status: c.status,
        isMine: c.ceoId === user.id,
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

const foundSchema = z.object({
  symbol: z.string().min(2).max(6),
  name: z.string().min(2).max(60),
  description: z.string().max(500).optional(),
  sector: z.string().max(40).optional(),
  ipoPrice: z.number().positive().optional(),
  ipoMaxShares: z.number().int().positive().nullable().optional(),
  ipoMinRaise: z.number().nonnegative().nullable().optional(),
});

/** Found a company: it opens its IPO book with the founder as CEO. */
export async function POST(request: NextRequest) {
  try {
    assertFeatures("corporate", "ipo", "companyFounding");
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    if (user.isBanned) {
      return NextResponse.json({ error: "Your account is banned" }, { status: 403 });
    }

    const config = getCorpConfig();
    if (!isOperator(user)) {
      const founded = await prisma.company.count({
        where: { ceoId: user.id, status: { in: ["PRE_IPO", "LISTED"] } },
      });
      if (founded >= config.maxCompaniesPerFounder) {
        return NextResponse.json(
          { error: `You can run at most ${config.maxCompaniesPerFounder} compan${config.maxCompaniesPerFounder === 1 ? "y" : "ies"}` },
          { status: 400 }
        );
      }
    }

    const input = foundSchema.parse(await request.json());
    const company = await createCompany({ ...input, ceoId: user.id });
    invalidateMarketFeed();
    return NextResponse.json({ success: true, symbol: company.symbol });
  } catch (error) {
    return apiError(error, "Found company error");
  }
}
