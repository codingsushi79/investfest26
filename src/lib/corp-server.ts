import { prisma } from "./prisma";
import { money } from "./format";
import { authConfig } from "./config";
import {
  FACTORY_CATALOG,
  MAX_FACTORY_LEVEL,
  buildCost,
  buildMinutes,
  specFor,
  upgradeCost,
  type FactoryKind,
} from "./corp";
import { MarketError, changeCompany, corpTuning } from "./market";
import type { User } from "./auth-utils";

/**
 * Everything an owner can do to their company. This is what moves a stock's
 * fair value: each action books production up to now, changes the treasury
 * or the plant, and re-anchors the share price so the market starts drifting
 * toward the new fair value.
 */

export function isOperator(user: Pick<User, "username"> | null) {
  return !!user && user.username === (process.env.OP_USERNAME || authConfig.operatorUsername);
}

export function normaliseEmail(email: string) {
  return email.trim().toLowerCase();
}

/** The company this user's email owns, if any. An email owns at most one. */
export async function ownedCompanyId(user: Pick<User, "email">) {
  if (!user.email) return null;
  const owner = await prisma.companyOwner.findUnique({
    where: { email: normaliseEmail(user.email) },
    select: { companyId: true },
  });
  return owner?.companyId ?? null;
}

/** The company, if this user may run it: one of its owners, or the operator. */
export async function companyForManager(user: User, symbol: string) {
  const company = await prisma.company.findUnique({ where: { symbol } });
  if (!company) throw new MarketError("Company not found", 404);
  if (!isOperator(user) && (await ownedCompanyId(user)) !== company.id) {
    throw new MarketError("Only this company's owners can do that", 403);
  }
  return company;
}

/** Usernames of the owners who have signed up, by company id. */
export async function ownerNamesByCompany(companyIds: string[]) {
  const owners = await prisma.companyOwner.findMany({
    where: { companyId: { in: companyIds } },
    select: { companyId: true, email: true },
  });
  const users = await prisma.user.findMany({
    where: { email: { in: owners.map((o) => o.email), mode: "insensitive" } },
    select: { email: true, username: true },
  });
  const byEmail = new Map(users.map((u) => [normaliseEmail(u.email ?? ""), u.username]));
  const names = new Map<string, string[]>();
  for (const o of owners) {
    const name = byEmail.get(o.email);
    if (!name) continue;
    names.set(o.companyId, [...(names.get(o.companyId) ?? []), name]);
  }
  return names;
}

function requireListed(status: string) {
  if (status !== "LISTED") {
    throw new MarketError("Factories open once the market launches");
  }
}

export async function buildFactory(user: User, symbol: string, kind: string) {
  await companyForManager(user, symbol);
  if (!(kind in FACTORY_CATALOG)) throw new MarketError("Unknown factory type");
  const spec = FACTORY_CATALOG[kind as FactoryKind];

  return changeCompany({ symbol }, async (tx, company, { now }) => {
    requireListed(company.status);
    const owned = company.factories.filter((f) => f.type === kind).length;
    const cost = buildCost(spec.kind, owned);
    if (company.cash < cost) {
      throw new MarketError(`A ${spec.name} factory costs ${money(cost)}; the treasury has ${money(company.cash)}`);
    }
    const readyAt = new Date(now.getTime() + buildMinutes(spec.kind, corpTuning()) * 60_000);

    await tx.company.update({ where: { id: company.id }, data: { cash: { decrement: cost } } });
    await tx.factory.create({
      data: { companyId: company.id, type: spec.kind, invested: cost, readyAt },
    });
    await tx.companyLedger.create({
      data: { companyId: company.id, kind: "BUILD", amount: -cost, note: `${spec.name} factory`, actorId: user.id },
    });
    return { kind: "CORPORATE", note: `Building a ${spec.name} factory`, amount: cost, cost, readyAt };
  });
}

export async function upgradeFactory(user: User, symbol: string, factoryId: string) {
  await companyForManager(user, symbol);

  return changeCompany({ symbol }, async (tx, company, { now }) => {
    requireListed(company.status);
    const factory = company.factories.find((f) => f.id === factoryId);
    if (!factory) throw new MarketError("Factory not found", 404);
    const spec = specFor(factory.type);
    if (!spec) throw new MarketError("Unknown factory type");
    if (factory.readyAt > now) throw new MarketError("It is still being built");
    if (factory.level >= MAX_FACTORY_LEVEL) throw new MarketError("Already at the top level");

    const cost = upgradeCost(factory.type, factory.level);
    if (company.cash < cost) {
      throw new MarketError(`The upgrade costs ${money(cost)}; the treasury has ${money(company.cash)}`);
    }

    await tx.company.update({ where: { id: company.id }, data: { cash: { decrement: cost } } });
    await tx.factory.update({
      where: { id: factory.id },
      data: { level: { increment: 1 }, invested: { increment: cost } },
    });
    await tx.companyLedger.create({
      data: {
        companyId: company.id,
        kind: "UPGRADE",
        amount: -cost,
        note: `${spec.name} factory to level ${factory.level + 1}`,
        actorId: user.id,
      },
    });
    return { kind: "CORPORATE", note: `Upgraded a ${spec.name} factory`, amount: cost, cost };
  });
}

