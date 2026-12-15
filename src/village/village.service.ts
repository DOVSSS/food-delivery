import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { SettingsService } from '../settings/settings.service';
import { CreateVillageDto, SetVillageRoutesDto, UpdateVillageDto } from './dto/village.dto';

@Injectable()
export class VillageService {
  constructor(
    private prisma: PrismaService,
    private settingsService: SettingsService,
  ) {}

  private orderedPair(a: string, b: string): [string, string] {
    return a < b ? [a, b] : [b, a];
  }

  list(includeInactive = false) {
    return this.prisma.village.findMany({
      where: includeInactive ? undefined : { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async create(dto: CreateVillageDto) {
    const name = dto.name.trim();
    const exists = await this.prisma.village.findUnique({ where: { name } });
    if (exists) throw new BadRequestException('Село с таким названием уже есть');
    return this.prisma.village.create({
      data: {
        name,
        isCity: dto.isCity ?? false,
        isActive: dto.isActive ?? true,
        sortOrder: dto.sortOrder ?? 0,
      },
    });
  }

  async update(id: string, dto: UpdateVillageDto) {
    await this.findOrThrow(id);
    const name = dto.name?.trim();
    if (name) {
      const clash = await this.prisma.village.findFirst({ where: { name, NOT: { id } } });
      if (clash) throw new BadRequestException('Село с таким названием уже есть');
    }
    return this.prisma.village.update({
      where: { id },
      data: {
        ...(name ? { name } : {}),
        ...(dto.isCity !== undefined ? { isCity: dto.isCity } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
    });
  }

  async delete(id: string) {
    await this.findOrThrow(id);
    await this.prisma.village.delete({ where: { id } });
    return { ok: true };
  }

  async findOrThrow(id: string) {
    const village = await this.prisma.village.findUnique({ where: { id } });
    if (!village) throw new NotFoundException('Село не найдено');
    return village;
  }

  /** Проверка выбора пользователем: только существующее и включённое село. */
  async assertSelectable(villageId: string) {
    const village = await this.findOrThrow(villageId);
    if (!village.isActive) throw new BadRequestException('Это село пока не обслуживается');
    return village;
  }

  listRoutes() {
    return this.prisma.villageRoute.findMany({
      select: { villageAId: true, villageBId: true, fee: true },
    });
  }

  async setRoutes(dto: SetVillageRoutesDto) {
    const ids = new Set(dto.routes.flatMap(r => [r.villageAId, r.villageBId]));
    const found = await this.prisma.village.count({ where: { id: { in: [...ids] } } });
    if (found !== ids.size) throw new BadRequestException('Неизвестное село в таблице цен');

    await this.prisma.$transaction(
      dto.routes.map(route => {
        if (route.villageAId === route.villageBId) {
          throw new BadRequestException('Цена внутри села задаётся в общих настройках');
        }
        const [villageAId, villageBId] = this.orderedPair(route.villageAId, route.villageBId);
        if (route.fee === null) {
          return this.prisma.villageRoute.deleteMany({ where: { villageAId, villageBId } });
        }
        return this.prisma.villageRoute.upsert({
          where: { villageAId_villageBId: { villageAId, villageBId } },
          create: { villageAId, villageBId, fee: route.fee },
          update: { fee: route.fee },
        });
      }),
    );
    return this.listRoutes();
  }

  /**
   * Одно село — общая цена «внутри села»; разные — цена пары из таблицы.
   * Нет села у клиента/ресторана или пара не заполнена — общая deliveryFee, как до сёл.
   */
  async deliveryFee(customerVillageId?: string | null, restaurantVillageId?: string | null) {
    const settings = await this.settingsService.get();
    if (!customerVillageId || !restaurantVillageId) return settings.deliveryFee;
    if (customerVillageId === restaurantVillageId) return settings.intraVillageFee;

    const [villageAId, villageBId] = this.orderedPair(customerVillageId, restaurantVillageId);
    const route = await this.prisma.villageRoute.findUnique({
      where: { villageAId_villageBId: { villageAId, villageBId } },
      select: { fee: true },
    });
    return route?.fee ?? settings.deliveryFee;
  }

  async deliveryFeeForRestaurant(userId: string, restaurantId: string) {
    const [user, restaurant] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { villageId: true } }),
      this.prisma.restaurant.findUnique({ where: { id: restaurantId }, select: { villageId: true } }),
    ]);
    if (!restaurant) throw new NotFoundException('Ресторан не найден');
    return {
      deliveryFee: await this.deliveryFee(user?.villageId, restaurant.villageId),
      customerVillageId: user?.villageId ?? null,
      restaurantVillageId: restaurant.villageId,
    };
  }
}
