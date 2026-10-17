-- CreateEnum
CREATE TYPE "CareKind" AS ENUM ('MEDICATION', 'FLEA_TICK', 'DEWORMING', 'GROOMING', 'NAILS', 'DENTAL', 'OTHER');

-- CreateTable
CREATE TABLE "PetWeight" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "grams" INTEGER NOT NULL,
    "measuredAt" DATE NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PetWeight_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CareReminder" (
    "id" UUID NOT NULL,
    "petId" UUID NOT NULL,
    "kind" "CareKind" NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "everyDays" INTEGER,
    "nextDueAt" DATE NOT NULL,
    "lastDoneAt" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CareReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PetWeight_petId_measuredAt_idx" ON "PetWeight"("petId", "measuredAt");

-- CreateIndex
CREATE INDEX "CareReminder_petId_nextDueAt_idx" ON "CareReminder"("petId", "nextDueAt");

-- AddForeignKey
ALTER TABLE "PetWeight" ADD CONSTRAINT "PetWeight_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CareReminder" ADD CONSTRAINT "CareReminder_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Hand-written checks
ALTER TABLE "PetWeight" ADD CONSTRAINT "PetWeight_grams_range" CHECK ("grams" > 0 AND "grams" <= 200000);
ALTER TABLE "CareReminder" ADD CONSTRAINT "CareReminder_everyDays_range" CHECK ("everyDays" IS NULL OR "everyDays" BETWEEN 1 AND 730);
