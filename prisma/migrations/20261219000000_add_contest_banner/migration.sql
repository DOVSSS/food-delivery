-- AlterTable
ALTER TABLE "settings" ADD COLUMN "contest_banner_path" TEXT;
ALTER TABLE "settings" ADD COLUMN "contest_enabled" BOOLEAN NOT NULL DEFAULT true;
