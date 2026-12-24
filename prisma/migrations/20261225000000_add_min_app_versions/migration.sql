-- AlterTable
ALTER TABLE "settings" ADD COLUMN "min_ios_version" TEXT NOT NULL DEFAULT '1.0.0';
ALTER TABLE "settings" ADD COLUMN "min_android_version" TEXT NOT NULL DEFAULT '1.0.0';
