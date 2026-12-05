-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "PlaylistImportStatus" AS ENUM ('QUEUED', 'PROCESSING', 'PAUSED', 'CANCELLED', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "NotificationFrequency" AS ENUM ('INSTANT', 'DAILY', 'WEEKLY');

-- AlterTable: users
ALTER TABLE "users" ADD COLUMN "status" "UserStatus" NOT NULL DEFAULT 'PENDING';
UPDATE "users" SET "status" = 'ACTIVE' WHERE "emailVerified" = true;
CREATE INDEX "users_status_idx" ON "users"("status");

-- AlterTable: child_profiles
ALTER TABLE "child_profiles"
  ADD COLUMN "search_disabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "bedtime_start" TEXT,
  ADD COLUMN "bedtime_end" TEXT,
  ADD COLUMN "break_interval_min" INTEGER,
  ADD COLUMN "break_duration_min" INTEGER;

-- AlterTable: videos
ALTER TABLE "videos"
  ADD COLUMN "channelName" TEXT,
  ADD COLUMN "channelId" TEXT;
CREATE INDEX "videos_channelId_idx" ON "videos"("channelId");

-- AlterTable: watch_history
ALTER TABLE "watch_history"
  ADD COLUMN "device_type" TEXT,
  ADD COLUMN "device_name" TEXT,
  ADD COLUMN "action_type" TEXT NOT NULL DEFAULT 'WATCH',
  ADD COLUMN "metadata" JSONB;
CREATE INDEX "watch_history_videoId_idx" ON "watch_history"("videoId");

-- AlterTable: notifications
ALTER TABLE "notifications" ADD COLUMN "digest_sent_at" TIMESTAMP(3);
CREATE INDEX "notifications_userId_createdAt_idx" ON "notifications"("userId", "createdAt");

-- CreateTable: email_verification_tokens
CREATE TABLE "email_verification_tokens" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "email_verification_tokens_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "email_verification_tokens_tokenHash_key" ON "email_verification_tokens"("tokenHash");
CREATE INDEX "email_verification_tokens_userId_createdAt_idx" ON "email_verification_tokens"("userId", "createdAt");
CREATE INDEX "email_verification_tokens_expiresAt_idx" ON "email_verification_tokens"("expiresAt");
ALTER TABLE "email_verification_tokens" ADD CONSTRAINT "email_verification_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: playlist_import_jobs
CREATE TABLE "playlist_import_jobs" (
  "id" UUID NOT NULL,
  "playlistId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "externalUrl" TEXT NOT NULL,
  "sourceSlug" TEXT,
  "status" "PlaylistImportStatus" NOT NULL DEFAULT 'QUEUED',
  "totalVideos" INTEGER NOT NULL DEFAULT 0,
  "processedVideos" INTEGER NOT NULL DEFAULT 0,
  "importedVideos" INTEGER NOT NULL DEFAULT 0,
  "skippedVideos" INTEGER NOT NULL DEFAULT 0,
  "duplicateVideos" INTEGER NOT NULL DEFAULT 0,
  "failedVideos" INTEGER NOT NULL DEFAULT 0,
  "batchSize" INTEGER NOT NULL DEFAULT 25,
  "nextCursor" TEXT,
  "errors" JSONB,
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "playlist_import_jobs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "playlist_import_jobs_playlistId_createdAt_idx" ON "playlist_import_jobs"("playlistId", "createdAt");
CREATE INDEX "playlist_import_jobs_userId_status_idx" ON "playlist_import_jobs"("userId", "status");
ALTER TABLE "playlist_import_jobs" ADD CONSTRAINT "playlist_import_jobs_playlistId_fkey" FOREIGN KEY ("playlistId") REFERENCES "playlists"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "playlist_import_jobs" ADD CONSTRAINT "playlist_import_jobs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: child_activity_events
CREATE TABLE "child_activity_events" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "profileId" UUID NOT NULL,
  "videoId" UUID,
  "action_type" TEXT NOT NULL,
  "device_type" TEXT,
  "device_name" TEXT,
  "details" JSONB,
  "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "child_activity_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "child_activity_events_userId_occurred_at_idx" ON "child_activity_events"("userId", "occurred_at");
CREATE INDEX "child_activity_events_profileId_occurred_at_idx" ON "child_activity_events"("profileId", "occurred_at");
CREATE INDEX "child_activity_events_action_type_idx" ON "child_activity_events"("action_type");
ALTER TABLE "child_activity_events" ADD CONSTRAINT "child_activity_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "child_activity_events" ADD CONSTRAINT "child_activity_events_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "child_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "child_activity_events" ADD CONSTRAINT "child_activity_events_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "videos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable: notification_preferences
CREATE TABLE "notification_preferences" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "event_type" TEXT NOT NULL,
  "in_app_enabled" BOOLEAN NOT NULL DEFAULT true,
  "email_enabled" BOOLEAN NOT NULL DEFAULT false,
  "push_enabled" BOOLEAN NOT NULL DEFAULT true,
  "frequency" "NotificationFrequency" NOT NULL DEFAULT 'INSTANT',
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "notification_preferences_userId_event_type_key" ON "notification_preferences"("userId", "event_type");
CREATE INDEX "notification_preferences_userId_idx" ON "notification_preferences"("userId");
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: tv_sessions
CREATE TABLE "tv_sessions" (
  "id" UUID NOT NULL,
  "userId" UUID,
  "pairing_code" TEXT NOT NULL,
  "device_name" TEXT NOT NULL DEFAULT 'TV NourPlay',
  "status" TEXT NOT NULL DEFAULT 'WAITING',
  "current_video_id" UUID,
  "queue" JSONB NOT NULL DEFAULT '[]',
  "playback_state" JSONB,
  "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "tv_sessions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tv_sessions_pairing_code_key" ON "tv_sessions"("pairing_code");
CREATE INDEX "tv_sessions_userId_idx" ON "tv_sessions"("userId");
CREATE INDEX "tv_sessions_expires_at_idx" ON "tv_sessions"("expires_at");
ALTER TABLE "tv_sessions" ADD CONSTRAINT "tv_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: classrooms
CREATE TABLE "classrooms" (
  "id" UUID NOT NULL,
  "teacher_id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "age_group" "AgeGroup",
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "classrooms_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "classrooms_teacher_id_idx" ON "classrooms"("teacher_id");
ALTER TABLE "classrooms" ADD CONSTRAINT "classrooms_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: classroom_members
CREATE TABLE "classroom_members" (
  "classroom_id" UUID NOT NULL,
  "profile_id" UUID NOT NULL,
  "added_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "classroom_members_pkey" PRIMARY KEY ("classroom_id","profile_id")
);
ALTER TABLE "classroom_members" ADD CONSTRAINT "classroom_members_classroom_id_fkey" FOREIGN KEY ("classroom_id") REFERENCES "classrooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "classroom_members" ADD CONSTRAINT "classroom_members_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "child_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
