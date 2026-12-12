-- CreateEnum
CREATE TYPE "VideoEmbedStatus" AS ENUM ('OK', 'UNAVAILABLE');

-- AlterTable
ALTER TABLE "videos"
  ADD COLUMN "embedStatus" "VideoEmbedStatus" NOT NULL DEFAULT 'OK',
  ADD COLUMN "embedErrorKind" TEXT,
  ADD COLUMN "embedCheckedAt" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "refresh_tokens" ADD COLUMN "rotatedAt" TIMESTAMPTZ;
