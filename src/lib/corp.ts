/**
 * What a company can build. Pure data and arithmetic, shared by the corporate
 * dashboard and the server, so the costs an owner sees are the costs they pay.
 *
 * This is what sets a stock's value: nobody types in a price. Production
 * lands in the treasury every second the market is open, and fair value per
 * share is the treasury, half of what has been sunk into plant, and a few
 * hours of earnings, divided by shares outstanding. Trading volume then pushes
 * the price around that fair value.
 */

/** The ten product lines a company can build a factory for. */
export type FactoryKind =
  | "putty"
  | "hoodies"
  | "earbuds"
  | "glasses"
  | "fireflies"
  | "learning"
  | "cloud"
  | "hoverboards"
  | "skybikes"
  | "mooncheese";

export type FactorySpec = {
  kind: FactoryKind;
  name: string;
  cost: number;
  buildMinutes: number;
  /** Dollars a level-1 factory earns per hour. */
  profitPerHour: number;
};

/**
 * Cheapest first. Bigger factories cost more, take longer, and pay back a
 * little faster, so growing into them is worth it.
 */
const SPECS: FactorySpec[] = [
  { kind: "putty", name: "Putty", cost: 300, buildMinutes: 1, profitPerHour: 12 },
  { kind: "hoodies", name: "Hoodies", cost: 600, buildMinutes: 3, profitPerHour: 25 },
  { kind: "earbuds", name: "Earbuds", cost: 1_000, buildMinutes: 5, profitPerHour: 43 },
  { kind: "glasses", name: "Glasses", cost: 1_600, buildMinutes: 8, profitPerHour: 70 },
  { kind: "fireflies", name: "Fireflies", cost: 2_500, buildMinutes: 12, profitPerHour: 112 },
  { kind: "learning", name: "Learning", cost: 4_000, buildMinutes: 18, profitPerHour: 185 },
  { kind: "cloud", name: "Cloud", cost: 6_500, buildMinutes: 25, profitPerHour: 310 },
  { kind: "hoverboards", name: "Hoverboards", cost: 10_000, buildMinutes: 35, profitPerHour: 490 },
  { kind: "skybikes", name: "Skybikes", cost: 16_000, buildMinutes: 50, profitPerHour: 800 },
  { kind: "mooncheese", name: "Mooncheese", cost: 25_000, buildMinutes: 75, profitPerHour: 1_280 },
];

export const FACTORY_CATALOG = Object.fromEntries(SPECS.map((s) => [s.kind, s])) as Record<
  FactoryKind,
  FactorySpec
>;

export const FACTORY_KINDS = SPECS.map((s) => s.kind);

/** Each extra site of the same kind costs this much more than the last. */
export const REPEAT_COST_GROWTH = 1.15;
export const MAX_FACTORY_LEVEL = 5;

export type CorpTuning = {
  profitMultiplier: number;
  buildTimeMultiplier: number;
  earningsMultipleHours: number;
  salvagePercent: number;
};

export type FactoryLike = {
  id?: string;
  type: string;
  level: number;
  invested: number;
  readyAt: Date | string;
};

export function specFor(type: string): FactorySpec | null {
  return (FACTORY_CATALOG as Record<string, FactorySpec>)[type] ?? null;
}

/** Price of the next site of `kind`, given how many the company already runs. */
export function buildCost(kind: FactoryKind, alreadyOwned: number) {
  return Math.round(FACTORY_CATALOG[kind].cost * Math.pow(REPEAT_COST_GROWTH, alreadyOwned));
}

export function buildMinutes(kind: FactoryKind, tuning: CorpTuning) {
  return FACTORY_CATALOG[kind].buildMinutes * tuning.buildTimeMultiplier;
}

/** Cost to take a site from `level` to `level + 1`. */
export function upgradeCost(type: string, level: number) {
  const spec = specFor(type);
  if (!spec) return Infinity;
  return Math.round(spec.cost * 0.75 * level);
}

function readyTime(f: FactoryLike) {
  return new Date(f.readyAt).getTime();
}

/** Profit per hour from the sites producing at `at`. */
export function profitRateAt(factories: FactoryLike[], at: number, tuning: CorpTuning) {
  let base = 0;
  for (const f of factories) {
    const spec = specFor(f.type);
    if (spec && readyTime(f) <= at) base += spec.profitPerHour * f.level;
  }
  return base * tuning.profitMultiplier;
}

/**
 * Profit per hour once everything under construction is finished. The market
 * prices in what a company has committed to, not just what is running.
 */
export function committedProfitRate(factories: FactoryLike[], tuning: CorpTuning) {
  return profitRateAt(factories, Number.POSITIVE_INFINITY, tuning);
}

/**
 * Profit earned between `from` and `to`, walking the moments factories come
 * online so one finishing halfway through only earns for the second half.
 */
export function profitBetween(
  factories: FactoryLike[],
  from: number,
  to: number,
  tuning: CorpTuning
) {
  if (to <= from) return 0;
  const breakpoints = [from, to];
  for (const f of factories) {
    const t = readyTime(f);
    if (t > from && t < to) breakpoints.push(t);
  }
  breakpoints.sort((a, b) => a - b);

  let total = 0;
  for (let i = 0; i < breakpoints.length - 1; i++) {
    const start = breakpoints[i];
    const end = breakpoints[i + 1];
    if (end <= start) continue;
    total += profitRateAt(factories, start, tuning) * ((end - start) / 3_600_000);
  }
  return total;
}

/** What the plant would fetch if sold off today. */
export function salvageValue(factories: FactoryLike[], tuning: CorpTuning) {
  return factories.reduce((sum, f) => sum + f.invested, 0) * (tuning.salvagePercent / 100);
}

export type Fundamentals = {
  cash: number;
  salvage: number;
  profitPerHour: number;
  earningsValue: number;
  equity: number;
  perShare: number;
};

/**
 * What the business is worth on paper: treasury, scrap value of its plant,
 * and `earningsMultipleHours` of committed profit.
 */
export function fundamentals(
  cash: number,
  factories: FactoryLike[],
  sharesOutstanding: number,
  tuning: CorpTuning
): Fundamentals {
  const salvage = salvageValue(factories, tuning);
  const profitPerHour = committedProfitRate(factories, tuning);
  const earningsValue = profitPerHour * tuning.earningsMultipleHours;
  const equity = cash + salvage + earningsValue;
  return {
    cash,
    salvage,
    profitPerHour,
    earningsValue,
    equity,
    perShare: sharesOutstanding > 0 ? equity / sharesOutstanding : 0,
  };
}

/**
 * How much a build would move fair value per share. Positive means the
 * market should like it.
 */
export function buildImpactPerShare(
  kind: FactoryKind,
  cost: number,
  existing: FactoryLike[],
  sharesOutstanding: number,
  tuning: CorpTuning
) {
  const before = fundamentals(0, existing, sharesOutstanding, tuning);
  const after = fundamentals(
    -cost,
    [...existing, { type: kind, level: 1, invested: cost, readyAt: new Date(0) }],
    sharesOutstanding,
    tuning
  );
  return after.perShare - before.perShare;
}
