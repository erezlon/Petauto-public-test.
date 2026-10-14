-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "postgis";

-- CreateEnum
CREATE TYPE "ClinicStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ClinicRole" AS ENUM ('VET', 'CLINIC_ADMIN');

-- CreateTable
CREATE TABLE "Clinic" (
    "id" UUID NOT NULL,
    "name" JSONB NOT NULL,
    "address" JSONB NOT NULL,
    "citySlug" TEXT NOT NULL,
    "cityName" JSONB NOT NULL,
    "phoneE164" TEXT NOT NULL,
    "email" TEXT,
    "website" TEXT,
    "location" geography(Point, 4326) NOT NULL,
    "is24h" BOOLEAN NOT NULL DEFAULT false,
    "status" "ClinicStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "deletedAt" TIMESTAMPTZ,

    CONSTRAINT "Clinic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicHours" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "dayOfWeek" SMALLINT NOT NULL,
    "opensAt" CHAR(5) NOT NULL,
    "closesAt" CHAR(5) NOT NULL,

    CONSTRAINT "ClinicHours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicSpecialHours" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "closed" BOOLEAN NOT NULL DEFAULT false,
    "opensAt" CHAR(5),
    "closesAt" CHAR(5),
    "note" JSONB,

    CONSTRAINT "ClinicSpecialHours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Service" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "category" TEXT NOT NULL,

    CONSTRAINT "Service_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicService" (
    "clinicId" UUID NOT NULL,
    "serviceId" UUID NOT NULL,
    "priceFromAgorot" INTEGER,

    CONSTRAINT "ClinicService_pkey" PRIMARY KEY ("clinicId","serviceId")
);

-- CreateTable
CREATE TABLE "ClinicStaff" (
    "clinicId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "ClinicRole" NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClinicStaff_pkey" PRIMARY KEY ("clinicId","userId","role")
);

-- CreateIndex
CREATE INDEX "Clinic_location_idx" ON "Clinic" USING GIST ("location");

-- CreateIndex
CREATE INDEX "Clinic_citySlug_idx" ON "Clinic"("citySlug");

-- CreateIndex
CREATE INDEX "ClinicHours_clinicId_dayOfWeek_idx" ON "ClinicHours"("clinicId", "dayOfWeek");

-- CreateIndex
CREATE INDEX "ClinicSpecialHours_clinicId_date_idx" ON "ClinicSpecialHours"("clinicId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Service_code_key" ON "Service"("code");

-- CreateIndex
CREATE INDEX "ClinicService_serviceId_idx" ON "ClinicService"("serviceId");

-- CreateIndex
CREATE INDEX "ClinicStaff_userId_idx" ON "ClinicStaff"("userId");

-- AddForeignKey
ALTER TABLE "ClinicHours" ADD CONSTRAINT "ClinicHours_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicSpecialHours" ADD CONSTRAINT "ClinicSpecialHours_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicService" ADD CONSTRAINT "ClinicService_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicService" ADD CONSTRAINT "ClinicService_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicStaff" ADD CONSTRAINT "ClinicStaff_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicStaff" ADD CONSTRAINT "ClinicStaff_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written constraints (Prisma cannot express CHECK constraints).
ALTER TABLE "ClinicHours" ADD CONSTRAINT "ClinicHours_day_range" CHECK ("dayOfWeek" BETWEEN 0 AND 6);
ALTER TABLE "ClinicHours" ADD CONSTRAINT "ClinicHours_time_format"
  CHECK ("opensAt" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "closesAt" ~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$' AND "opensAt" < "closesAt");
ALTER TABLE "ClinicSpecialHours" ADD CONSTRAINT "ClinicSpecialHours_shape"
  CHECK (("closed" AND "opensAt" IS NULL AND "closesAt" IS NULL)
      OR (NOT "closed" AND "opensAt" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
                       AND "closesAt" ~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$'
                       AND "opensAt" < "closesAt"));
ALTER TABLE "ClinicService" ADD CONSTRAINT "ClinicService_price_nonneg" CHECK ("priceFromAgorot" IS NULL OR "priceFromAgorot" >= 0);
ALTER TABLE "Clinic" ADD CONSTRAINT "Clinic_city_slug" CHECK ("citySlug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
ALTER TABLE "Clinic" ADD CONSTRAINT "Clinic_name_has_he" CHECK (jsonb_typeof("name"->'he') = 'string');
