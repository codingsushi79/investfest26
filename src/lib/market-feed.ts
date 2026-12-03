import { getMarketConfig, getTradingConfig } from "./config";
import { maxOrderShares } from "./market-math";
import { getMarketStats, loadMarket } from "./market";
import { prisma } from "./prisma";

/**
 * The whole market in one payload: what the ticker, the market list and the
 * dashboard all poll. Every open tab asks for it every few seconds, so one
 * computed copy is shared for a moment per server instance.
 */

const TTL_MS = 1_500;
let cached: { at: number; promise: Promise<MarketFeed> } | null = null;

export type MarketFeedRow = {
  id: string;
  symbol: string;
  name: string;
  sector: string | null;
  description: string | null;
  status: string;
  isHalted: boolean;
  ceo: string | null;
  price: number;
  fair: number;
  marketCap: number;
  sharesOutstanding: number;
  depth: number;
  maxOrder: number;
  change24h: number;
  change1h: number;
  volume24h: number;
  trades24h: number;
  spark: number[];
  profitPerHour: number;
  cash: number;
  ipo: null | {
    price: number;
    raised: number;
    shares: number;
    investors: number;
    maxShares: number | null;
    minRaise: number | null;
  };
};

export type MarketFeed = {
  at: number;
  open: boolean;
  sellFeePercent: number;
  maxOrderMovePercent: number;
  companies: MarketFeedRow[];
};

async function build(): Promise<MarketFeed> {
  const now = new Date();
  const { companies, game } = await loadMarket(now);
  const visible = companies.filter((c) => c.status === "LISTED" || c.status === "PRE_IPO");

  const [ceos, books] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: visible.map((c) => c.ceoId).filter((id): id is string => !!id) } },
      select: { id: true, username: true },
    }),
    prisma.ipoSubscription.groupBy({
      by: ["companyId"],
      _sum: { amount: true, shares: true },
      _count: { _all: true },
    }),
  ]);

  const stats = await getMarketStats(
    visible,
    new Map(visible.map((c) => [c.id, c.noiseSeed])),
    now
  );
  const ceoName = new Map(ceos.map((u) => [u.id, u.username]));
  const bookBy = new Map(books.map((b) => [b.companyId, b]));
  const { maxOrderMovePercent } = getMarketConfig();

  return {
    at: now.getTime(),
    open: game.marketOpen,
    sellFeePercent: 100 - getTradingConfig().sellToMarketPercentage,
    maxOrderMovePercent,
    companies: visible.map((c) => {
      const s = stats.get(c.id);
      const book = bookBy.get(c.id);
      return {
        id: c.id,
        symbol: c.symbol,
        name: c.name,
        sector: c.sector,
        description: c.description,
        status: c.status,
        isHalted: c.isHalted,
        ceo: c.ceoId ? ceoName.get(c.ceoId) ?? null : null,
        price: c.price,
        fair: c.fair,
        marketCap: c.marketCap,
        sharesOutstanding: c.sharesOutstanding,
        depth: c.depth,
        maxOrder: maxOrderShares(c.depth, maxOrderMovePercent),
        change24h: s?.change24h ?? 0,
        change1h: s?.change1h ?? 0,
        volume24h: s?.volume24h ?? 0,
        trades24h: s?.trades24h ?? 0,
        spark: s?.spark ?? [],
        profitPerHour: c.profitPerHour,
        cash: c.cash,
        ipo:
          c.status === "PRE_IPO"
            ? {
                price: c.ipoPrice ?? c.price,
                raised: book?._sum.amount ?? 0,
                shares: book?._sum.shares ?? 0,
                investors: book?._count._all ?? 0,
                maxShares: c.ipoMaxShares,
                minRaise: c.ipoMinRaise,
              }
            : null,
      };
    }),
  };
}

export async function getMarketFeed() {
  const now = Date.now();
  if (cached && now - cached.at < TTL_MS) return cached.promise;
  const promise = build();
  cached = { at: now, promise };
  promise.catch(() => {
    if (cached?.promise === promise) cached = null;
  });
  return promise;
}

/** Drop the shared copy so the next poll sees a trade that just happened. */
export function invalidateMarketFeed() {
  cached = null;
}
