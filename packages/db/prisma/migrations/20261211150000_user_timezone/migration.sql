-- Household timezone for viewing schedules / bedtime (nullable: existing behaviour until set)
ALTER TABLE "users" ADD COLUMN "timezone" TEXT;
