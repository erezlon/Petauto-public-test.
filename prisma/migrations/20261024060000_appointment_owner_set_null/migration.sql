-- ownerId became optional: an erased owner account leaves the appointment without an owner
-- (the pet's custodians still hold it), instead of blocking the erasure.
-- DropForeignKey
ALTER TABLE "Appointment" DROP CONSTRAINT "Appointment_ownerId_fkey";

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
