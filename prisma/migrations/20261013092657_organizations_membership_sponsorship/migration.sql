-- CreateEnum
CREATE TYPE "OrganizationType" AS ENUM ('AMUTA', 'MUNICIPAL', 'OTHER');

-- CreateEnum
CREATE TYPE "OrganizationStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "OrganizationRole" AS ENUM ('ORG_ADMIN', 'ORG_MEMBER');

-- CreateEnum
CREATE TYPE "BillingInterval" AS ENUM ('MONTH', 'YEAR');

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('PENDING', 'ACTIVE', 'LAPSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SponsorshipStatus" AS ENUM ('ACTIVE', 'ENDED', 'ADOPTED');

-- DropForeignKey
ALTER TABLE "Pet" DROP CONSTRAINT "Pet_ownerId_fkey";

-- AlterTable
ALTER TABLE "Pet" ADD COLUMN     "listedForSponsorship" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "organizationId" UUID,
ALTER COLUMN "ownerId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "Organization" (
    "id" UUID NOT NULL,
    "name" JSONB NOT NULL,
    "type" "OrganizationType" NOT NULL,
    "registrationNumber" TEXT,
    "phoneE164" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "website" TEXT,
    "citySlug" TEXT,
    "status" "OrganizationStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationStaff" (
    "organizationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "OrganizationRole" NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrganizationStaff_pkey" PRIMARY KEY ("organizationId","userId")
);

-- CreateTable
CREATE TABLE "MembershipPlan" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "description" JSONB,
    "priceAgorot" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'ILS',
    "interval" "BillingInterval" NOT NULL,
    "species" "Species"[],
    "maxEntryAgeMonths" INTEGER,
    "partnerCode" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "MembershipPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoverageRule" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "serviceCategory" TEXT NOT NULL,
    "coveragePercent" INTEGER NOT NULL,
    "perVisitDeductibleAgorot" INTEGER NOT NULL DEFAULT 0,
    "annualCapAgorot" INTEGER,
    "waitingPeriodDays" INTEGER NOT NULL DEFAULT 0,
    "excludesPreexisting" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CoverageRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PricingRule" (
    "id" UUID NOT NULL,
    "planId" UUID,
    "fromCount" INTEGER NOT NULL,
    "discountPercent" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PricingRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Membership" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "payerUserId" UUID NOT NULL,
    "status" "MembershipStatus" NOT NULL DEFAULT 'PENDING',
    "basePriceAgorot" INTEGER NOT NULL,
    "discountPercent" INTEGER NOT NULL DEFAULT 0,
    "priceAgorot" INTEGER NOT NULL,
    "startsAt" TIMESTAMPTZ,
    "endsAt" TIMESTAMPTZ,
    "renews" BOOLEAN NOT NULL DEFAULT true,
    "partnerCode" TEXT,
    "externalPolicyRef" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sponsorship" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "sponsorUserId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "status" "SponsorshipStatus" NOT NULL DEFAULT 'ACTIVE',
    "startedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMPTZ,

    CONSTRAINT "Sponsorship_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Organization_registrationNumber_key" ON "Organization"("registrationNumber");

-- CreateIndex
CREATE INDEX "OrganizationStaff_userId_idx" ON "OrganizationStaff"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "MembershipPlan_code_key" ON "MembershipPlan"("code");

-- CreateIndex
CREATE UNIQUE INDEX "CoverageRule_planId_serviceCategory_key" ON "CoverageRule"("planId", "serviceCategory");

-- CreateIndex
CREATE INDEX "PricingRule_planId_idx" ON "PricingRule"("planId");

-- CreateIndex
CREATE INDEX "Membership_payerUserId_status_idx" ON "Membership"("payerUserId", "status");

-- CreateIndex
CREATE INDEX "Membership_petId_status_idx" ON "Membership"("petId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Sponsorship_membershipId_key" ON "Sponsorship"("membershipId");

-- CreateIndex
CREATE INDEX "Sponsorship_sponsorUserId_idx" ON "Sponsorship"("sponsorUserId");

-- CreateIndex
CREATE INDEX "Pet_organizationId_idx" ON "Pet"("organizationId");

-- AddForeignKey
ALTER TABLE "Pet" ADD CONSTRAINT "Pet_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pet" ADD CONSTRAINT "Pet_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationStaff" ADD CONSTRAINT "OrganizationStaff_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationStaff" ADD CONSTRAINT "OrganizationStaff_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoverageRule" ADD CONSTRAINT "CoverageRule_planId_fkey" FOREIGN KEY ("planId") REFERENCES "MembershipPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PricingRule" ADD CONSTRAINT "PricingRule_planId_fkey" FOREIGN KEY ("planId") REFERENCES "MembershipPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_planId_fkey" FOREIGN KEY ("planId") REFERENCES "MembershipPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_payerUserId_fkey" FOREIGN KEY ("payerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sponsorship" ADD CONSTRAINT "Sponsorship_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sponsorship" ADD CONSTRAINT "Sponsorship_sponsorUserId_fkey" FOREIGN KEY ("sponsorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sponsorship" ADD CONSTRAINT "Sponsorship_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sponsorship" ADD CONSTRAINT "Sponsorship_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written constraints.
-- A pet is in exactly one person's or one organization's custody.
ALTER TABLE "Pet" ADD CONSTRAINT "Pet_one_custodian" CHECK (("ownerId" IS NULL) <> ("organizationId" IS NULL));
-- Only organization pets can be listed for sponsorship.
ALTER TABLE "Pet" ADD CONSTRAINT "Pet_listing_org_only" CHECK (NOT "listedForSponsorship" OR "organizationId" IS NOT NULL);
-- One live membership per pet; one active sponsorship per pet.
CREATE UNIQUE INDEX "Membership_one_live_per_pet" ON "Membership" ("petId") WHERE status IN ('PENDING', 'ACTIVE');
CREATE UNIQUE INDEX "Sponsorship_one_active_per_pet" ON "Sponsorship" ("petId") WHERE status = 'ACTIVE';
ALTER TABLE "MembershipPlan" ADD CONSTRAINT "MembershipPlan_price" CHECK ("priceAgorot" > 0 AND currency = 'ILS');
ALTER TABLE "CoverageRule" ADD CONSTRAINT "CoverageRule_values" CHECK ("coveragePercent" BETWEEN 0 AND 100 AND "perVisitDeductibleAgorot" >= 0 AND ("annualCapAgorot" IS NULL OR "annualCapAgorot" > 0) AND "waitingPeriodDays" >= 0);
ALTER TABLE "PricingRule" ADD CONSTRAINT "PricingRule_values" CHECK ("fromCount" >= 2 AND "discountPercent" BETWEEN 1 AND 50);
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_price" CHECK ("priceAgorot" > 0 AND "discountPercent" BETWEEN 0 AND 50);
ALTER TABLE "Organization" ADD CONSTRAINT "Organization_name_has_he" CHECK (jsonb_typeof("name"->'he') = 'string');
