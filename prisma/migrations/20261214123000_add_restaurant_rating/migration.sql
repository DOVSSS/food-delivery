-- AlterTable
ALTER TABLE "restaurant" ADD COLUMN "rating_sum" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "rating_count" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN "rating" INTEGER,
ADD COLUMN "rated_at" TIMESTAMP(3);
