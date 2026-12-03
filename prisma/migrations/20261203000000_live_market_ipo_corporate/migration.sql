-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "basePrice" DOUBLE PRECISION NOT NULL DEFAULT 100,
ADD COLUMN     "cash" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "ceoId" TEXT,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "ipoMaxShares" INTEGER,
ADD COLUMN     "ipoMinRaise" DOUBLE PRECISION,
ADD COLUMN     "ipoPrice" DOUBLE PRECISION,
ADD COLUMN     "isHalted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lastAccruedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "lifetimeRevenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "listedAt" TIMESTAMP(3),
ADD COLUMN     "noiseSeed" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "priceAnchorAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "sector" TEXT,
ADD COLUMN     "sharesOutstanding" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'LISTED';

-- CreateTable
CREATE TABLE "MarketEvent" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" TEXT NOT NULL,
    "shares" INTEGER NOT NULL DEFAULT 0,
    "fillPrice" DOUBLE PRECISION,
    "priceBefore" DOUBLE PRECISION NOT NULL,
    "priceAfter" DOUBLE PRECISION NOT NULL,
    "basePriceAfter" DOUBLE PRECISION NOT NULL,
    "fairAfter" DOUBLE PRECISION NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "userId" TEXT,
    "firmId" TEXT,
    "note" TEXT,

    CONSTRAINT "MarketEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IpoSubscription" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "shares" INTEGER NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IpoSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Factory" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 1,
    "invested" DOUBLE PRECISION NOT NULL,
    "readyAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Factory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyLedger" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "note" TEXT,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyLedger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PressRelease" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PressRelease_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GameState" (
    "id" TEXT NOT NULL DEFAULT 'game',
    "marketOpen" BOOLEAN NOT NULL DEFAULT true,
    "closedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GameState_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MarketEvent_companyId_at_idx" ON "MarketEvent"("companyId", "at");

-- CreateIndex
CREATE INDEX "MarketEvent_at_idx" ON "MarketEvent"("at");

-- CreateIndex
CREATE UNIQUE INDEX "IpoSubscription_companyId_userId_key" ON "IpoSubscription"("companyId", "userId");

-- CreateIndex
CREATE INDEX "Factory_companyId_idx" ON "Factory"("companyId");

-- CreateIndex
CREATE INDEX "CompanyLedger_companyId_createdAt_idx" ON "CompanyLedger"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "PressRelease_companyId_createdAt_idx" ON "PressRelease"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "PressRelease_createdAt_idx" ON "PressRelease"("createdAt");

-- CreateIndex
CREATE INDEX "Company_status_idx" ON "Company"("status");

-- CreateIndex
CREATE INDEX "Company_ceoId_idx" ON "Company"("ceoId");

-- AddForeignKey
ALTER TABLE "Company" ADD CONSTRAINT "Company_ceoId_fkey" FOREIGN KEY ("ceoId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketEvent" ADD CONSTRAINT "MarketEvent_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IpoSubscription" ADD CONSTRAINT "IpoSubscription_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IpoSubscription" ADD CONSTRAINT "IpoSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Factory" ADD CONSTRAINT "Factory_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyLedger" ADD CONSTRAINT "CompanyLedger_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PressRelease" ADD CONSTRAINT "PressRelease_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PressRelease" ADD CONSTRAINT "PressRelease_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ── Carry the period-based prices into the live market ───────────────────
-- The old model froze the baseline period (Y0 Q4) at $100 a share whatever
-- was stored, so that rule is applied here too. Prices are now set by each
-- company's fundamentals, so a company's market value becomes its treasury:
-- the price is unchanged, and the CEO has that cash to build factories with.
WITH latest AS (
  SELECT DISTINCT ON ("companyId")
    "companyId",
    CASE WHEN label = 'Y0 Q4' THEN 100 ELSE value END AS price
  FROM "PricePoint"
  ORDER BY "companyId", "createdAt" DESC
),
held AS (
  SELECT "companyId", SUM(shares) AS shares FROM (
    SELECT "companyId", shares FROM "Holding"
    UNION ALL
    SELECT "companyId", shares FROM "FirmHolding"
  ) h
  GROUP BY "companyId"
)
UPDATE "Company" c SET
  "basePrice"         = COALESCE(latest.price, 100),
  "cash"              = COALESCE(latest.price, 100) * GREATEST(100, COALESCE(held.shares, 0)),
  "sharesOutstanding" = GREATEST(100, COALESCE(held.shares, 0))::int,
  "noiseSeed"         = floor(random() * 2147483647)::int,
  "listedAt"          = c."createdAt",
  "priceAnchorAt"     = CURRENT_TIMESTAMP,
  "lastAccruedAt"     = CURRENT_TIMESTAMP
FROM "Company" c2
LEFT JOIN latest ON latest."companyId" = c2.id
LEFT JOIN held ON held."companyId" = c2.id
WHERE c.id = c2.id;

INSERT INTO "CompanyLedger" ("id", "companyId", "kind", "amount", "note")
SELECT 'open_' || id, id, 'GRANT', "cash", 'Opening treasury: market value when the live market started'
FROM "Company";

-- Old price points become chart history.
INSERT INTO "MarketEvent" ("id", "companyId", "at", "kind", "priceBefore", "priceAfter", "basePriceAfter", "fairAfter", "note")
SELECT
  'legacy_' || p.id,
  p."companyId",
  p."createdAt",
  'ADJUST',
  v.price, v.price, v.price, v.price,
  p.label
FROM "PricePoint" p
CROSS JOIN LATERAL (SELECT CASE WHEN p.label = 'Y0 Q4' THEN 100 ELSE p.value END AS price) v;

-- One anchor per company at the moment the live market starts.
INSERT INTO "MarketEvent" ("id", "companyId", "at", "kind", "priceBefore", "priceAfter", "basePriceAfter", "fairAfter", "note")
SELECT 'open_' || id, id, CURRENT_TIMESTAMP, 'ADJUST', "basePrice", "basePrice", "basePrice", "basePrice", 'Live market opened'
FROM "Company";

INSERT INTO "GameState" ("id", "marketOpen", "updatedAt") VALUES ('game', true, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
