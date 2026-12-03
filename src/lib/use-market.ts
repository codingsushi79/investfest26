"use client";

import { useLive } from "./live";
import type { MarketFeed } from "./market-feed";

export type { MarketFeed, MarketFeedRow } from "./market-feed";

/** How often market screens re-poll prices. Quicker than the rest of the app. */
export const MARKET_REFRESH_MS = Number(process.env.NEXT_PUBLIC_MARKET_REFRESH_MS || 3000);

/** The whole market, live. Shared by every component that asks. */
export function useMarketFeed(enabled = true) {
  return useLive<MarketFeed>(enabled ? "/api/market" : null, {
    intervalMs: MARKET_REFRESH_MS,
  });
}
