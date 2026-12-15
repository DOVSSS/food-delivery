import { IsBoolean, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export const COURIER_VEHICLE_TYPES = ['CAR', 'PICKUP', 'TRUCK'] as const;
export type CourierVehicleType = (typeof COURIER_VEHICLE_TYPES)[number];

export class CreateCourierOrderDto {
  @IsIn(COURIER_VEHICLE_TYPES)
  vehicleType: CourierVehicleType;

  @IsBoolean()
  outOfVillage: boolean;

  @IsString()
  @IsNotEmpty()
  deliveryAddress: string;

  @IsString()
  @IsNotEmpty()
  destinationAddress: string;

  /** Что везти — обязательно, чтобы курьер понимал объём груза. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  comment: string;

  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  deliveryLat?: number;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  deliveryLng?: number;
}
