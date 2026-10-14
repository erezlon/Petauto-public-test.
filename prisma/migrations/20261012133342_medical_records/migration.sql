-- CreateEnum
CREATE TYPE "VisitStatus" AS ENUM ('FINAL', 'AMENDED', 'ENTERED_IN_ERROR');

-- CreateEnum
CREATE TYPE "AttachmentStatus" AS ENUM ('PENDING_UPLOAD', 'READY', 'REJECTED');

-- CreateEnum
CREATE TYPE "AuditOutcome" AS ENUM ('ALLOWED', 'DENIED');

-- CreateTable
CREATE TABLE "PetDataKey" (
    "petId" UUID NOT NULL,
    "encryptedDek" BYTEA NOT NULL,
    "kmsKeyId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PetDataKey_pkey" PRIMARY KEY ("petId")
);

-- CreateTable
CREATE TABLE "PetAccessGrant" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "grantedById" UUID NOT NULL,
    "canWrite" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMPTZ,
    "revokedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PetAccessGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Visit" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "vetId" UUID NOT NULL,
    "visitedAt" TIMESTAMPTZ NOT NULL,
    "status" "VisitStatus" NOT NULL DEFAULT 'FINAL',
    "supersedesId" UUID,
    "reasonEnc" BYTEA,
    "diagnosisEnc" BYTEA,
    "treatmentEnc" BYTEA,
    "notesEnc" BYTEA,
    "changeReasonEnc" BYTEA,
    "statusReasonEnc" BYTEA,
    "weightGrams" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "statusAt" TIMESTAMPTZ,

    CONSTRAINT "Visit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vaccination" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "visitId" UUID NOT NULL,
    "vaccineCode" TEXT NOT NULL,
    "productName" TEXT,
    "batchNumber" TEXT,
    "administeredAt" TIMESTAMPTZ NOT NULL,
    "nextDueAt" TIMESTAMPTZ,

    CONSTRAINT "Vaccination_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Attachment" (
    "id" UUID NOT NULL,
    "visitId" UUID NOT NULL,
    "s3Key" TEXT NOT NULL,
    "fileNameEnc" BYTEA NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "status" "AttachmentStatus" NOT NULL DEFAULT 'PENDING_UPLOAD',
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMPTZ,

    CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "actorId" UUID,
    "actorRole" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "outcome" "AuditOutcome" NOT NULL,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT,
    "petId" UUID,
    "clinicId" UUID,
    "requestId" TEXT,
    "ip" TEXT,
    "userAgent" TEXT,
    "reason" TEXT,
    "prevHash" TEXT,
    "hash" TEXT NOT NULL,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PetAccessGrant_petId_clinicId_idx" ON "PetAccessGrant"("petId", "clinicId");

-- CreateIndex
CREATE INDEX "PetAccessGrant_clinicId_idx" ON "PetAccessGrant"("clinicId");

-- CreateIndex
CREATE UNIQUE INDEX "Visit_supersedesId_key" ON "Visit"("supersedesId");

-- CreateIndex
CREATE INDEX "Visit_petId_visitedAt_idx" ON "Visit"("petId", "visitedAt" DESC);

-- CreateIndex
CREATE INDEX "Visit_clinicId_idx" ON "Visit"("clinicId");

-- CreateIndex
CREATE INDEX "Vaccination_petId_vaccineCode_idx" ON "Vaccination"("petId", "vaccineCode");

-- CreateIndex
CREATE INDEX "Vaccination_visitId_idx" ON "Vaccination"("visitId");

-- CreateIndex
CREATE UNIQUE INDEX "Attachment_s3Key_key" ON "Attachment"("s3Key");

-- CreateIndex
CREATE INDEX "Attachment_visitId_idx" ON "Attachment"("visitId");

-- CreateIndex
CREATE INDEX "AuditLog_petId_at_idx" ON "AuditLog"("petId", "at");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_at_idx" ON "AuditLog"("actorId", "at");

-- AddForeignKey
ALTER TABLE "PetDataKey" ADD CONSTRAINT "PetDataKey_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetAccessGrant" ADD CONSTRAINT "PetAccessGrant_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetAccessGrant" ADD CONSTRAINT "PetAccessGrant_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetAccessGrant" ADD CONSTRAINT "PetAccessGrant_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_vetId_fkey" FOREIGN KEY ("vetId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_supersedesId_fkey" FOREIGN KEY ("supersedesId") REFERENCES "Visit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vaccination" ADD CONSTRAINT "Vaccination_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vaccination" ADD CONSTRAINT "Vaccination_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ───────────── Hand-written: integrity rules Prisma cannot express ─────────────

-- At most one active (unrevoked) grant per pet and clinic.
CREATE UNIQUE INDEX "PetAccessGrant_one_active" ON "PetAccessGrant" ("petId", "clinicId") WHERE "revokedAt" IS NULL;

-- Visits are append-only clinical records: content is immutable and rows are
-- never deleted. Only the status transitions FINAL -> AMENDED / ENTERED_IN_ERROR
-- (with statusAt) are allowed.
CREATE FUNCTION petauto_visit_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Visit rows cannot be deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (NEW."petId", NEW."clinicId", NEW."vetId", NEW."visitedAt", NEW."supersedesId", NEW."reasonEnc", NEW."diagnosisEnc",
      NEW."treatmentEnc", NEW."notesEnc", NEW."changeReasonEnc", NEW."weightGrams", NEW."createdAt")
     IS DISTINCT FROM
     (OLD."petId", OLD."clinicId", OLD."vetId", OLD."visitedAt", OLD."supersedesId", OLD."reasonEnc", OLD."diagnosisEnc",
      OLD."treatmentEnc", OLD."notesEnc", OLD."changeReasonEnc", OLD."weightGrams", OLD."createdAt") THEN
    RAISE EXCEPTION 'Visit content is immutable; create an amendment' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status <> 'FINAL' AND (NEW.status, NEW."statusAt", NEW."statusReasonEnc")
                              IS DISTINCT FROM (OLD.status, OLD."statusAt", OLD."statusReasonEnc") THEN
    RAISE EXCEPTION 'Visit status % is final', OLD.status USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status = 'FINAL' AND NEW.status = 'FINAL'
     AND (NEW."statusAt", NEW."statusReasonEnc") IS DISTINCT FROM (OLD."statusAt", OLD."statusReasonEnc") THEN
    RAISE EXCEPTION 'Status fields change only with the status' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Visit_immutable" BEFORE UPDATE OR DELETE ON "Visit" FOR EACH ROW EXECUTE FUNCTION petauto_visit_immutable();

-- The audit log is append-only. (In AWS the app's DB role additionally gets
-- only INSERT/SELECT on it; this trigger also stops a superuser's mistakes.)
CREATE FUNCTION petauto_audit_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'AuditLog is append-only' USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER "AuditLog_append_only" BEFORE UPDATE OR DELETE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION petauto_audit_append_only();

ALTER TABLE "Visit" ADD CONSTRAINT "Visit_weight_positive" CHECK ("weightGrams" IS NULL OR "weightGrams" > 0);
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_size_positive" CHECK ("sizeBytes" > 0);
