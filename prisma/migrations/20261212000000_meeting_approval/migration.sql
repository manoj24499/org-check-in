-- Meetings now need an admin's approval before their time counts as worked hours.
CREATE TYPE "MeetingStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

ALTER TABLE "Meeting" ADD COLUMN "status" "MeetingStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "reviewedAt" TIMESTAMP(3),
  ADD COLUMN "reviewedByName" TEXT;
