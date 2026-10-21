-- AlterTable
ALTER TABLE "Clinic" ADD COLUMN     "countryCode" CHAR(2) NOT NULL DEFAULT 'IL',
ADD COLUMN     "timeZone" TEXT NOT NULL DEFAULT 'Asia/Jerusalem';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "country" CHAR(2) NOT NULL DEFAULT 'IL',
ADD COLUMN     "currency" CHAR(3) NOT NULL DEFAULT 'ILS';