export async function demolishFactory(user: User, symbol: string, factoryId: string) {
  await companyForManager(user, symbol);

  return changeCompany({ symbol }, async (tx, company) => {
    requireListed(company.status);
    const factory = company.factories.find((f) => f.id === factoryId);
    if (!factory) throw new MarketError("Factory not found", 404);
    const spec = specFor(factory.type);
    const salvage = factory.invested * (corpTuning().salvagePercent / 100);

    await tx.factory.delete({ where: { id: factory.id } });
    await tx.company.update({ where: { id: company.id }, data: { cash: { increment: salvage } } });
    await tx.companyLedger.create({
      data: {
        companyId: company.id,
        kind: "DEMOLISH",
        amount: salvage,
        note: `Sold off a ${spec?.name ?? "retired"} factory`,
        actorId: user.id,
      },
    });
    return { kind: "CORPORATE", note: `Sold off a ${spec?.name ?? "retired"} factory`, amount: salvage, salvage };
  });
}

/**
 * Pay cash out of the treasury to every shareholder, people and firms alike.
 * The price drops by the dividend, the way a real stock goes ex-dividend.
 */
export async function payDividend(user: User, symbol: string, perShare: number) {
  await companyForManager(user, symbol);
  if (!Number.isFinite(perShare) || perShare <= 0) {
    throw new MarketError("Dividend must be above zero");
  }
  const dps = Math.floor(perShare * 100) / 100;
  if (dps <= 0) throw new MarketError("Dividend must be at least $0.01 a share");

  return changeCompany({ symbol }, async (tx, company) => {
    requireListed(company.status);
    const [holders, firmHolders] = await Promise.all([
      tx.holding.findMany({ where: { companyId: company.id, shares: { gt: 0 } } }),
      tx.firmHolding.findMany({ where: { companyId: company.id, shares: { gt: 0 } } }),
    ]);
    const held =
      holders.reduce((sum, h) => sum + h.shares, 0) +
      firmHolders.reduce((sum, h) => sum + h.shares, 0);
    if (held === 0) throw new MarketError("Nobody holds any shares to pay");

    const total = dps * held;
    if (company.cash + 1e-6 < total) {
      throw new MarketError(
        `${money(dps)} a share on ${held} shares is ${money(total)}; the treasury has ${money(company.cash)}`
      );
    }

    for (const h of holders) {
      await tx.user.update({
        where: { id: h.userId },
        data: { balance: { increment: dps * h.shares } },
      });
      await tx.transaction.create({
        data: { userId: h.userId, companyId: company.id, type: "DIVIDEND", shares: h.shares, price: dps },
      });
    }
    for (const h of firmHolders) {
      await tx.firm.update({
        where: { id: h.firmId },
        data: { balance: { increment: dps * h.shares } },
      });
      await tx.firmTransaction.create({
        data: {
          firmId: h.firmId,
          type: "DIVIDEND",
          assetType: "STOCK",
          assetId: company.id,
          symbol: company.symbol,
          units: h.shares,
          price: dps,
          amount: dps * h.shares,
        },
      });
    }

    await tx.company.update({ where: { id: company.id }, data: { cash: { decrement: total } } });
    await tx.companyLedger.create({
      data: {
        companyId: company.id,
        kind: "DIVIDEND",
        amount: -total,
        note: `$${dps.toFixed(2)} a share on ${held} shares`,
        actorId: user.id,
      },
    });

    return {
      kind: "DIVIDEND",
      note: `$${dps.toFixed(2)} dividend`,
      amount: total,
      total,
      perShare: dps,
      holders: holders.length + firmHolders.length,
      priceAfter: (before: number) => before - dps,
    };
  });
}

export async function publishPressRelease(user: User, symbol: string, title: string, body: string) {
  const company = await companyForManager(user, symbol);
  const cleanTitle = title.trim();
  const cleanBody = body.trim();
  if (cleanTitle.length < 3 || cleanTitle.length > 120) {
    throw new MarketError("Headline must be 3 to 120 characters");
  }
  if (cleanBody.length < 1 || cleanBody.length > 4000) {
    throw new MarketError("Body must be 1 to 4000 characters");
  }
  return prisma.pressRelease.create({
    data: { companyId: company.id, authorId: user.id, title: cleanTitle, body: cleanBody },
  });
}

// ── Operator levers ────────────────────────────────────────────────────────
/** Add to (or take from) a company's treasury. */
export async function grantCash(actorId: string, symbol: string, amount: number, note?: string) {
  if (!Number.isFinite(amount) || amount === 0) throw new MarketError("Amount cannot be zero");
  return changeCompany({ symbol }, async (tx, company) => {
    requireListed(company.status);
    if (company.cash + amount < 0) throw new MarketError("That would leave the treasury negative");
    await tx.company.update({ where: { id: company.id }, data: { cash: { increment: amount } } });
    await tx.companyLedger.create({
      data: {
        companyId: company.id,
        kind: "GRANT",
        amount,
        note: note?.trim() || (amount > 0 ? "Grant from the operator" : "Fine from the operator"),
        actorId,
      },
    });
    return { kind: "CORPORATE", note: amount > 0 ? "Treasury grant" : "Treasury fine", amount };
  });
}
