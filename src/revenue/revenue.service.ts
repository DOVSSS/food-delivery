import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { Role } from '@prisma/client';

const SELF_SERVICE_TYPES = ['PICKUP', 'DINE_IN'] as const;

@Injectable()
export class RevenueService {
  constructor(private prisma: PrismaService) {}

  private unsettledCourierWhere(courierId: string) {
    return {
      courierId,
      status: 'DELIVERED',
      serviceFee: { gt: 0 },
      serviceFeeSettlementId: null,
    };
  }

  async getRestaurantOwed(ownerId: string) {
    const restaurant = await this.prisma.restaurant.findFirst({
      where: { ownerId },
      select: { id: true },
    });
    if (!restaurant) {
      return { owed: 0, orderCount: 0 };
    }

    const orders = await this.prisma.order.findMany({
      where: {
        type: { in: [...SELF_SERVICE_TYPES] },
        status: 'DELIVERED',
        serviceFee: { gt: 0 },
        serviceFeeSettlementId: null,
        items: { some: { product: { restaurantId: restaurant.id } } },
      },
      select: { serviceFee: true },
    });

    return {
      owed: orders.reduce((sum, order) => sum + order.serviceFee, 0),
      orderCount: orders.length,
    };
  }

  async getCourierOwed(courierId: string) {
    const agg = await this.prisma.order.aggregate({
      where: this.unsettledCourierWhere(courierId),
      _sum: { serviceFee: true },
      _count: { _all: true },
    });

    return {
      owed: agg._sum.serviceFee ?? 0,
      orderCount: agg._count._all,
    };
  }

  private async getUnsettledSelfServiceOrders() {
    return this.prisma.order.findMany({
      where: {
        type: { in: [...SELF_SERVICE_TYPES] },
        status: 'DELIVERED',
        serviceFee: { gt: 0 },
        serviceFeeSettlementId: null,
      },
      select: {
        id: true,
        serviceFee: true,
        items: {
          select: {
            product: { select: { restaurantId: true } },
          },
        },
      },
    });
  }

  private restaurantIdFromOrder(
    order: { items: { product: { restaurantId: string } }[] },
  ): string | null {
    const id = order.items[0]?.product?.restaurantId;
    return id ?? null;
  }

  async getDebts() {
    const courierGroups = await this.prisma.order.groupBy({
      by: ['courierId'],
      where: {
        status: 'DELIVERED',
        serviceFee: { gt: 0 },
        serviceFeeSettlementId: null,
        courierId: { not: null },
      },
      _sum: { serviceFee: true },
      _count: { _all: true },
    });

    const courierIds = courierGroups
      .map((g) => g.courierId)
      .filter((id): id is string => !!id);

    const couriers =
      courierIds.length === 0
        ? []
        : await this.prisma.user.findMany({
            where: { id: { in: courierIds } },
            select: { id: true, name: true, email: true },
          });
    const courierMap = new Map(couriers.map((c) => [c.id, c]));

    const courierDebts = courierGroups
      .filter((g) => g.courierId)
      .map((g) => {
        const courier = courierMap.get(g.courierId!);
        return {
          kind: 'courier' as const,
          id: g.courierId!,
          name: courier?.name ?? '—',
          email: courier?.email ?? '',
          owed: g._sum.serviceFee ?? 0,
          orderCount: g._count._all,
        };
      })
      .filter((d) => d.owed > 0);

    const selfServiceOrders = await this.getUnsettledSelfServiceOrders();
    const restaurantAgg = new Map<
      string,
      { owed: number; orderCount: number }
    >();
    for (const order of selfServiceOrders) {
      const restaurantId = this.restaurantIdFromOrder(order);
      if (!restaurantId) continue;
      const prev = restaurantAgg.get(restaurantId) ?? { owed: 0, orderCount: 0 };
      restaurantAgg.set(restaurantId, {
        owed: prev.owed + order.serviceFee,
        orderCount: prev.orderCount + 1,
      });
    }

    const restaurantIds = [...restaurantAgg.keys()];
    const restaurants =
      restaurantIds.length === 0
        ? []
        : await this.prisma.restaurant.findMany({
            where: { id: { in: restaurantIds } },
            select: { id: true, name: true },
          });
    const restaurantMap = new Map(restaurants.map((r) => [r.id, r]));

    const restaurantDebts = restaurantIds
      .map((id) => {
        const agg = restaurantAgg.get(id)!;
        const restaurant = restaurantMap.get(id);
        return {
          kind: 'restaurant' as const,
          id,
          name: restaurant?.name ?? '—',
          email: '',
          owed: agg.owed,
          orderCount: agg.orderCount,
        };
      })
      .filter((d) => d.owed > 0);

    return [...courierDebts, ...restaurantDebts].sort((a, b) => b.owed - a.owed);
  }

