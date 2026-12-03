import type { Company, Factory, Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { getCorpConfig, getMarketConfig, getTradingConfig } from "./config";
import { fundamentals, profitBetween, type CorpTuning } from "./corp";
import {
  buyCost,
  marketDepth,
  maxOrderShares,
  percentChange,
  priceAfter,
  revertToward,
  sellGross,
  type Side,
} from "./market-math";

/**
 * The live stock market.
 *
 * A company's price is never stored as "the price". What is stored is an
 * anchor: the price right after the last thing that moved it, and when that
 * was. Everything after that is a pure function of time, so every request
 * agrees on the price without a background job:
 *
 *   price(t) = revert(anchor -> fair value, t - anchorAt) x wiggle(t)
 *
 * Nobody sets a price. Fair value comes from the business itself (treasury,
 * plant and earnings, all driven by what its owners build), trading volume
 * pushes the price away from it in proportion to order size (see
 * market-math), and the price then drifts back toward it.
 */

export class MarketError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export type GameStateLike = {
  phase: string;
  marketOpen: boolean;
  closedAt: Date | null;
  launchedAt?: Date | null;
};

export function corpTuning(): CorpTuning {
  const c = getCorpConfig();
  return {
    profitMultiplier: c.profitMultiplier,
    buildTimeMultiplier: c.buildTimeMultiplier,
    earningsMultipleHours: c.earningsMultipleHours,
    salvagePercent: c.salvagePercent,
  };
}

// ── Deterministic wiggle ───────────────────────────────────────────────────

function mix(x: number) {
  x = (x + 0x9e3779b9) | 0;
  let t = x ^ (x >>> 16);
  t = Math.imul(t, 0x21f0aaad);
  t = t ^ (t >>> 15);
  t = Math.imul(t, 0x735a2d97);
  return (t ^ (t >>> 15)) >>> 0;
}

function uniform(seed: number, k: number, salt: number) {
  let h = mix(seed);
  h = mix(h + k);
  h = mix(h + salt);
  return (h + 0.5) / 4294967296;
}

function gaussian(seed: number, k: number) {
  const u1 = uniform(seed, k, 1);
  const u2 = uniform(seed, k, 2);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Three layers of smooth noise: slow swells over hours, moves over minutes,
 * and fine jitter every few seconds. These are their relative sizes; together
 * they come to about `noisePercent`.
 */
const OCTAVES = [
  { stepMultiple: 1, weight: 0.35, salt: 0 },
  { stepMultiple: 20, weight: 0.55, salt: 7919 },
  { stepMultiple: 240, weight: 0.75, salt: 104729 },
];
const OCTAVE_NORM = Math.sqrt(OCTAVES.reduce((sum, o) => sum + o.weight * o.weight, 0));

function smoothGaussian(seed: number, position: number) {
  const k = Math.floor(position);
  const frac = position - k;
  // Smoothstep between knots so the line curves instead of zig-zagging.
  const t = frac * frac * (3 - 2 * frac);
  return gaussian(seed, k) * (1 - t) + gaussian(seed, k + 1) * t;
}

/**
 * Multiplicative wiggle at `atMs`, centred on 1. It makes a chart look like a
 * market at every zoom level, but it never drifts a price anywhere: the
 * trend comes only from fundamentals and trading.
 */
export function wiggle(seed: number, atMs: number) {
  const { noisePercent, noiseStepSeconds } = getMarketConfig();
  if (noisePercent <= 0) return 1;
  const base = atMs / (noiseStepSeconds * 1000);
  let g = 0;
  for (const o of OCTAVES) {
    g += o.weight * smoothGaussian(seed + o.salt, base / o.stepMultiple);
  }
  return Math.exp((noisePercent / 100) * (g / OCTAVE_NORM));
}

// ── Fundamentals ───────────────────────────────────────────────────────────

type CompanyWithFactories = Company & { factories: Factory[] };

/** Production stops while the market is closed. */
export function productionEnd(game: GameStateLike, now: Date) {
  if (!game.marketOpen && game.closedAt) {
    return Math.min(now.getTime(), game.closedAt.getTime());
  }
  return now.getTime();
}

/** Cash the treasury holds right now, counting production not yet booked. */
export function accruedCash(
  company: CompanyWithFactories,
  game: GameStateLike,
  now: Date,
  tuning = corpTuning()
) {
  if (company.status !== "LISTED") return { cash: company.cash, produced: 0 };
  const produced = profitBetween(
    company.factories,
    company.lastAccruedAt.getTime(),
    productionEnd(game, now),
    tuning
  );
  return { cash: company.cash + produced, produced };
}

export function fairValue(
  company: CompanyWithFactories,
  game: GameStateLike,
  now: Date,
  tuning = corpTuning()
) {
  const { minPrice } = getMarketConfig();
  if (company.status === "PRE_IPO") {
    return company.ipoPrice ?? company.basePrice;
  }
  const { cash } = accruedCash(company, game, now, tuning);
  const f = fundamentals(cash, company.factories, company.sharesOutstanding, tuning);
  return Math.max(minPrice, f.perShare);
}

export function livePrice(
  company: CompanyWithFactories,
  fair: number,
  now: Date
) {
  const { minPrice, reversionHalfLifeMinutes } = getMarketConfig();
  if (company.status === "PRE_IPO") return company.ipoPrice ?? company.basePrice;
  const anchored = revertToward(
    company.basePrice,
    fair,
    now.getTime() - company.priceAnchorAt.getTime(),
    reversionHalfLifeMinutes
  );
  return Math.max(minPrice, anchored * wiggle(company.noiseSeed, now.getTime()));
}

export function depthFor(company: { sharesOutstanding: number }) {
  const { depthFactor, minDepth } = getMarketConfig();
  return marketDepth(company.sharesOutstanding, depthFactor, minDepth);
}

// ── Game state ─────────────────────────────────────────────────────────────

export async function getGameState(
  client: Prisma.TransactionClient | typeof prisma = prisma
): Promise<GameStateLike> {
  const state = await client.gameState.findUnique({ where: { id: "game" } });
  if (state) return state;
  return client.gameState.upsert({
    where: { id: "game" },
    update: {},
    create: { id: "game", phase: "IPO", marketOpen: true },
  });
}

// ── Snapshots ──────────────────────────────────────────────────────────────

export type MarketSnapshot = {
  id: string;
  symbol: string;
  name: string;
  description: string | null;
  sector: string | null;
  status: string;
  isHalted: boolean;
  price: number;
  fair: number;
  sharesOutstanding: number;
  marketCap: number;
  depth: number;
  cash: number;
  profitPerHour: number;
  ipoPrice: number | null;
  ipoMaxShares: number | null;
  noiseSeed: number;
};

export async function loadMarket(now = new Date()) {
  const [companies, game] = await Promise.all([
    prisma.company.findMany({
      include: { factories: true },
      orderBy: { symbol: "asc" },
    }),
    getGameState(),
  ]);
  const tuning = corpTuning();

  const snapshots: MarketSnapshot[] = companies.map((company) => {
    const fair = fairValue(company, game, now, tuning);
    const price = livePrice(company, fair, now);
    const { cash } = accruedCash(company, game, now, tuning);
    const f = fundamentals(cash, company.factories, company.sharesOutstanding, tuning);
    return {
      id: company.id,
      symbol: company.symbol,
      name: company.name,
      description: company.description,
      sector: company.sector,
      status: company.status,
      isHalted: company.isHalted,
      price,
      fair,
      sharesOutstanding: company.sharesOutstanding,
      marketCap: price * company.sharesOutstanding,
      depth: depthFor(company),
      cash,
      profitPerHour: f.profitPerHour,
      ipoPrice: company.ipoPrice,
      ipoMaxShares: company.ipoMaxShares,
      noiseSeed: company.noiseSeed,
    };
  });

  return { companies: snapshots, game };
}

/**
 * What a share of each company is worth right now, by company id. A company
 * still in its IPO is held at its offer price.
 */
export async function getStockPrices(now = new Date()) {
  const { companies } = await loadMarket(now);
  return new Map(companies.map((c) => [c.id, c.price]));
}

// ── History ────────────────────────────────────────────────────────────────

export type Range = "1H" | "1D" | "1W" | "ALL";

export const RANGE_MS: Record<Exclude<Range, "ALL">, number> = {
  "1H": 3_600_000,
  "1D": 86_400_000,
  "1W": 7 * 86_400_000,
};

type EventAnchor = {
  at: Date;
  kind: string;
  shares: number;
  basePriceAfter: number;
  fairAfter: number;
  priceBefore: number;
};

/**
 * Price at `t` given the anchors around it. Before the first anchor the
 * company did not trade, so its first known price stands in.
 */
function priceFromAnchors(anchors: EventAnchor[], idx: number, t: number, seed: number) {
  const { minPrice, reversionHalfLifeMinutes } = getMarketConfig();
  if (idx < 0) return anchors[0]?.priceBefore ?? 0;
  const a = anchors[idx];
  const reverted = revertToward(
    a.basePriceAfter,
    a.fairAfter,
    t - a.at.getTime(),
    reversionHalfLifeMinutes
  );
  return Math.max(minPrice, reverted * wiggle(seed, t));
}

export type SeriesPoint = { t: number; price: number; buy: number; sell: number };

/**
 * Evenly spaced price samples with the volume traded in each bucket. The last
 * sample is always the live price, so the chart ends where the ticket starts.
 */
export async function getSeries(
  company: CompanyWithFactories,
  range: Range,
  points: number,
  livePriceNow: number,
  now = new Date()
): Promise<SeriesPoint[]> {
  const nowMs = now.getTime();
  let startMs: number;

  if (range === "ALL") {
    const first = await prisma.marketEvent.findFirst({
      where: { companyId: company.id },
      orderBy: { at: "asc" },
      select: { at: true },
    });
    startMs = Math.min(first?.at.getTime() ?? nowMs - RANGE_MS["1H"], nowMs - 60_000);
  } else {
    startMs = nowMs - RANGE_MS[range];
  }

  const [before, within] = await Promise.all([
    prisma.marketEvent.findFirst({
      where: { companyId: company.id, at: { lt: new Date(startMs) } },
      orderBy: { at: "desc" },
    }),
    prisma.marketEvent.findMany({
      where: { companyId: company.id, at: { gte: new Date(startMs) } },
      orderBy: { at: "asc" },
    }),
  ]);

  const anchors: EventAnchor[] = before ? [before, ...within] : within;
  const step = (nowMs - startMs) / Math.max(points - 1, 1);
  const series: SeriesPoint[] = [];
  let idx = -1;
  let tradeIdx = 0;
  const trades = within.filter((e) => e.shares > 0);

  for (let i = 0; i < points; i++) {
    const t = startMs + i * step;
    while (idx + 1 < anchors.length && anchors[idx + 1].at.getTime() <= t) idx++;

    let buy = 0;
    let sell = 0;
    while (tradeIdx < trades.length && trades[tradeIdx].at.getTime() <= t) {
      const trade = trades[tradeIdx];
      if (trade.kind === "SELL") sell += trade.shares;
      else buy += trade.shares;
      tradeIdx++;
    }

    const price =
      i === points - 1 ? livePriceNow : priceFromAnchors(anchors, idx, t, company.noiseSeed);
    series.push({ t, price, buy, sell });
  }

  return series;
}

/**
 * Per-company 24h stats for the market list: price a day ago, a sparkline,
 * and volume. Two queries for the whole market.
 */
export async function getMarketStats(
  companies: Array<Pick<MarketSnapshot, "id" | "price" | "status">>,
  seeds: Map<string, number>,
  now = new Date(),
  sparkPoints = 32
) {
  const nowMs = now.getTime();
  const dayAgo = new Date(nowMs - RANGE_MS["1D"]);
  const hourAgoMs = nowMs - RANGE_MS["1H"];
  const ids = companies.map((c) => c.id);

  const [priorAnchors, recent] = await Promise.all([
    ids.length
      ? prisma.$queryRaw<EventAnchor[] & { companyId: string }[]>`
          SELECT DISTINCT ON ("companyId") "companyId", "at", "kind", "shares",
                 "basePriceAfter", "fairAfter", "priceBefore"
          FROM "MarketEvent"
          WHERE "at" < ${dayAgo} AND "companyId" = ANY(${ids})
          ORDER BY "companyId", "at" DESC`
      : Promise.resolve([]),
    prisma.marketEvent.findMany({
      where: { at: { gte: dayAgo }, companyId: { in: ids } },
      orderBy: { at: "asc" },
    }),
  ]);

  const priorBy = new Map(
    (priorAnchors as Array<EventAnchor & { companyId: string }>).map((a) => [a.companyId, a])
  );
  const recentBy = new Map<string, typeof recent>();
  for (const e of recent) {
    const list = recentBy.get(e.companyId) ?? [];
    list.push(e);
    recentBy.set(e.companyId, list);
  }

  const stats = new Map<
    string,
    { change24h: number; change1h: number; volume24h: number; trades24h: number; spark: number[] }
  >();

  for (const c of companies) {
    const within = recentBy.get(c.id) ?? [];
    const prior = priorBy.get(c.id);
    const anchors: EventAnchor[] = prior ? [prior, ...within] : within;
    const seed = seeds.get(c.id) ?? 0;

    if (c.status !== "LISTED" || anchors.length === 0) {
      stats.set(c.id, {
        change24h: 0,
        change1h: 0,
        volume24h: 0,
        trades24h: 0,
        spark: [],
      });
      continue;
    }

    const step = RANGE_MS["1D"] / (sparkPoints - 1);
    const spark: number[] = [];
    let idx = -1;
    let hourAgoPrice = c.price;
    for (let i = 0; i < sparkPoints; i++) {
      const t = dayAgo.getTime() + i * step;
      while (idx + 1 < anchors.length && anchors[idx + 1].at.getTime() <= t) idx++;
      spark.push(i === sparkPoints - 1 ? c.price : priceFromAnchors(anchors, idx, t, seed));
    }
    {
      let j = -1;
      while (j + 1 < anchors.length && anchors[j + 1].at.getTime() <= hourAgoMs) j++;
      hourAgoPrice = priceFromAnchors(anchors, j, hourAgoMs, seed);
    }

    const trades = within.filter((e) => e.shares > 0 && (e.kind === "BUY" || e.kind === "SELL"));
    stats.set(c.id, {
      change24h: percentChange(spark[0], c.price),
      change1h: percentChange(hourAgoPrice, c.price),
      volume24h: trades.reduce((sum, e) => sum + e.shares, 0),
      trades24h: trades.length,
      spark,
    });
  }

  return stats;
}

// ── Mutations ──────────────────────────────────────────────────────────────

type Tx = Prisma.TransactionClient;

/** Row lock on a company for the rest of the transaction. */
async function lockCompany(tx: Tx, where: { id?: string; symbol?: string }) {
  const rows = where.id
    ? await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Company" WHERE id = ${where.id} FOR UPDATE`
    : await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Company" WHERE symbol = ${where.symbol} FOR UPDATE`;
  if (rows.length === 0) throw new MarketError("Company not found", 404);
  const company = await tx.company.findUnique({
    where: { id: rows[0].id },
    include: { factories: true },
  });
  if (!company) throw new MarketError("Company not found", 404);
  return company;
}

/** Book production into the treasury up to now, so later math starts clean. */
async function bookProduction(
  tx: Tx,
  company: CompanyWithFactories,
  game: GameStateLike,
  now: Date
) {
  const { cash, produced } = accruedCash(company, game, now);
  const accruedTo = new Date(productionEnd(game, now));
  if (produced === 0 && company.lastAccruedAt >= accruedTo) return company;
  return tx.company.update({
    where: { id: company.id },
    data: {
      cash,
      lastAccruedAt: accruedTo > company.lastAccruedAt ? accruedTo : company.lastAccruedAt,
      lifetimeRevenue: { increment: produced },
    },
    include: { factories: true },
  });
}

type ChangeResult = {
  kind: string;
  note?: string;
  amount?: number;
  /** Where the price should land, given the price before and the new fair value. */
  priceAfter?: (priceBefore: number, fairAfter: number) => number;
  userId?: string;
  firmId?: string;
};

/**
 * Change something about a company that moves its fair value (a build, a
 * dividend, a grant), then re-anchor the price so it does not jump on
 * its own: it either stays put and drifts toward the new fair value, or
 * lands wherever `priceAfter` says.
 */
export async function changeCompany<T extends ChangeResult>(
  where: { id?: string; symbol?: string },
  change: (tx: Tx, company: CompanyWithFactories, ctx: { now: Date; price: number; fair: number; game: GameStateLike }) => Promise<T>
) {
  return prisma.$transaction(
    async (tx) => {
      const now = new Date();
      const game = await getGameState(tx);
      const locked = await lockCompany(tx, where);
      const company = await bookProduction(tx, locked, game, now);
      const fair = fairValue(company, game, now);
      const price = livePrice(company, fair, now);

      const result = await change(tx, company, { now, price, fair, game });

      const updated = await tx.company.findUniqueOrThrow({
        where: { id: company.id },
        include: { factories: true },
      });

      if (updated.status === "LISTED") {
        const { minPrice } = getMarketConfig();
        const fairAfter = fairValue(updated, game, now);
        const target = Math.max(
          minPrice,
          result.priceAfter ? result.priceAfter(price, fairAfter) : price
        );
        const base = target / wiggle(updated.noiseSeed, now.getTime());
        await tx.company.update({
          where: { id: updated.id },
          data: { basePrice: base, priceAnchorAt: now },
        });
        await tx.marketEvent.create({
          data: {
            companyId: updated.id,
            at: now,
            kind: result.kind,
            priceBefore: price,
            priceAfter: target,
            basePriceAfter: base,
            fairAfter,
            amount: result.amount ?? 0,
            note: result.note,
            userId: result.userId,
            firmId: result.firmId,
          },
        });
      }

      return { ...result, price, fair };
    },
    { timeout: 15_000 }
  );
}

export type OrderAccount =
  | { kind: "user"; userId: string }
  | { kind: "firm"; firmId: string; actorId: string };

export type OrderInput = {
  symbol: string;
  side: Side;
  shares: number;
  account: OrderAccount;
  /** Refuse a buy that would cost more than this (the quote moved). */
  maxTotal?: number;
  /** Refuse a sale that would raise less than this. */
  minTotal?: number;
};

export type Fill = {
  symbol: string;
  side: Side;
  shares: number;
  total: number;
  averagePrice: number;
  priceBefore: number;
  priceAfter: number;
};

/** Fill a market order against the market maker, moving the price by its size. */
export async function executeOrder(input: OrderInput): Promise<Fill> {
  const shares = Math.floor(input.shares);
  if (!Number.isFinite(shares) || shares <= 0) {
    throw new MarketError("Shares must be a whole number above zero");
  }

  const sellFeePercent = 100 - getTradingConfig().sellToMarketPercentage;
  const { maxOrderMovePercent, minPrice } = getMarketConfig();

  return prisma.$transaction(
    async (tx) => {
      const now = new Date();
      const game = await getGameState(tx);
      if (game.phase !== "LIVE") {
        throw new MarketError("The market hasn't launched yet. Subscribe in the IPO instead.");
      }
      if (!game.marketOpen) throw new MarketError("The market is closed");

      const company = await lockCompany(tx, { symbol: input.symbol });
      if (company.status === "PRE_IPO") {
        throw new MarketError(`${company.symbol} has not listed yet. Subscribe to its IPO instead.`);
      }
      if (company.status !== "LISTED") {
        throw new MarketError(`${company.symbol} does not trade`);
      }
      if (company.isHalted) {
        throw new MarketError(`Trading in ${company.symbol} is halted`);
      }

      const fair = fairValue(company, game, now);
      const price = livePrice(company, fair, now);
      const depth = depthFor(company);
      const largest = maxOrderShares(depth, maxOrderMovePercent);
      if (shares > largest) {
        throw new MarketError(
          `That order would move ${company.symbol} more than ${maxOrderMovePercent}%. Split it up: at most ${largest} shares at a time.`
        );
      }

      const after = Math.max(minPrice, priceAfter(input.side, price, shares, depth));
      let total: number;

      if (input.side === "BUY") {
        total = buyCost(price, shares, depth);
        if (input.maxTotal !== undefined && total > input.maxTotal + 0.005) {
          throw new MarketError(
            `The price moved: ${shares} ${company.symbol} now costs $${total.toFixed(2)}. Check the new quote.`,
            409
          );
        }

        if (input.account.kind === "user") {
          const debited = await tx.user.updateMany({
            where: { id: input.account.userId, balance: { gte: total } },
            data: { balance: { decrement: total } },
          });
          if (debited.count === 0) throw new MarketError("Not enough cash");
          await tx.holding.upsert({
            where: { userId_companyId: { userId: input.account.userId, companyId: company.id } },
            update: { shares: { increment: shares } },
            create: { userId: input.account.userId, companyId: company.id, shares },
          });
          await tx.transaction.create({
            data: {
              userId: input.account.userId,
              companyId: company.id,
              type: "BUY",
              shares,
              price: total / shares,
            },
          });
        } else {
          const debited = await tx.firm.updateMany({
            where: { id: input.account.firmId, balance: { gte: total } },
            data: { balance: { decrement: total } },
          });
          if (debited.count === 0) throw new MarketError("The firm does not have enough cash");
          await tx.firmHolding.upsert({
            where: { firmId_companyId: { firmId: input.account.firmId, companyId: company.id } },
            update: { shares: { increment: shares } },
            create: { firmId: input.account.firmId, companyId: company.id, shares },
          });
          await tx.firmTransaction.create({
            data: {
              firmId: input.account.firmId,
              type: "BUY",
              assetType: "STOCK",
              assetId: company.id,
              symbol: company.symbol,
              units: shares,
              price: total / shares,
              amount: total,
              actorId: input.account.actorId,
            },
          });
        }
      } else {
        const gross = sellGross(price, shares, depth);
        total = gross * (1 - sellFeePercent / 100);
        if (input.minTotal !== undefined && total < input.minTotal - 0.005) {
          throw new MarketError(
            `The price moved: ${shares} ${company.symbol} now fetch $${total.toFixed(2)}. Check the new quote.`,
            409
          );
        }

        if (input.account.kind === "user") {
          const taken = await tx.holding.updateMany({
            where: {
              userId: input.account.userId,
              companyId: company.id,
              shares: { gte: shares },
            },
            data: { shares: { decrement: shares } },
          });
          if (taken.count === 0) throw new MarketError("You do not hold that many shares");
          await tx.holding.deleteMany({
            where: { userId: input.account.userId, companyId: company.id, shares: { lte: 0 } },
          });
          await tx.user.update({
            where: { id: input.account.userId },
            data: { balance: { increment: total } },
          });
          await tx.transaction.create({
            data: {
              userId: input.account.userId,
              companyId: company.id,
              type: "SELL",
              shares,
              price: total / shares,
            },
          });
        } else {
          const taken = await tx.firmHolding.updateMany({
            where: {
              firmId: input.account.firmId,
              companyId: company.id,
              shares: { gte: shares },
            },
            data: { shares: { decrement: shares } },
          });
          if (taken.count === 0) throw new MarketError("The firm does not hold that many shares");
          await tx.firmHolding.deleteMany({
            where: { firmId: input.account.firmId, companyId: company.id, shares: { lte: 0 } },
          });
          await tx.firm.update({
            where: { id: input.account.firmId },
            data: { balance: { increment: total } },
          });
          await tx.firmTransaction.create({
            data: {
              firmId: input.account.firmId,
              type: "SELL",
              assetType: "STOCK",
              assetId: company.id,
              symbol: company.symbol,
              units: shares,
              price: total / shares,
              amount: total,
              actorId: input.account.actorId,
            },
          });
        }
      }

      const base = after / wiggle(company.noiseSeed, now.getTime());
      await tx.company.update({
        where: { id: company.id },
        data: { basePrice: base, priceAnchorAt: now },
      });
      await tx.marketEvent.create({
        data: {
          companyId: company.id,
          at: now,
          kind: input.side,
          shares,
          fillPrice: total / shares,
          priceBefore: price,
          priceAfter: after,
          basePriceAfter: base,
          fairAfter: fair,
          amount: total,
          userId: input.account.kind === "user" ? input.account.userId : input.account.actorId,
          firmId: input.account.kind === "firm" ? input.account.firmId : null,
        },
      });

      return {
        symbol: company.symbol,
        side: input.side,
        shares,
        total,
        averagePrice: total / shares,
        priceBefore: price,
        priceAfter: after,
      };
    },
    { timeout: 15_000 }
  );
}

/**
 * Open or close the market. Closing books every company's production up to
 * that moment; reopening restarts the clock and pushes back anything that
 * was under construction by however long the market was shut.
 */
export async function setMarketOpen(open: boolean) {
  return prisma.$transaction(
    async (tx) => {
      const now = new Date();
      const game = await getGameState(tx);
      if (game.phase !== "LIVE") {
        throw new MarketError("Launch the market from the IPO first");
      }
      if (game.marketOpen === open) return game;

      if (!open) {
        const companies = await tx.company.findMany({
          where: { status: "LISTED" },
          include: { factories: true },
        });
        for (const company of companies) {
          await bookProduction(tx, company, game, now);
        }
        return tx.gameState.update({
          where: { id: "game" },
          data: { marketOpen: false, closedAt: now },
        });
      }

      const closedAt = game.closedAt ?? now;
      const pausedMs = Math.max(0, now.getTime() - closedAt.getTime());
      if (pausedMs > 0) {
        await tx.$executeRaw`
          UPDATE "Factory"
          SET "readyAt" = "readyAt" + (${pausedMs} * interval '1 millisecond')
          WHERE "readyAt" > ${closedAt}`;
      }
      await tx.company.updateMany({ data: { lastAccruedAt: now } });
      return tx.gameState.update({
        where: { id: "game" },
        data: { marketOpen: true, closedAt: null },
      });
    },
    { timeout: 30_000 }
  );
}

/** Create the opening anchor for a company that just started trading. */
export async function recordOpeningAnchor(
  tx: Tx,
  companyId: string,
  price: number,
  kind: string,
  note: string,
  amount = 0
) {
  await tx.marketEvent.create({
    data: {
      companyId,
      kind,
      priceBefore: price,
      priceAfter: price,
      basePriceAfter: price,
      fairAfter: price,
      amount,
      note,
    },
  });
}

export function randomSeed() {
  return Math.floor(Math.random() * 2_147_483_647);
}
