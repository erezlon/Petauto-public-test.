-- CreateEnum
CREATE TYPE "LostReportStatus" AS ENUM ('OPEN', 'FOUND', 'CLOSED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "RewardStatus" AS ENUM ('AWAITING_PAYMENT', 'HELD', 'RELEASE_PENDING', 'RELEASED', 'DISPUTED', 'REFUND_PENDING', 'REFUNDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ClaimStatus" AS ENUM ('SUBMITTED', 'ACCEPTED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'RESOLVED_RELEASE', 'RESOLVED_REFUND', 'NOTED');

-- CreateTable
CREATE TABLE "LostPetReport" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "status" "LostReportStatus" NOT NULL DEFAULT 'OPEN',
    "lastSeenAt" TIMESTAMPTZ NOT NULL,
    "lastSeenLocation" geography(Point, 4326) NOT NULL,
    "description" TEXT,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "closedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "LostPetReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reward" (
    "id" UUID NOT NULL,
    "reportId" UUID NOT NULL,
    "amountAgorot" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'ILS',
    "status" "RewardStatus" NOT NULL DEFAULT 'AWAITING_PAYMENT',
    "provider" TEXT NOT NULL,
    "paymentId" TEXT,
    "chargeId" TEXT,
    "transferId" TEXT,
    "refundId" TEXT,
    "awardedClaimId" UUID,
    "heldAt" TIMESTAMPTZ,
    "releaseEligibleAt" TIMESTAMPTZ,
    "refundEligibleAt" TIMESTAMPTZ,
    "releasedAt" TIMESTAMPTZ,
    "refundedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "Reward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RewardEvent" (
    "id" UUID NOT NULL,
    "rewardId" UUID NOT NULL,
    "fromStatus" TEXT NOT NULL,
    "toStatus" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "actorId" UUID,
    "detail" TEXT,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RewardEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinderClaim" (
    "id" UUID NOT NULL,
    "reportId" UUID NOT NULL,
    "finderId" UUID NOT NULL,
    "status" "ClaimStatus" NOT NULL DEFAULT 'SUBMITTED',
    "message" TEXT,
    "contactPhone" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMPTZ,

    CONSTRAINT "FinderClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayoutAccount" (
    "userId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "payoutsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "detailsSubmitted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "PayoutAccount_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "RewardDispute" (
    "id" UUID NOT NULL,
    "rewardId" UUID NOT NULL,
    "openedById" UUID,
    "reason" TEXT NOT NULL,
    "status" "DisputeStatus" NOT NULL DEFAULT 'OPEN',
    "resolutionNote" TEXT,
    "resolvedById" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ,

    CONSTRAINT "RewardDispute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentEvent" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "receivedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMPTZ,
    "error" TEXT,

    CONSTRAINT "PaymentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LostPetReport_lastSeenLocation_idx" ON "LostPetReport" USING GIST ("lastSeenLocation");

-- CreateIndex
CREATE INDEX "LostPetReport_status_expiresAt_idx" ON "LostPetReport"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Reward_reportId_key" ON "Reward"("reportId");

-- CreateIndex
CREATE UNIQUE INDEX "Reward_paymentId_key" ON "Reward"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "Reward_transferId_key" ON "Reward"("transferId");

-- CreateIndex
CREATE UNIQUE INDEX "Reward_refundId_key" ON "Reward"("refundId");

-- CreateIndex
CREATE UNIQUE INDEX "Reward_awardedClaimId_key" ON "Reward"("awardedClaimId");

-- CreateIndex
CREATE INDEX "Reward_status_idx" ON "Reward"("status");

-- CreateIndex
CREATE INDEX "RewardEvent_rewardId_at_idx" ON "RewardEvent"("rewardId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "FinderClaim_reportId_finderId_key" ON "FinderClaim"("reportId", "finderId");

-- CreateIndex
CREATE UNIQUE INDEX "PayoutAccount_accountId_key" ON "PayoutAccount"("accountId");

-- CreateIndex
CREATE INDEX "RewardDispute_status_idx" ON "RewardDispute"("status");

-- AddForeignKey
ALTER TABLE "LostPetReport" ADD CONSTRAINT "LostPetReport_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LostPetReport" ADD CONSTRAINT "LostPetReport_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reward" ADD CONSTRAINT "Reward_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "LostPetReport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RewardEvent" ADD CONSTRAINT "RewardEvent_rewardId_fkey" FOREIGN KEY ("rewardId") REFERENCES "Reward"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinderClaim" ADD CONSTRAINT "FinderClaim_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "LostPetReport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinderClaim" ADD CONSTRAINT "FinderClaim_finderId_fkey" FOREIGN KEY ("finderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayoutAccount" ADD CONSTRAINT "PayoutAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RewardDispute" ADD CONSTRAINT "RewardDispute_rewardId_fkey" FOREIGN KEY ("rewardId") REFERENCES "Reward"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RewardDispute" ADD CONSTRAINT "RewardDispute_openedById_fkey" FOREIGN KEY ("openedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-written constraints.
-- One open report per pet; one open dispute per reward.
CREATE UNIQUE INDEX "LostPetReport_one_open" ON "LostPetReport" ("petId") WHERE status = 'OPEN';
CREATE UNIQUE INDEX "RewardDispute_one_open" ON "RewardDispute" ("rewardId") WHERE status = 'OPEN';
-- Reward amount bounds (₪50–₪10,000) and currency.
ALTER TABLE "Reward" ADD CONSTRAINT "Reward_amount_bounds" CHECK ("amountAgorot" BETWEEN 5000 AND 1000000);
ALTER TABLE "Reward" ADD CONSTRAINT "Reward_currency_ils" CHECK (currency = 'ILS');
-- Money can only leave once: released and refunded are mutually exclusive.
ALTER TABLE "Reward" ADD CONSTRAINT "Reward_single_outcome" CHECK (NOT ("transferId" IS NOT NULL AND "refundId" IS NOT NULL));
-- The ledger is append-only.
CREATE FUNCTION petauto_reward_event_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'RewardEvent is append-only' USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER "RewardEvent_append_only" BEFORE UPDATE OR DELETE ON "RewardEvent" FOR EACH ROW EXECUTE FUNCTION petauto_reward_event_append_only();
