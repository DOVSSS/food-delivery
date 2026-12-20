// src/order/order.service.ts
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { Prisma, Role, User } from '@prisma/client';
import { CreateOrderDto } from './dto/create-order.dto';
import { CreateTaxiOrderDto } from './dto/create-taxi-order.dto';
import { CreateCourierOrderDto, CourierVehicleType } from './dto/create-courier-order.dto';
import { UpdateOrderDto } from './dto/update-order.dto';
import { generateOrderReference } from '../utils/generate-reference';
import {
  NotificationsService,
  COURIER_NEW_ORDER_SOUND,
  RESTAURANT_NEW_ORDER_SOUND,
} from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { VillageService } from '../village/village.service';
import { ContestService } from '../contest/contest.service';

const COURIER_VEHICLE_LABELS: Record<CourierVehicleType, string> = {
  CAR: 'легковая',
  PICKUP: 'пикап',
  TRUCK: 'бортовая',
};

/** Сколько заказ ждёт курьеров села ресторана, прежде чем открыться всем. */
const VILLAGE_DISPATCH_MS = 5 * 60 * 1000;
const DISPATCH_ESCALATION_INTERVAL_MS = 30 * 1000;
const ACTIVE_COURIER_STATUSES = ['PENDING', 'ACCEPTED', 'READY'];

type DispatchFields = {
  dispatchVillageId?: string | null;
  dispatchExpiresAt?: Date | null;
};

