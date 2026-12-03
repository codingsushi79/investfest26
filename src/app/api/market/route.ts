import { NextResponse } from "next/server";
import { getMarketFeed } from "@/lib/market-feed";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getMarketFeed());
  } catch (error) {
    console.error("Market feed error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
