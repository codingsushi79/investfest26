-- Companies are run by owners the operator assigns by email, possibly
-- several per company, instead of a single CEO account.
CREATE TABLE "CompanyOwner" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyOwner_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CompanyOwner_email_key" ON "CompanyOwner"("email");
CREATE INDEX "CompanyOwner_companyId_idx" ON "CompanyOwner"("companyId");
ALTER TABLE "CompanyOwner" ADD CONSTRAINT "CompanyOwner_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Anyone already set as a CEO becomes an owner, by their email.
INSERT INTO "CompanyOwner" ("id", "companyId", "email")
SELECT DISTINCT ON (lower(u.email)) 'ceo_' || c.id || '_' || u.id, c.id, lower(u.email)
FROM "Company" c
JOIN "User" u ON u.id = c."ceoId"
WHERE u.email IS NOT NULL
ORDER BY lower(u.email), c."createdAt";

ALTER TABLE "Company" DROP CONSTRAINT "Company_ceoId_fkey";
DROP INDEX "Company_ceoId_idx";

-- Listing is game-wide now, so a per-company minimum raise no longer applies.
ALTER TABLE "Company" DROP COLUMN "ceoId",
DROP COLUMN "ipoMinRaise",
ALTER COLUMN "status" SET DEFAULT 'PRE_IPO';

ALTER TABLE "GameState" ADD COLUMN     "launchedAt" TIMESTAMP(3),
ADD COLUMN     "phase" TEXT NOT NULL DEFAULT 'IPO';

-- Every company goes public at the same moment. A game where nobody holds a
-- share yet is put back into that shared IPO, with every company taking
-- subscriptions at its offer price. A game already under way keeps trading.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Holding" WHERE shares > 0)
     OR EXISTS (SELECT 1 FROM "FirmHolding" WHERE shares > 0)
     OR EXISTS (SELECT 1 FROM "IpoSubscription") THEN
    UPDATE "GameState" SET "phase" = 'LIVE', "launchedAt" = CURRENT_TIMESTAMP;
  ELSE
    DELETE FROM "Factory";
    DELETE FROM "CompanyLedger";
    DELETE FROM "MarketEvent";
    UPDATE "Company" SET
      "status" = 'PRE_IPO',
      "ipoPrice" = COALESCE("ipoPrice", 10),
      "basePrice" = COALESCE("ipoPrice", 10),
      "cash" = 0,
      "sharesOutstanding" = 0,
      "lifetimeRevenue" = 0,
      "listedAt" = NULL,
      "isHalted" = false,
      "priceAnchorAt" = CURRENT_TIMESTAMP,
      "lastAccruedAt" = CURRENT_TIMESTAMP;
    INSERT INTO "GameState" ("id", "phase", "marketOpen", "updatedAt")
    VALUES ('game', 'IPO', true, CURRENT_TIMESTAMP)
    ON CONFLICT ("id") DO UPDATE SET "phase" = 'IPO', "launchedAt" = NULL, "marketOpen" = true, "closedAt" = NULL;
  END IF;
END $$;
