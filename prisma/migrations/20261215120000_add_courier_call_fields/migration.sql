-- Courier call orders (type COURIER): vehicle type and out-of-village (negotiable price)
ALTER TABLE "orders" ADD COLUMN "vehicle_type" TEXT;
ALTER TABLE "orders" ADD COLUMN "out_of_village" BOOLEAN NOT NULL DEFAULT false;
