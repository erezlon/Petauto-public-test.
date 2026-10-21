-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PAID', 'VOID');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CARD_ONLINE', 'CARD_DESK', 'CASH', 'BANK_TRANSFER', 'OTHER');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('OPEN', 'DONE');

-- CreateEnum
CREATE TYPE "TaskKind" AS ENUM ('FOLLOW_UP', 'RECALL', 'CALL', 'OTHER');

-- CreateTable
CREATE TABLE "ClinicBilling" (
    "clinicId" UUID NOT NULL,
    "legalName" TEXT,
    "taxId" TEXT,
    "invoicePrefix" TEXT NOT NULL DEFAULT 'INV',
    "vatRateBps" INTEGER NOT NULL DEFAULT 1800,
    "autoDraftOnVisit" BOOLEAN NOT NULL DEFAULT true,
    "onlinePayments" BOOLEAN NOT NULL DEFAULT true,
    "footerNote" TEXT,
    "nextNumber" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "ClinicBilling_pkey" PRIMARY KEY ("clinicId")
);

-- CreateTable
CREATE TABLE "ClinicPriceItem" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "unitPriceAgorot" INTEGER NOT NULL,
    "vatRateBps" INTEGER NOT NULL DEFAULT 1800,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "ClinicPriceItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "petId" UUID,
    "ownerId" UUID,
    "visitId" UUID,
    "number" INTEGER,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "currency" CHAR(3) NOT NULL DEFAULT 'ILS',
    "subtotalAgorot" INTEGER NOT NULL DEFAULT 0,
    "vatAgorot" INTEGER NOT NULL DEFAULT 0,
    "totalAgorot" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "issuedAt" TIMESTAMPTZ,
    "dueAt" DATE,
    "paidAt" TIMESTAMPTZ,
    "paymentMethod" "PaymentMethod",
    "paymentId" TEXT,
    "remindedAt" TIMESTAMPTZ,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceLine" (
    "id" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "priceItemId" UUID,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPriceAgorot" INTEGER NOT NULL,
    "vatRateBps" INTEGER NOT NULL,
    "totalAgorot" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "InvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicNote" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "bodyEnc" BYTEA NOT NULL,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ,

    CONSTRAINT "ClinicNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicTask" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "petId" UUID,
    "assigneeId" UUID,
    "createdById" UUID NOT NULL,
    "kind" "TaskKind" NOT NULL DEFAULT 'FOLLOW_UP',
    "title" TEXT NOT NULL,
    "details" TEXT,
    "dueAt" DATE,
    "status" "TaskStatus" NOT NULL DEFAULT 'OPEN',
    "doneAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "ClinicTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TriageNote" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "vetId" UUID NOT NULL,
    "descriptionEnc" BYTEA NOT NULL,
    "resultEnc" BYTEA NOT NULL,
    "imageKeys" TEXT[],
    "urgency" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TriageNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClinicPriceItem_clinicId_active_idx" ON "ClinicPriceItem"("clinicId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "ClinicPriceItem_clinicId_code_key" ON "ClinicPriceItem"("clinicId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_visitId_key" ON "Invoice"("visitId");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_paymentId_key" ON "Invoice"("paymentId");

-- CreateIndex
CREATE INDEX "Invoice_clinicId_status_createdAt_idx" ON "Invoice"("clinicId", "status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Invoice_ownerId_status_idx" ON "Invoice"("ownerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_clinicId_number_key" ON "Invoice"("clinicId", "number");

-- CreateIndex
CREATE INDEX "InvoiceLine_invoiceId_idx" ON "InvoiceLine"("invoiceId");

-- CreateIndex
CREATE INDEX "ClinicNote_clinicId_petId_createdAt_idx" ON "ClinicNote"("clinicId", "petId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ClinicTask_clinicId_status_dueAt_idx" ON "ClinicTask"("clinicId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "ClinicTask_assigneeId_status_idx" ON "ClinicTask"("assigneeId", "status");

-- CreateIndex
CREATE INDEX "TriageNote_petId_createdAt_idx" ON "TriageNote"("petId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "TriageNote_clinicId_createdAt_idx" ON "TriageNote"("clinicId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "ClinicBilling" ADD CONSTRAINT "ClinicBilling_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicPriceItem" ADD CONSTRAINT "ClinicPriceItem_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_priceItemId_fkey" FOREIGN KEY ("priceItemId") REFERENCES "ClinicPriceItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicNote" ADD CONSTRAINT "ClinicNote_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicNote" ADD CONSTRAINT "ClinicNote_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicNote" ADD CONSTRAINT "ClinicNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicTask" ADD CONSTRAINT "ClinicTask_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicTask" ADD CONSTRAINT "ClinicTask_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicTask" ADD CONSTRAINT "ClinicTask_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicTask" ADD CONSTRAINT "ClinicTask_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TriageNote" ADD CONSTRAINT "TriageNote_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TriageNote" ADD CONSTRAINT "TriageNote_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TriageNote" ADD CONSTRAINT "TriageNote_vetId_fkey" FOREIGN KEY ("vetId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

