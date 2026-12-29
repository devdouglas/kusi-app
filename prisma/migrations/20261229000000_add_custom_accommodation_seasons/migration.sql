-- Custom accommodation-specific seasons, replacing the old fixed
-- LOW/SHOULDER/HIGH enum. Existing rates are migrated into per-accommodation
-- AccommodationSeason rows (named "Low Season" / "Shoulder Season" /
-- "High Season" to match their old display labels) with NO date ranges —
-- the user adds real dates afterwards; nothing is invented here, and no
-- existing rate, room type, meal plan or child bracket is touched.

-- CreateTable
CREATE TABLE "AccommodationSeason" (
    "id" TEXT NOT NULL,
    "accommodationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccommodationSeason_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccommodationSeasonDateRange" (
    "id" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccommodationSeasonDateRange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AccommodationSeason_accommodationId_idx" ON "AccommodationSeason"("accommodationId");

-- CreateIndex
CREATE INDEX "AccommodationSeason_archived_idx" ON "AccommodationSeason"("archived");

-- CreateIndex
CREATE INDEX "AccommodationSeasonDateRange_seasonId_idx" ON "AccommodationSeasonDateRange"("seasonId");

-- AddForeignKey
ALTER TABLE "AccommodationSeason" ADD CONSTRAINT "AccommodationSeason_accommodationId_fkey" FOREIGN KEY ("accommodationId") REFERENCES "Accommodation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccommodationSeasonDateRange" ADD CONSTRAINT "AccommodationSeasonDateRange_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "AccommodationSeason"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: add seasonId nullable first so existing rows can be backfilled
-- before the column is made required.
ALTER TABLE "AccommodationRate" ADD COLUMN "seasonId" TEXT;

-- Data migration: one AccommodationSeason per (accommodation, legacy season
-- value) that actually has at least one rate, named to match the old fixed
-- label exactly. Deterministic ids keep this idempotent-looking and easy to
-- join from the UPDATE below; they're never exposed to users.
INSERT INTO "AccommodationSeason" ("id", "accommodationId", "name", "archived", "sortOrder", "createdAt", "updatedAt")
SELECT
  'legacyseason_' || s."accommodationId" || '_' || s."season"::text,
  s."accommodationId",
  CASE s."season"::text
    WHEN 'LOW' THEN 'Low Season'
    WHEN 'SHOULDER' THEN 'Shoulder Season'
    WHEN 'HIGH' THEN 'High Season'
  END,
  false,
  CASE s."season"::text
    WHEN 'LOW' THEN 0
    WHEN 'SHOULDER' THEN 1
    WHEN 'HIGH' THEN 2
  END,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM (SELECT DISTINCT "accommodationId", "season" FROM "AccommodationRate") AS s;

-- Point every existing rate at its migrated season.
UPDATE "AccommodationRate" ar
SET "seasonId" = 'legacyseason_' || ar."accommodationId" || '_' || ar."season"::text;

-- Now that every row has a seasonId, finish the AccommodationRate change:
-- drop the old enum column/constraint, require seasonId, add its FK and the
-- new uniqueness rule.
DROP INDEX "AccommodationRate_roomTypeId_season_mealPlan_key";

ALTER TABLE "AccommodationRate"
  DROP COLUMN "season",
  ALTER COLUMN "seasonId" SET NOT NULL;

DROP TYPE "Season";

CREATE INDEX "AccommodationRate_seasonId_idx" ON "AccommodationRate"("seasonId");

CREATE UNIQUE INDEX "AccommodationRate_roomTypeId_seasonId_mealPlan_key" ON "AccommodationRate"("roomTypeId", "seasonId", "mealPlan");

ALTER TABLE "AccommodationRate" ADD CONSTRAINT "AccommodationRate_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "AccommodationSeason"("id") ON DELETE CASCADE ON UPDATE CASCADE;
