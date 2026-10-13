-- CreateEnum
CREATE TYPE "GrantKind" AS ENUM ('OWNER', 'EMERGENCY');

-- CreateEnum
CREATE TYPE "EmergencyReview" AS ENUM ('APPROPRIATE', 'INAPPROPRIATE');

-- AlterTable
ALTER TABLE "Pet" ADD COLUMN     "emergencyAccessAllowed" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "PetAccessGrant" ADD COLUMN     "kind" "GrantKind" NOT NULL DEFAULT 'OWNER',
ADD COLUMN     "reasonEnc" BYTEA,
ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "reviewOutcome" "EmergencyReview",
ADD COLUMN     "reviewedAt" TIMESTAMPTZ,
ADD COLUMN     "reviewedById" UUID;

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "readAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
