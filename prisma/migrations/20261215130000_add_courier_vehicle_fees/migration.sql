-- Courier call: separate in-village prices for pickup and flatbed truck (car uses taxi_fee)
ALTER TABLE "settings" ADD COLUMN "courier_pickup_fee" INTEGER NOT NULL DEFAULT 300;
ALTER TABLE "settings" ADD COLUMN "courier_truck_fee" INTEGER NOT NULL DEFAULT 500;
