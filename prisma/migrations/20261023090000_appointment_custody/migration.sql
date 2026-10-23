-- Pets held by an organization have no owner account: the appointment then has no owner,
-- and who booked it (desk or online) is stored instead of being inferred from the owner.
ALTER TABLE "Appointment" ALTER COLUMN "ownerId" DROP NOT NULL;
ALTER TABLE "Appointment" ADD COLUMN "bookedByStaff" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Appointment" SET "bookedByStaff" = true WHERE "bookedById" <> "ownerId";
