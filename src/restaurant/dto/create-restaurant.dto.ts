import { IsString, IsNotEmpty, IsOptional, MaxLength } from 'class-validator';

export class CreateRestaurantDto {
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
}
