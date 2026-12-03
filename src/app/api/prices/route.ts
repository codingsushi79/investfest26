import { NextResponse } from "next/server";
import { loadMarket } from "@/lib/market";

/** Live price of every listed company, keyed by ticker. */
export async function GET() {
  try {
    const { companies } = await loadMarket();
    const prices: Record<string, number> = {};
    for (const company of companies) {
      if (company.status === "LISTED") prices[company.symbol] = company.price;
    }
    return NextResponse.json(prices);
  } catch (error) {
    console.error("Prices error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
