import { IsString, IsNotEmpty, IsOptional, MaxLength, IsNumber, Min, Max, IsIn } from 'class-validator';

export const RESTAURANT_SECTIONS = ['FOOD', 'BEAUTY'] as const;
export type RestaurantSection = (typeof RESTAURANT_SECTIONS)[number];

export class CreateRestaurantDto {
  @IsOptional()
  @IsIn(RESTAURANT_SECTIONS)
  section?: RestaurantSection;

  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  slug: string;

  @IsString()
  @IsNotEmpty()
  image: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  address?: string;

  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;

  /** null или пустая строка — без села. */
  @IsOptional()
  @IsString()
  villageId?: string | null;
}