  async settle(courierId: string, confirmedById: string) {
    const courier = await this.prisma.user.findUnique({
      where: { id: courierId },
      select: { id: true, role: true, name: true },
    });
    if (!courier || courier.role !== Role.COURIER) {
      throw new NotFoundException('Курьер не найден');
    }

    return this.prisma.$transaction(async (tx) => {
      const orders = await tx.order.findMany({
        where: this.unsettledCourierWhere(courierId),
        select: { id: true, serviceFee: true },
      });

      const amount = orders.reduce((sum, o) => sum + o.serviceFee, 0);
      if (amount <= 0) {
        throw new BadRequestException('Нет несданного сервисного сбора');
      }

      const settlement = await tx.serviceFeeSettlement.create({
        data: {
          amount,
          courierName: courier.name,
          courierId,
          confirmedById,
        },
      });

      const linked = await tx.order.updateMany({
        where: {
          id: { in: orders.map((o) => o.id) },
          serviceFeeSettlementId: null,
        },
        data: { serviceFeeSettlementId: settlement.id },
      });
      if (linked.count !== orders.length) {
        throw new BadRequestException('Сдача уже подтверждена, обновите страницу');
      }

      return {
        id: settlement.id,
        amount: settlement.amount,
        courierId,
        courierName: settlement.courierName,
        createdAt: settlement.createdAt,
        orderCount: orders.length,
      };
    });
  }

  async settleRestaurant(restaurantId: string, confirmedById: string) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { id: true, name: true },
    });
    if (!restaurant) {
      throw new NotFoundException('Ресторан не найден');
    }

    return this.prisma.$transaction(async (tx) => {
      const candidates = await tx.order.findMany({
        where: {
          type: { in: [...SELF_SERVICE_TYPES] },
          status: 'DELIVERED',
          serviceFee: { gt: 0 },
          serviceFeeSettlementId: null,
          items: { some: { product: { restaurantId } } },
        },
        select: { id: true, serviceFee: true },
      });

      const amount = candidates.reduce((sum, o) => sum + o.serviceFee, 0);
      if (amount <= 0) {
        throw new BadRequestException('Нет несданного сервисного сбора');
      }

      const settlement = await tx.serviceFeeSettlement.create({
        data: {
          amount,
          courierName: restaurant.name,
          restaurantId,
          restaurantName: restaurant.name,
          confirmedById,
        },
      });

      const linked = await tx.order.updateMany({
        where: {
          id: { in: candidates.map((o) => o.id) },
          serviceFeeSettlementId: null,
        },
        data: { serviceFeeSettlementId: settlement.id },
      });
      if (linked.count !== candidates.length) {
        throw new BadRequestException('Сдача уже подтверждена, обновите страницу');
      }

      return {
        id: settlement.id,
        amount: settlement.amount,
        restaurantId,
        restaurantName: restaurant.name,
        createdAt: settlement.createdAt,
        orderCount: candidates.length,
      };
    });
  }

  private parseInstant(value: string | undefined, label: string) {
    if (!value) return undefined;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(`Некорректная дата: ${label}`);
    }
    return date;
  }

  /** from/to — ISO-моменты границ периода в часовом поясе админа (считает клиент). */
  async getRevenue(from?: string, to?: string) {
    const gte = this.parseInstant(from, 'from');
    const lte = this.parseInstant(to, 'to');

    const settlements = await this.prisma.serviceFeeSettlement.findMany({
      where: gte || lte ? { createdAt: { gte, lte } } : {},
      orderBy: { createdAt: 'desc' },
      include: {
        courier: { select: { email: true } },
        restaurant: { select: { name: true } },
        _count: { select: { orders: true } },
      },
    });

    return {
      totalRevenue: settlements.reduce((sum, s) => sum + s.amount, 0),
      settlements: settlements.map((s) => {
        const isRestaurant = !!s.restaurantId;
        const displayName =
          s.restaurantName ?? s.restaurant?.name ?? s.courierName;
        return {
          id: s.id,
          amount: s.amount,
          createdAt: s.createdAt,
          kind: isRestaurant ? ('restaurant' as const) : ('courier' as const),
          courierId: s.courierId,
          courierName: isRestaurant ? null : s.courierName,
          courierEmail: isRestaurant ? '' : s.courier?.email ?? '',
          restaurantId: s.restaurantId,
          restaurantName: isRestaurant ? displayName : null,
          displayName,
          orderCount: s._count.orders,
        };
      }),
    };
  }
}