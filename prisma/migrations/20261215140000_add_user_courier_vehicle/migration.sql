-- Courier vehicle: CAR gets food/taxi/car courier calls, PICKUP and TRUCK get only their courier calls
ALTER TABLE "users" ADD COLUMN "courier_vehicle" TEXT NOT NULL DEFAULT 'CAR';