@Injectable()
export class OrderService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrderService.name);
  private escalationTimer?: NodeJS.Timeout;

  constructor(
    private prisma: PrismaService,
    private notificationsService: NotificationsService,
    private settingsService: SettingsService,
    private villageService: VillageService,
    private contestService: ContestService,
  ) {}

  onModuleInit() {
    this.escalationTimer = setInterval(() => {
      this.escalateVillageDispatch().catch(err =>
        this.logger.error(`Village dispatch escalation failed: ${err?.message ?? err}`),
      );
    }, DISPATCH_ESCALATION_INTERVAL_MS);
    this.escalationTimer.unref();
  }

  onModuleDestroy() {
    if (this.escalationTimer) clearInterval(this.escalationTimer);
  }

  /** Село, курьерам которого сейчас принадлежит заказ; null — заказ открыт всем. */
  private activeDispatchVillage(order: DispatchFields, now = new Date()): string | null {
    if (!order.dispatchVillageId || !order.dispatchExpiresAt) return null;
    return order.dispatchExpiresAt > now ? order.dispatchVillageId : null;
  }

  private visibleToCourier(villageId: string | null | undefined, now: Date): Prisma.OrderWhereInput {
    return {
      OR: [
        { dispatchVillageId: null },
        { dispatchExpiresAt: { lte: now } },
        ...(villageId ? [{ dispatchVillageId: villageId }] : []),
      ],
    };
  }

  /** Заказы, у которых истекло время села: открываем всем и шлём пуш остальным курьерам. */
  private async escalateVillageDispatch() {
    const now = new Date();
    const due = await this.prisma.order.findMany({
      where: {
        dispatchVillageId: { not: null },
        dispatchEscalated: false,
        dispatchExpiresAt: { lte: now },
      },
      select: { id: true, reference: true, type: true, vehicleType: true, dispatchVillageId: true, courierId: true, status: true },
      take: 50,
    });

    for (const order of due) {
      // Условие в UPDATE: при нескольких репликах пуш уйдёт один раз
      const { count } = await this.prisma.order.updateMany({
        where: { id: order.id, dispatchEscalated: false },
        data: { dispatchEscalated: true },
      });
      if (count === 0 || order.courierId || !ACTIVE_COURIER_STATUSES.includes(order.status)) continue;

      const couriers = await this.prisma.user.findMany({
        where: {
          role: 'COURIER',
          pushToken: { not: null },
          courierVehicle: this.orderVehicleClass(order),
          OR: [{ villageId: null }, { villageId: { not: order.dispatchVillageId! } }],
        },
        select: { pushToken: true },
      });
      const tokens = couriers.map(c => c.pushToken!);
      if (tokens.length > 0) {
        await this.notificationsService.sendToMany(
          tokens,
          '🛍️ Новый заказ!',
          `Заказ #${order.reference} ждёт курьера`,
          { orderId: order.id },
          COURIER_NEW_ORDER_SOUND,
        );
      }
    }
  }

  private isSelfServiceOrderType(type?: string | null) {
    return type === 'PICKUP' || type === 'DINE_IN';
  }

  /** Какому транспорту положен заказ: пикап/бортовая — только свои вызовы, остальное — легковой. */
  private orderVehicleClass(order: { type?: string | null; vehicleType?: string | null }): CourierVehicleType {
    if (order.type === 'COURIER' && (order.vehicleType === 'PICKUP' || order.vehicleType === 'TRUCK')) {
      return order.vehicleType;
    }
    return 'CAR';
  }

  private normalizeCourierVehicle(value?: string | null): CourierVehicleType {
    return value === 'PICKUP' || value === 'TRUCK' ? value : 'CAR';
  }

  private ordersForVehicle(vehicle: CourierVehicleType): Prisma.OrderWhereInput {
    if (vehicle === 'CAR') {
      return {
        OR: [
          { type: { not: 'COURIER' } },
          { vehicleType: null },
          { vehicleType: { notIn: ['PICKUP', 'TRUCK'] } },
        ],
      };
    }
    return { type: 'COURIER', vehicleType: vehicle };
  }

  private async courierPushTokens(
    vehicle: CourierVehicleType,
    courierId?: string | null,
    villageId?: string | null,
  ) {
    const couriers = await this.prisma.user.findMany({
      where: {
        role: 'COURIER',
        pushToken: { not: null },
        ...(courierId
          ? { id: courierId }
          : { courierVehicle: vehicle, ...(villageId ? { villageId } : {}) }),
      },
      select: { pushToken: true },
    });
    return couriers.map(c => c.pushToken!);
  }

  /** Такси и вызов курьера: без ресторана, курьер берёт сразу из READY. */
  private isDirectOrderType(type?: string | null) {
    return type === 'TAXI' || type === 'COURIER';
  }

  async create(userId: string, createOrderDto: CreateOrderDto) {
    const { items, comment, pickup, dineIn } = createOrderDto;
    if (pickup && dineIn) {
      throw new BadRequestException('Укажите один способ получения заказа');
    }
    const isDineIn = dineIn === true;
    const isPickup = pickup === true;
    const isSelfService = isPickup || isDineIn;
    const deliveryAddress = isSelfService ? undefined : createOrderDto.deliveryAddress;
    const deliveryLat = isSelfService ? undefined : createOrderDto.deliveryLat;
    const deliveryLng = isSelfService ? undefined : createOrderDto.deliveryLng;

    if (!items || items.length === 0) {
      throw new BadRequestException('Order must contain at least one item');
    }

    const settings = await this.settingsService.get();
    const serviceFee = settings.serviceFee;

    const productIds = items.map(item => item.productId);
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
      include: {
        restaurant: {
          include: {
            owner: { select: { id: true, pushToken: true } },
          },
        },
      },
    });

    if (products.length !== productIds.length) {
      throw new BadRequestException('Some products not found');
    }

    const productMap = new Map(products.map(p => [p.id, p]));

    let subtotal = 0;
    const orderItems = items.map(item => {
      const product = productMap.get(item.productId);
      if (!product) throw new BadRequestException(`Product ${item.productId} not found`);
      if (product.isAvailable === false) {
        throw new BadRequestException(`«${product.name}» временно недоступно`);
      }
      if (!product.restaurant?.ownerId) {
        throw new BadRequestException('Ресторан больше не принимает заказы');
      }
      subtotal += product.price * item.quantity;
      return {
        productId: item.productId,
        quantity: item.quantity,
        price: product.price,
        productName: product.name,
        productImage: product.image,
      };
    });

    const customer = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { villageId: true },
    });
    const customerVillageId = customer?.villageId ?? null;
    // В корзине один ресторан; если через API пришли товары разных — село не определено
    const restaurantVillages = new Set(products.map(p => p.restaurant?.villageId ?? null));
    const restaurantVillageId = restaurantVillages.size === 1 ? [...restaurantVillages][0] : null;

    const deliveryFee = isSelfService
      ? 0
      : await this.villageService.deliveryFee(customerVillageId, restaurantVillageId);

    let dispatchVillageId: string | null = null;
    if (!isSelfService && restaurantVillageId) {
      const villageCouriers = await this.prisma.user.count({
        where: { role: 'COURIER', villageId: restaurantVillageId, courierVehicle: 'CAR' },
      });
      if (villageCouriers > 0) dispatchVillageId = restaurantVillageId;
    }

    const total = subtotal + deliveryFee + serviceFee;
    const reference = generateOrderReference();

    const order = await this.prisma.$transaction(async (prisma) => {
      return prisma.order.create({
        data: {
          reference,
          type: isDineIn ? 'DINE_IN' : isPickup ? 'PICKUP' : 'FOOD',
          total,
          deliveryFee,
          serviceFee,
          deliveryAddress,
          deliveryLat,
          deliveryLng,
          comment,
          customerVillageId,
          dispatchVillageId,
          dispatchExpiresAt: dispatchVillageId ? new Date(Date.now() + VILLAGE_DISPATCH_MS) : null,
          userId,
          status: 'PENDING',
          items: { create: orderItems },
        },
        include: { items: true },
      });
    });

    if (deliveryAddress?.trim()) {
      await this.prisma.user.updateMany({
        where: { id: userId, address: '' },
        data: { address: deliveryAddress.trim() },
      });
    }

    // Уведомляем ресторан
    const notifiedOwners = new Set<string>();
    for (const product of products) {
      const owner = product.restaurant?.owner;
      if (owner?.pushToken && !notifiedOwners.has(owner.id)) {
        notifiedOwners.add(owner.id);
        const newOrderTitle = isDineIn
          ? '🍽️ Новый заказ — в зал!'
          : isPickup
            ? '🏃 Новый заказ — самовывоз!'
            : '🍕 Новый заказ!';
        await this.notificationsService.sendPushNotification(
          owner.pushToken,
          newOrderTitle,
          `Поступил новый заказ на сумму ${total} ₽`,
          { orderId: order.id },
          RESTAURANT_NEW_ORDER_SOUND,
        );
      }
    }

    if (!isSelfService) {
      const courierTokens = await this.courierPushTokens('CAR', null, dispatchVillageId);
      if (courierTokens.length > 0) {
        await this.notificationsService.sendToMany(
          courierTokens,
          '🛍️ Новый заказ!',
          `Поступил новый заказ #${reference}`,
          { orderId: order.id },
          COURIER_NEW_ORDER_SOUND,
        );
      }
    }

    return { ...this.formatOrderResponse(order), subtotal, deliveryFee, serviceFee };
  }

  /**
   * Taxi: skip restaurant flow — order is created as READY so couriers can accept immediately.
   * Price is settings.taxiFee + serviceFee (клиенту показывается одной суммой).
   */
  async createTaxi(userId: string, dto: CreateTaxiOrderDto) {
    const settings = await this.settingsService.get();
    if (!settings.taxiIsOpen) {
      const schedule =
        settings.taxiOpenTime && settings.taxiCloseTime
          ? `Такси работает с ${settings.taxiOpenTime} до ${settings.taxiCloseTime} (МСК).`
          : 'Сейчас такси недоступно.';
      throw new BadRequestException(schedule);
    }

    const {
      deliveryAddress,
      destinationAddress,
      comment,
      deliveryLat,
      deliveryLng,
      destinationLat,
      destinationLng,
    } = dto;

    if (!deliveryAddress?.trim()) {
      throw new BadRequestException('Pickup address is required');
    }
    if (!destinationAddress?.trim()) {
      throw new BadRequestException('Destination address is required');
    }

    const deliveryFee = settings.taxiFee;
    const serviceFee = settings.serviceFee;
    const total = deliveryFee + serviceFee;
    const reference = generateOrderReference();

    const order = await this.prisma.order.create({
      data: {
        reference,
        type: 'TAXI',
        status: 'READY',
        total,
        deliveryFee,
        serviceFee,
        deliveryAddress: deliveryAddress.trim(),
        deliveryLat,
        deliveryLng,
        destinationAddress: destinationAddress.trim(),
        destinationLat,
        destinationLng,
        comment,
        userId,
      },
      include: { items: true },
    });

    const courierTokens = await this.courierPushTokens('CAR');
    if (courierTokens.length > 0) {
      await this.notificationsService.sendToMany(
        courierTokens,
        '🚕 Новый заказ такси!',
        `Заказ #${reference} ожидает курьера`,
        { orderId: order.id },
        COURIER_NEW_ORDER_SOUND,
      );
    }

    if (order.userId) {
      const customer = await this.prisma.user.findUnique({
        where: { id: order.userId },
        select: { pushToken: true },
      });
      if (customer?.pushToken) {
        await this.notificationsService.sendPushNotification(
          customer.pushToken,
          '🚕 Такси заказано!',
          `Заказ #${reference} — ищем курьера`,
          { orderId: order.id },
        );
      }
    }

    return {
      ...this.formatOrderResponse(order),
      subtotal: 0,
      deliveryFee,
      serviceFee,
    };
  }

  /**
   * Вызов курьера: по селу — цена по типу машины (легковая = taxiFee) + сервисный сбор,
   * за село — договорная с курьером (total = 0, outOfVillage = true), сбор курьер всё равно должен.
   */
  async createCourier(userId: string, dto: CreateCourierOrderDto) {
    const settings = await this.settingsService.get();
    const { vehicleType, outOfVillage, deliveryAddress, destinationAddress, comment, deliveryLat, deliveryLng } = dto;

    if (!deliveryAddress?.trim()) {
      throw new BadRequestException('Укажите, откуда забрать');
    }
    if (!destinationAddress?.trim()) {
      throw new BadRequestException('Укажите, куда доставить');
    }
    if (!comment?.trim()) {
      throw new BadRequestException('Опишите, что нужно перевезти');
    }

    const villageFee: Record<CourierVehicleType, number> = {
      CAR: settings.taxiFee,
      PICKUP: settings.courierPickupFee,
      TRUCK: settings.courierTruckFee,
    };
    const deliveryFee = outOfVillage ? 0 : villageFee[vehicleType];
    const serviceFee = settings.serviceFee;
    const total = outOfVillage ? 0 : deliveryFee + serviceFee;
    const reference = generateOrderReference();

    const order = await this.prisma.order.create({
      data: {
        reference,
        type: 'COURIER',
        status: 'READY',
        total,
        deliveryFee,
        serviceFee,
        vehicleType,
        outOfVillage,
        deliveryAddress: deliveryAddress.trim(),
        deliveryLat,
        deliveryLng,
        destinationAddress: destinationAddress.trim(),
        comment: comment.trim(),
        userId,
      },
      include: { items: true },
    });

    const courierTokens = await this.courierPushTokens(vehicleType);
    if (courierTokens.length > 0) {
      await this.notificationsService.sendToMany(
        courierTokens,
        `📦 Вызов курьера · ${COURIER_VEHICLE_LABELS[vehicleType]}`,
        outOfVillage
          ? `Заказ #${reference} за село — цена договорная`
          : `Заказ #${reference} ожидает курьера`,
        { orderId: order.id },
        COURIER_NEW_ORDER_SOUND,
      );
    }

    return {
      ...this.formatOrderResponse(order),
      subtotal: 0,
      deliveryFee,
      serviceFee,
    };
  }

  async updateStatus(id: string, updateOrderDto: UpdateOrderDto, actor: User) {
    const order = await this.getOrderForAccessCheck(id);

    if (updateOrderDto.status) {
      await this.assertCanUpdateOrderStatus(actor, order, updateOrderDto.status);
    } else if (actor.role !== Role.ADMIN) {
      throw new ForbiddenException('Only admin can update order details without status change');
    }

    this.validateStatusTransition(order.status, updateOrderDto.status, order.type);
    const isSelfService = this.isSelfServiceOrderType(order.type);

    const updatedOrder = await this.prisma.order.update({
      where: { id },
      data: {
        status: updateOrderDto.status,
        deliveryAddress: updateOrderDto.deliveryAddress,
        comment: updateOrderDto.comment,
      },
      include: this.orderListInclude({ userPushToken: true }),
    });

    // Уведомляем клиента и курьеров при смене статуса рестораном
    if (updateOrderDto.status === 'ACCEPTED') {
      // Клиенту
      if (updatedOrder.user?.pushToken) {
        await this.notificationsService.sendPushNotification(
          updatedOrder.user.pushToken,
          '✅ Заказ принят!',
          `Ресторан принял ваш заказ #${order.reference}`,
          { orderId: id },
        );
      }
      // Назначенному курьеру, иначе всем курьерам
      const tokens = isSelfService
        ? []
        : await this.courierPushTokens(
            this.orderVehicleClass(order),
            order.courierId,
            this.activeDispatchVillage(order),
          );
      if (tokens.length > 0) {
        await this.notificationsService.sendToMany(
          tokens,
          '✅ Заказ принят рестораном',
          `Заказ #${order.reference} принят, готовится`,
          { orderId: id },
        );
      }
    }

    if (updateOrderDto.status === 'READY' && isSelfService) {
      if (updatedOrder.user?.pushToken) {
        const readyBody =
          order.type === 'DINE_IN'
            ? 'Ваш заказ готов — подадим в зал'
            : 'Ваш заказ готов — можно забирать в ресторане';
        await this.notificationsService.sendPushNotification(
          updatedOrder.user.pushToken,
          '🍕 Заказ готов!',
          readyBody,
          { orderId: id },
        );
      }
    }

    if (updateOrderDto.status === 'READY' && !isSelfService) {
      // Клиенту
      if (updatedOrder.user?.pushToken) {
        await this.notificationsService.sendPushNotification(
          updatedOrder.user.pushToken,
          '🍕 Заказ готов!',
          order.courierId
            ? `Ваш заказ #${order.reference} готов, курьер скоро заберёт его`
            : `Ваш заказ #${order.reference} готов, ждём курьера`,
          { orderId: id },
        );
      }
      // Назначенному курьеру, иначе всем курьерам
      const tokens = await this.courierPushTokens(
        this.orderVehicleClass(order),
        order.courierId,
        this.activeDispatchVillage(order),
      );
      if (tokens.length > 0) {
        await this.notificationsService.sendToMany(
          tokens,
          '🚴 Заказ готов к выдаче!',
          `Заказ #${order.reference} ожидает курьера`,
          { orderId: id },
          COURIER_NEW_ORDER_SOUND,
        );
      }
    }

    if (updateOrderDto.status === 'DELIVERED') {
      await this.contestService.onOrderDelivered(updatedOrder);
    }

    await this.attachProductsToOrderItems([updatedOrder]);
    return this.formatOrderResponse(updatedOrder);
  }

  async findAll(
    actor: User,
    filters?: { restaurantId?: string; status?: string },
  ) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.COURIER) {
      throw new ForbiddenException('Access denied');
    }

    const where: Prisma.OrderWhereInput = {};

    if (actor.role === Role.ADMIN) {
      if (filters?.status) {
        where.status = filters.status as Prisma.OrderWhereInput['status'];
      }
      if (filters?.restaurantId) {
        where.items = { some: { product: { restaurantId: filters.restaurantId } } };
      }
    } else {
      // Курьер: ещё не взятые активные заказы + свои (в пути, доставленные, отменённые)
      where.OR = [
        {
          courierId: null,
          type: { notIn: ['PICKUP', 'DINE_IN'] },
          status: { in: ACTIVE_COURIER_STATUSES },
          AND: [
            this.ordersForVehicle(this.normalizeCourierVehicle(actor.courierVehicle)),
            this.visibleToCourier(actor.villageId, new Date()),
          ],
        },
        { courierId: actor.id },
      ];
    }

    const orders = await this.prisma.order.findMany({
      where,
      include: this.orderListInclude(),
      orderBy: { createdAt: 'desc' },
    });
    await this.attachProductsToOrderItems(orders);
    return orders.map(order => this.formatOrderResponse(order));
  }

  async findById(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true, address: true } },
        courier: { select: { id: true, name: true, phone: true } },
        items: true,
      },
    });
    if (!order) throw new NotFoundException(`Order with ID ${id} not found`);
    return this.formatOrderResponse(order);
  }

  async findByReference(reference: string) {
    const order = await this.prisma.order.findUnique({
      where: { reference },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true, address: true } },
        items: true,
      },
    });
    if (!order) throw new NotFoundException(`Order with reference ${reference} not found`);
    return this.formatOrderResponse(order);
  }

  async findByUser(userId: string) {
    const orders = await this.prisma.order.findMany({
      where: { userId },
      include: {
        items: true,
        courier: { select: { id: true, name: true, phone: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    await this.attachProductsToOrderItems(orders);
    return orders.map(order => this.formatOrderResponse(order));
  }

  async findByRestaurant(restaurantId: string, actor: User) {
    await this.assertCanAccessRestaurantOrders(actor, restaurantId);

    const orders = await this.prisma.order.findMany({
      where: { items: { some: { product: { restaurantId } } } },
      include: this.orderListInclude(),
      orderBy: { createdAt: 'desc' },
    });
    await this.attachProductsToOrderItems(orders);
    return orders.map(order => this.formatOrderResponse(order));
  }

  async cancelOrder(id: string, actor: User) {
    const order = await this.getOrderForAccessCheck(id);
    if (order.status === 'DELIVERED') throw new BadRequestException('Доставленный заказ нельзя отменить');
    if (order.status === 'CANCELLED') throw new BadRequestException('Заказ уже отменён');
    await this.assertCanUpdateOrderStatus(actor, order, 'CANCELLED');
    this.validateStatusTransition(order.status, 'CANCELLED', order.type);

    // Статус мог смениться после проверки (ресторан принял, курьер взял) — отменяем только если он прежний
    const { count } = await this.prisma.order.updateMany({
      where: { id, status: order.status, courierId: order.courierId },
      data: { status: 'CANCELLED' },
    });
    if (count === 0) {
      throw new BadRequestException('Статус заказа изменился, обновите список');
    }

    const cancelledOrder = await this.prisma.order.findUniqueOrThrow({
      where: { id },
      include: this.orderListInclude({ userPushToken: true }),
    });

    if (actor.id !== cancelledOrder.userId && cancelledOrder.user?.pushToken) {
      await this.notificationsService.sendPushNotification(
        cancelledOrder.user.pushToken,
        '❌ Заказ отменён',
        `Заказ #${cancelledOrder.reference} был отменён`,
        { orderId: id },
      );
    }

    if (cancelledOrder.courierId && actor.id !== cancelledOrder.courierId) {
      const courier = await this.prisma.user.findUnique({
        where: { id: cancelledOrder.courierId },
        select: { pushToken: true },
      });
      if (courier?.pushToken) {
        await this.notificationsService.sendPushNotification(
          courier.pushToken,
          '❌ Заказ отменён',
          `Заказ #${cancelledOrder.reference} отменён, ехать не нужно`,
          { orderId: id },
        );
      }
    }

    await this.attachProductsToOrderItems([cancelledOrder]);
    return this.formatOrderResponse(cancelledOrder);
  }

  async rateOrder(id: string, userId: string, rating: number) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      select: { userId: true, status: true, type: true, rating: true },
    });
    if (!order) throw new NotFoundException('Заказ не найден');
    if (order.userId !== userId) throw new ForbiddenException('Можно оценить только свой заказ');
    if (order.type === 'TAXI') throw new BadRequestException('Поездки на такси не оцениваются');
    if (order.type === 'COURIER') throw new BadRequestException('Вызов курьера не оценивается');
    if (order.status !== 'DELIVERED') throw new BadRequestException('Оценить можно только завершённый заказ');
    if (order.rating != null) throw new BadRequestException('Заказ уже оценён');

    const restaurantIds = await this.getRestaurantIdsForOrder(id);

    await this.prisma.$transaction(async (tx) => {
      // rating: null в условии — двойное нажатие не засчитает оценку дважды
      const { count } = await tx.order.updateMany({
        where: { id, userId, status: 'DELIVERED', rating: null },
        data: { rating, ratedAt: new Date() },
      });
      if (count === 0) throw new BadRequestException('Заказ уже оценён');

      if (restaurantIds.length > 0) {
        await tx.restaurant.updateMany({
          where: { id: { in: restaurantIds } },
          data: { ratingSum: { increment: rating }, ratingCount: { increment: 1 } },
        });
      }
    });

    const updated = await this.prisma.order.findUniqueOrThrow({
      where: { id },
      include: {
        items: true,
        courier: { select: { id: true, name: true, phone: true } },
      },
    });
    await this.attachProductsToOrderItems([updated]);
    return this.formatOrderResponse(updated);
  }

  async deleteOrder(id: string, actor: User) {
    if (actor.role !== Role.ADMIN) {
      throw new ForbiddenException('Only admin can delete orders');
    }
    const order = await this.findById(id);
    if (!['CANCELLED', 'DELIVERED'].includes(order.status)) {
      throw new BadRequestException('Can only delete cancelled or delivered orders');
    }
    await this.prisma.order.delete({ where: { id } });
    return { message: 'Order deleted successfully' };
  }

  async getOrderStats() {
    const stats = await this.prisma.order.aggregate({
      _count: true,
      _sum: { total: true },
      _avg: { total: true },
      _min: { createdAt: true },
      _max: { createdAt: true },
    });
    const statusCounts = await this.prisma.order.groupBy({
      by: ['status'],
      _count: { status: true },
    });
    return {
      totalOrders: stats._count,
      totalRevenue: stats._sum.total || 0,
      averageOrderValue: stats._avg.total || 0,
      firstOrderDate: stats._min.createdAt,
      lastOrderDate: stats._max.createdAt,
      statusBreakdown: statusCounts.map(s => ({ status: s.status, count: s._count.status })),
    };
  }

  private validateStatusTransition(currentStatus: string, newStatus?: string, orderType?: string) {
    if (!newStatus || currentStatus === newStatus) return;
    const validTransitions: Record<string, string[]> = {
      PENDING: ['ACCEPTED', 'CANCELLED'],
      ACCEPTED: ['READY', 'CANCELLED'],
      READY: this.isSelfServiceOrderType(orderType)
        ? ['DELIVERED', 'CANCELLED']
        : ['DELIVERING', 'CANCELLED'],
      DELIVERING: ['DELIVERED', 'CANCELLED'],
      DELIVERED: [],
      CANCELLED: [],
    };
    if (!validTransitions[currentStatus]?.includes(newStatus)) {
      throw new BadRequestException(`Cannot change order status from ${currentStatus} to ${newStatus}`);
    }
  }

  async acceptOrder(
    orderId: string,
    courierId: string,
    courierVehicle?: string | null,
    courierVillageId?: string | null,
  ) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { user: { select: { pushToken: true } } },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (this.isSelfServiceOrderType(order.type)) {
      throw new BadRequestException('Курьер не нужен для этого типа заказа');
    }
    if (this.orderVehicleClass(order) !== this.normalizeCourierVehicle(courierVehicle)) {
      throw new BadRequestException('Этот заказ для другого транспорта');
    }
    const now = new Date();
    const dispatchVillage = this.activeDispatchVillage(order, now);
    if (dispatchVillage && dispatchVillage !== courierVillageId) {
      throw new BadRequestException('Заказ пока доступен курьерам села ресторана, попробуйте через пару минут');
    }
    const isTaxi = order.type === 'TAXI';
    const isDirect = this.isDirectOrderType(order.type);
    // Еду можно взять, не дожидаясь ресторана; статус DELIVERING ставит pickupOrder
    const acceptableStatuses = isDirect ? ['READY'] : ['PENDING', 'ACCEPTED', 'READY'];
    if (!acceptableStatuses.includes(order.status)) {
      throw new BadRequestException('Order is not ready for delivery');
    }
    if (order.courierId) {
      throw new BadRequestException('Order already taken by another courier');
    }

    // Условие в самом UPDATE: если двое нажали одновременно, заказ получит только один
    const { count } = await this.prisma.order.updateMany({
      where: {
        id: orderId,
        status: { in: acceptableStatuses },
        courierId: null,
      },
      data: isDirect
        ? { courierId, status: 'DELIVERING', deliveryTime: new Date() }
        : { courierId },
    });
    if (count === 0) {
      throw new BadRequestException('Order already taken by another courier');
    }

    const updated = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        items: true,
        courier: { select: { id: true, name: true, phone: true } },
        user: { select: { id: true, name: true, email: true, phone: true, address: true, pushToken: true } },
      },
    });

    // Уведомляем клиента
    if (updated.user?.pushToken) {
      await this.notificationsService.sendPushNotification(
        updated.user.pushToken,
        isTaxi ? '🚕 Курьер в пути!' : isDirect ? '📦 Курьер принял вызов' : '🚴 Курьер назначен',
        isDirect
          ? `Курьер выехал по заказу #${order.reference}`
          : `Курьер едет в ресторан за вашим заказом #${order.reference}`,
        { orderId },
      );
    }

    return this.formatOrderResponse(updated);
  }

  /** Курьер забрал еду в ресторане — для клиента заказ становится «Доставляется». */
  async pickupOrder(orderId: string, courierId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.courierId !== courierId) {
      throw new ForbiddenException('You are not the courier for this order');
    }
    if (order.status === 'DELIVERING') {
      throw new BadRequestException('Order is already picked up');
    }
    if (order.status === 'ACCEPTED') {
      throw new BadRequestException('Restaurant has not marked the order as ready yet');
    }
    if (order.status !== 'READY') {
      throw new BadRequestException(`Cannot pick up order with status ${order.status}`);
    }

    const { count } = await this.prisma.order.updateMany({
      where: { id: orderId, courierId, status: 'READY' },
      data: { status: 'DELIVERING', deliveryTime: new Date() },
    });
    if (count === 0) {
      throw new BadRequestException('Order status has changed, refresh and try again');
    }

    const updated = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        items: true,
        courier: { select: { id: true, name: true, phone: true } },
        user: { select: { id: true, name: true, email: true, phone: true, address: true, pushToken: true } },
      },
    });

    if (updated.user?.pushToken) {
      await this.notificationsService.sendPushNotification(
        updated.user.pushToken,
        '🚴 Курьер в пути!',
        `Курьер забрал ваш заказ #${order.reference}`,
        { orderId },
      );
    }

    return this.formatOrderResponse(updated);
  }

  async updateLocation(orderId: string, courierId: string, lat: number, lng: number) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.courierId !== courierId) {
      throw new ForbiddenException('You are not the courier for this order');
    }

    return this.prisma.order.update({
      where: { id: orderId },
      data: {
        courierLat: lat,
        courierLng: lng,
        courierUpdatedAt: new Date(),
      },
      select: { id: true, courierLat: true, courierLng: true, courierUpdatedAt: true },
    });
  }

  private async attachProductsToOrderItems(
    orders: Array<{ items: Array<{ productId: string; product?: unknown }> }>,
  ) {
    const productIds = [
      ...new Set(
        orders.flatMap(order => order.items.map(item => item.productId).filter(Boolean)),
      ),
    ];
    if (productIds.length === 0) {
      return;
    }

    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
      select: {
        id: true,
        restaurantId: true,
        restaurant: { select: this.restaurantSummarySelect() },
      },
    });
    const byId = new Map(products.map(product => [product.id, product]));

    for (const order of orders) {
      for (const item of order.items) {
        if (!item.product) {
          item.product = byId.get(item.productId) ?? null;
        }
      }
    }
  }

  private orderListInclude(options?: { userPushToken?: boolean }) {
    return {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          address: true,
          ...(options?.userPushToken ? { pushToken: true } : {}),
        },
      },
      courier: { select: { id: true, name: true, phone: true } },
      items: {
        include: {
          product: {
            select: {
              restaurantId: true,
              restaurant: { select: this.restaurantSummarySelect() },
            },
          },
        },
      },
    };
  }

  private restaurantSummarySelect() {
    return {
      id: true,
      name: true,
      phone: true,
      address: true,
      lat: true,
      lng: true,
      section: true,
      owner: { select: { phone: true } },
    } as const;
  }

  private async getOrderForAccessCheck(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        items: { include: { product: { select: { restaurantId: true } } } },
      },
    });
    if (!order) {
      throw new NotFoundException(`Order with ID ${id} not found`);
    }
    return order;
  }

  private async getRestaurantIdsForOrder(orderId: string): Promise<string[]> {
    const items = await this.prisma.orderItem.findMany({
      where: { orderId },
      select: { product: { select: { restaurantId: true } } },
    });
    return [...new Set(items.map(item => item.product.restaurantId))];
  }

  private async assertCanAccessRestaurantOrders(actor: User, restaurantId: string) {
    if (actor.role === Role.ADMIN) {
      return;
    }
    if (actor.role !== Role.RESTAURANT) {
      throw new ForbiddenException('Access denied');
    }
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { ownerId: true },
    });
    if (!restaurant || restaurant.ownerId !== actor.id) {
      throw new ForbiddenException('Access denied');
    }
  }

  private async assertCanUpdateOrderStatus(
    actor: User,
    order: { id: string; status: string; courierId: string | null; userId: string | null; type?: string },
    newStatus: string,
  ) {
    if (actor.role === Role.ADMIN) {
      return;
    }

    // Клиент отменяет свой заказ по правилам клиента, какая бы роль ни была у аккаунта
    if (newStatus === 'CANCELLED' && order.userId === actor.id) {
      if (this.customerCanCancel(order)) {
        return;
      }
      if (actor.role !== Role.RESTAURANT) {
        throw new BadRequestException(
          this.isDirectOrderType(order.type)
            ? 'Курьер уже принял заказ, отменить его нельзя'
            : 'Ресторан уже принял заказ, отменить его нельзя',
        );
      }
    }

    if (actor.role === Role.RESTAURANT) {
      if (this.isDirectOrderType(order.type)) {
        throw new ForbiddenException('Restaurant cannot manage taxi orders');
      }
      const restaurantIds = await this.getRestaurantIdsForOrder(order.id);
      const owns = await this.prisma.restaurant.count({
        where: { ownerId: actor.id, id: { in: restaurantIds } },
      });
      if (!owns) {
        throw new ForbiddenException('You cannot manage this order');
      }
      const allowed = this.isSelfServiceOrderType(order.type)
        ? ['ACCEPTED', 'READY', 'DELIVERED', 'CANCELLED']
        : ['ACCEPTED', 'READY', 'CANCELLED'];
      if (!allowed.includes(newStatus)) {
        throw new ForbiddenException('Restaurant can only accept, mark ready, or cancel orders');
      }
      return;
    }

    if (actor.role === Role.COURIER) {
      if (newStatus === 'DELIVERED' && order.courierId === actor.id) {
        return;
      }
      throw new ForbiddenException('Courier can only mark their delivery as delivered');
    }

    throw new ForbiddenException('Access denied');
  }

  private customerCanCancel(order: { status: string; courierId: string | null; type?: string }) {
    if (this.isDirectOrderType(order.type)) {
      return ['PENDING', 'READY'].includes(order.status) && !order.courierId;
    }
    return order.status === 'PENDING';
  }

  private formatOrderResponse(order: any) {
    const { user, items, courier, ...rest } = order;
    const restaurantsMap = new Map<
      string,
      {
        id: string;
        name: string;
        phone: string | null;
        address: string | null;
        lat: number | null;
        lng: number | null;
        section: string;
      }
    >();

    const formattedItems = (items ?? []).map((item: any) => {
      const restaurant = item.product?.restaurant;
      if (restaurant) {
        restaurantsMap.set(restaurant.id, {
          id: restaurant.id,
          name: restaurant.name,
          phone: restaurant.phone || restaurant.owner?.phone || null,
          address: restaurant.address || null,
          lat: restaurant.lat ?? null,
          lng: restaurant.lng ?? null,
          section: restaurant.section ?? 'FOOD',
        });
      }
      const { product, ...itemRest } = item;
      return {
        ...itemRest,
        restaurantId: product?.restaurantId ?? null,
        restaurantName: restaurant?.name ?? null,
      };
    });

    return {
      ...rest,
      items: formattedItems,
      restaurants: [...restaurantsMap.values()],
      user: user ? { id: user.id, name: user.name, email: user.email, phone: user.phone, address: user.address } : null,
      courier: courier ? { id: courier.id, name: courier.name, phone: courier.phone } : null,
      total: order.total,
    };
  }
}

