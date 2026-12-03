import { cache } from "react";
import { prisma } from "./prisma";
import { getFeaturesConfig } from "./config";
import { getFirmStakesByUser, type FirmStake } from "./firm-data";
import { getCryptoBagsByUser, type CryptoBag } from "./crypto-data";
import { getStockPrices, randomSeed, recordOpeningAnchor } from "./market";

export const COMPANY_SYMBOLS = [
  { symbol: "HH", name: "Hazard Holdings" },
  { symbol: "DMI", name: "Drake Maye Industries" },
  { symbol: "MG", name: "Mantis Group" },
  { symbol: "THFT", name: "Penny Pinchers United" },
  { symbol: "KEY", name: "Royal Key" },
  { symbol: "TN", name: "True North Investments" },
  { symbol: "TMB", name: "Trust Me Bro" },
  { symbol: "TGOC", name: "Two Guys One Company" },
];

const STARTING_PRICE = 100;
const STARTING_SHARES = 100;

/**
 * A brand-new game opens with the house companies already trading at $100,
 * each with a treasury worth exactly that, ready for a CEO to build with.
 */
export const ensureSeedData = cache(async () => {
  const companyCount = await prisma.company.count();
  if (companyCount > 0) return;

  await prisma.$transaction(async (tx) => {
    const now = new Date();
    for (const company of COMPANY_SYMBOLS) {
      const record = await tx.company.create({
        data: {
          symbol: company.symbol,
          name: company.name,
          status: "LISTED",
          basePrice: STARTING_PRICE,
          cash: STARTING_PRICE * STARTING_SHARES,
          sharesOutstanding: STARTING_SHARES,
          noiseSeed: randomSeed(),
          listedAt: now,
        },
      });
      await recordOpeningAnchor(tx, record.id, STARTING_PRICE, "ADJUST", "Opening price");
    }
  });
});

/**
 * Crypto bags and firm stakes count toward a player's wealth just like
 * shares do, so standings stay honest when someone moves cash into them.
 */
async function getSideAssetValues() {
  const features = getFeaturesConfig();
  const [crypto, firms] = await Promise.all([
    features.crypto
      ? getCryptoBagsByUser()
      : Promise.resolve(new Map<string, CryptoBag[]>()),
    features.firms
      ? getFirmStakesByUser()
      : Promise.resolve(new Map<string, FirmStake[]>()),
  ]);

  const sum = <T extends { value: number }>(rows: T[] | undefined) =>
    (rows ?? []).reduce((total, row) => total + row.value, 0);

  // Cash sitting in an IPO book is still the subscriber's, at cost.
  const escrow = new Map<string, number>();
  if (features.ipo) {
    const subs = await prisma.ipoSubscription.groupBy({
      by: ["userId"],
      _sum: { amount: true },
    });
    for (const row of subs) escrow.set(row.userId, row._sum.amount ?? 0);
  }

  return {
    escrowFor: (userId: string) => escrow.get(userId) ?? 0,
    bagsFor: (userId: string) => crypto.get(userId) ?? [],
    stakesFor: (userId: string) => firms.get(userId) ?? [],
    cryptoValueFor: (userId: string) => sum(crypto.get(userId)),
    firmValueFor: (userId: string) => sum(firms.get(userId)),
  };
}

export async function getLeaderboard() {
  await ensureSeedData();
  const [companies, latestPriceById] = await Promise.all([
    prisma.company.findMany({ select: { id: true, symbol: true } }),
    getStockPrices(),
  ]);

  const [users, sideAssets] = await Promise.all([
    prisma.user.findMany({ include: { holdings: true } }),
    getSideAssetValues(),
  ]);

  const opUsername = process.env.OP_USERNAME;
  const filteredUsers = users.filter((user) => user.username !== opUsername);

  const rows = filteredUsers.map((user) => {
    const holdings = user.holdings.map((h) => {
      const price = latestPriceById.get(h.companyId) ?? 0;
      const company = companies.find((c) => c.id === h.companyId)!;
      return {
        symbol: company.symbol,
        shares: h.shares,
        value: h.shares * price,
        price,
      };
    });
    const stockValue = holdings.reduce((sum, h) => sum + h.value, 0);
    const cryptoValue = sideAssets.cryptoValueFor(user.id);
    const firmValue = sideAssets.firmValueFor(user.id);
    const ipoValue = sideAssets.escrowFor(user.id);
    const invested = stockValue + cryptoValue + firmValue + ipoValue;
    return {
      userId: user.id,
      name: user.name,
      username: user.username ?? "",
      email: user.email,
      balance: user.balance,
      holdings,
      crypto: sideAssets.bagsFor(user.id),
      firmStakes: sideAssets.stakesFor(user.id),
      stockValue,
      cryptoValue,
      firmValue,
      ipoValue,
      invested,
      portfolioValue: invested,
    };
  });

  return rows.sort((a, b) => b.portfolioValue - a.portfolioValue);
}

export async function getAllPortfolios() {
  await ensureSeedData();
  const [companies, latestById] = await Promise.all([
    prisma.company.findMany({ select: { id: true, symbol: true } }),
    getStockPrices(),
  ]);

  const [users, sideAssets] = await Promise.all([
    prisma.user.findMany({ include: { holdings: true } }),
    getSideAssetValues(),
  ]);

  const opUsername = process.env.OP_USERNAME;
  const filteredUsers = users.filter((user) => user.username !== opUsername);

  return filteredUsers.map((u) => {
    const holdingsWithValues = u.holdings.map((h) => {
      const company = companies.find((c) => c.id === h.companyId)!;
      const price = latestById.get(h.companyId) ?? 0;
      return {
        symbol: company.symbol,
        shares: h.shares,
        latestPrice: price,
        value: h.shares * price,
      };
    });

    const stockValue = holdingsWithValues.reduce((sum, h) => sum + h.value, 0);
    const cryptoValue = sideAssets.cryptoValueFor(u.id);
    const firmValue = sideAssets.firmValueFor(u.id);
    const ipoValue = sideAssets.escrowFor(u.id);

    return {
      userId: u.id,
      name: u.name,
      username: u.username ?? "",
      email: u.email,
      balance: u.balance,
      holdings: holdingsWithValues,
      crypto: sideAssets.bagsFor(u.id),
      firmStakes: sideAssets.stakesFor(u.id),
      stockValue,
      cryptoValue,
      firmValue,
      ipoValue,
      portfolioValue: stockValue + cryptoValue + firmValue + ipoValue,
    };
  });
}
