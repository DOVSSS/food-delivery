ALTER TABLE "service_fee_settlements" ADD COLUMN "restaurant_id" TEXT;
ALTER TABLE "service_fee_settlements" ADD COLUMN "restaurant_name" TEXT;

CREATE INDEX "service_fee_settlements_restaurant_id_idx" ON "service_fee_settlements"("restaurant_id");

ALTER TABLE "service_fee_settlements"
  ADD CONSTRAINT "service_fee_settlements_restaurant_id_fkey"
  FOREIGN KEY ("restaurant_id") REFERENCES "restaurant"("id") ON DELETE SET NULL ON UPDATE CASCADE;