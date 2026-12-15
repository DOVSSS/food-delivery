import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export class CreateVillageDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  name: string;

  @IsOptional()
  @IsBoolean()
  isCity?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

export class UpdateVillageDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  name?: string;

  @IsOptional()
  @IsBoolean()
  isCity?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

export class VillageRouteItemDto {
  @IsString()
  @IsNotEmpty()
  villageAId: string;

  @IsString()
  @IsNotEmpty()
  villageBId: string;

  /** null — удалить цену пары (будет общая запасная цена). */
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(0)
  fee: number | null;
}

export class SetVillageRoutesDto {
  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => VillageRouteItemDto)
  routes: VillageRouteItemDto[];
}

export class SetMyVillageDto {
  /** null — сбросить село. */
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @IsNotEmpty()
  villageId: string | null;
}
