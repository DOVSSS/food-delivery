// src/order/dto/create-order.dto.ts
import { IsArray, IsBoolean, IsNotEmpty, IsOptional, IsString, Min, Max, ValidateNested, IsInt, IsPositive, IsNumber } from 'class-validator';
import { Type } from 'class-transformer';

export class OrderItemDto {
  @IsString()
  @IsNotEmpty()
  productId: string;

  @IsInt()
  @IsPositive()
  @Min(1)
  quantity: number;
}

export class CreateOrderDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items: OrderItemDto[];

  @IsOptional()
  @IsString()
  deliveryAddress?: string;

  @IsOptional()
  @IsString()
  comment?: string;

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

  /** Клиент заберёт заказ сам: доставка 0, курьеры заказ не видят. */
  @IsOptional()
  @IsBoolean()
  pickup?: boolean;

  /** Заказ в зал ресторана: как самовывоз — без доставки и курьера. */
  @IsOptional()
  @IsBoolean()
  dineIn?: boolean;
}