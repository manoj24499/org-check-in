-- When an employee withdrew a leave request; drives the admin alert for an approved leave given back.
ALTER TABLE "TimeOffRequest" ADD COLUMN "cancelledAt" TIMESTAMP(3);
