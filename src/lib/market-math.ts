/**
 * The arithmetic of the live stock market, kept free of server imports so the
 * order ticket can quote a trade in the browser with exactly the numbers the
 * server will use to fill it.
 *
 * Every market order trades against a market maker whose price moves
 * exponentially with size: buying `n` shares multiplies the price by
 * e^(n / depth), selling divides it by the same. A trader pays the average
 * price across that move, which makes an immediate round trip break even
 * before fees: nobody can pump a price and sell into their own pump for free.
 */

export type Side = "BUY" | "SELL";

/** Shares it takes to move the price by a factor of e. Deeper is calmer. */
export function marketDepth(
  sharesOutstanding: number,
  depthFactor: number,
  minDepth: number
) {
  return Math.max(minDepth, sharesOutstanding * depthFactor, 1);
}

export function priceAfter(side: Side, price: number, shares: number, depth: number) {
  const move = Math.exp(shares / depth);
  return side === "BUY" ? price * move : price / move;
}

/** Cash a buy costs: the integral of the price over the move. */
export function buyCost(price: number, shares: number, depth: number) {
  return price * depth * (Math.exp(shares / depth) - 1);
}

/** Cash a sale raises before the sell fee. */
export function sellGross(price: number, shares: number, depth: number) {
  return price * depth * (1 - Math.exp(-shares / depth));
}

/** Biggest single order that keeps the price move within `maxMovePercent`. */
export function maxOrderShares(depth: number, maxMovePercent: number) {
  return Math.max(1, Math.floor(depth * Math.log(1 + maxMovePercent / 100)));
}

/** Most whole shares `budget` buys right now. */
export function sharesForBudget(price: number, budget: number, depth: number) {
  if (price <= 0 || budget <= 0) return 0;
  return Math.max(0, Math.floor(depth * Math.log(1 + budget / (price * depth)) + 1e-9));
}

export type Quote = {
  side: Side;
  shares: number;
  /** What the buyer pays, or what the seller receives after the fee. */
  total: number;
  averagePrice: number;
  priceBefore: number;
  priceAfter: number;
  /** How far the order moves the price, in percent. */
  impactPercent: number;
  fee: number;
};

export function quoteOrder(
  side: Side,
  price: number,
  shares: number,
  depth: number,
  sellFeePercent: number
): Quote {
  const after = priceAfter(side, price, shares, depth);
  if (side === "BUY") {
    const total = buyCost(price, shares, depth);
    return {
      side,
      shares,
      total,
      averagePrice: shares > 0 ? total / shares : price,
      priceBefore: price,
      priceAfter: after,
      impactPercent: ((after - price) / price) * 100,
      fee: 0,
    };
  }

  const gross = sellGross(price, shares, depth);
  const fee = gross * (sellFeePercent / 100);
  const total = gross - fee;
  return {
    side,
    shares,
    total,
    averagePrice: shares > 0 ? total / shares : price,
    priceBefore: price,
    priceAfter: after,
    impactPercent: ((after - price) / price) * 100,
    fee,
  };
}

/** Pull `base` toward `fair` with the given half-life. */
export function revertToward(
  base: number,
  fair: number,
  elapsedMs: number,
  halfLifeMinutes: number
) {
  if (elapsedMs <= 0 || halfLifeMinutes <= 0) return base;
  const halfLives = elapsedMs / (halfLifeMinutes * 60_000);
  return fair + (base - fair) * Math.pow(0.5, halfLives);
}

export function percentChange(from: number, to: number) {
  if (!from) return 0;
  return ((to - from) / from) * 100;
}
