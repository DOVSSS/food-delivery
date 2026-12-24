import { IsInt, IsOptional, IsString, Matches, Min, ValidateIf } from 'class-validator';

const TIME_HH_MM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const APP_VERSION = /^\d+\.\d+(\.\d+)?$/;

export class UpdateSettingsDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  deliveryFee?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  intraVillageFee?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  serviceFee?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  taxiFee?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  courierPickupFee?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  courierTruckFee?: number;

  /** Пустая строка или null в PATCH — такси без расписания (круглосуточно). */
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsString()
  @Matches(TIME_HH_MM, { message: 'taxiOpenTime must be in HH:mm format' })
  taxiOpenTime?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsString()
  @Matches(TIME_HH_MM, { message: 'taxiCloseTime must be in HH:mm format' })
  taxiCloseTime?: string | null;

  @IsOptional()
  @IsString()
  @Matches(APP_VERSION, { message: 'minIosVersion must be like 1.0.1' })
  minIosVersion?: string;

  @IsOptional()
  @IsString()
  @Matches(APP_VERSION, { message: 'minAndroidVersion must be like 1.0.1' })
  minAndroidVersion?: string;
}