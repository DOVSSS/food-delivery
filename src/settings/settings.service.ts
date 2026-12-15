import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { isRestaurantOpen } from '../restaurant/restaurant-hours.util';
import { UpdateSettingsDto } from './dto/update-settings.dto';

@Injectable()
export class SettingsService {
  constructor(private prisma: PrismaService) {}

  private format(settings: {
    id: string;
    deliveryFee: number;
    intraVillageFee: number;
    serviceFee: number;
    taxiFee: number;
    courierPickupFee: number;
    courierTruckFee: number;
    taxiOpenTime?: string | null;
    taxiCloseTime?: string | null;
  }) {
    const taxiOpenTime = settings.taxiOpenTime ?? null;
    const taxiCloseTime = settings.taxiCloseTime ?? null;
    return {
      id: settings.id,
      deliveryFee: settings.deliveryFee,
      intraVillageFee: settings.intraVillageFee,
      serviceFee: settings.serviceFee,
      taxiFee: settings.taxiFee,
      courierPickupFee: settings.courierPickupFee,
      courierTruckFee: settings.courierTruckFee,
      taxiOpenTime,
      taxiCloseTime,
      taxiIsOpen: isRestaurantOpen(taxiOpenTime, taxiCloseTime),
    };
  }

  private parseTaxiHours(dto: UpdateSettingsDto) {
    const open =
      dto.taxiOpenTime === '' || dto.taxiOpenTime === undefined
        ? null
        : dto.taxiOpenTime;
    const close =
      dto.taxiCloseTime === '' || dto.taxiCloseTime === undefined
        ? null
        : dto.taxiCloseTime;

    if ((open && !close) || (!open && close)) {
      throw new BadRequestException(
        'Укажите время начала и окончания работы такси или оставьте оба поля пустыми',
      );
    }

    return { open, close };
  }

  private buildUpdateData(
    dto: UpdateSettingsDto,
    hours: { open: string | null; close: string | null },
  ): Prisma.SettingsUpdateInput {
    const data: Prisma.SettingsUpdateInput = {};

    if (dto.deliveryFee !== undefined) data.deliveryFee = dto.deliveryFee;
    if (dto.intraVillageFee !== undefined) data.intraVillageFee = dto.intraVillageFee;
    if (dto.serviceFee !== undefined) data.serviceFee = dto.serviceFee;
    if (dto.taxiFee !== undefined) data.taxiFee = dto.taxiFee;
    if (dto.courierPickupFee !== undefined) data.courierPickupFee = dto.courierPickupFee;
    if (dto.courierTruckFee !== undefined) data.courierTruckFee = dto.courierTruckFee;
    if (dto.taxiOpenTime !== undefined) data.taxiOpenTime = hours.open;
    if (dto.taxiCloseTime !== undefined) data.taxiCloseTime = hours.close;

    return data;
  }

  async get() {
    let settings = await this.prisma.settings.findUnique({
      where: { id: 'default' },
    });

    if (!settings) {
      settings = await this.prisma.settings.create({
        data: { id: 'default' },
      });
    }

    return this.format(settings);
  }

  async update(dto: UpdateSettingsDto) {
    const hours = this.parseTaxiHours(dto);
    const data = this.buildUpdateData(dto, hours);
    if (Object.keys(data).length === 0) {
      return this.get();
    }

    const settings = await this.prisma.settings.upsert({
      where: { id: 'default' },
      create: {
        id: 'default',
        deliveryFee: dto.deliveryFee ?? 150,
        intraVillageFee: dto.intraVillageFee ?? 200,
        serviceFee: dto.serviceFee ?? 50,
        taxiFee: dto.taxiFee ?? 200,
        courierPickupFee: dto.courierPickupFee ?? 300,
        courierTruckFee: dto.courierTruckFee ?? 500,
        taxiOpenTime: dto.taxiOpenTime !== undefined ? hours.open : null,
        taxiCloseTime: dto.taxiCloseTime !== undefined ? hours.close : null,
      },
      update: data,
    });
    return this.format(settings);
  }

  async isTaxiOpen(now = new Date()) {
    const settings = await this.get();
    return isRestaurantOpen(settings.taxiOpenTime, settings.taxiCloseTime, now);
  }
}