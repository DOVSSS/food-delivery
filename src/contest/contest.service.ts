import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { unlink } from 'fs/promises';
import { basename, join } from 'path';
import { PrismaService } from '../prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CONTEST } from './contest.config';
import { UpdateContestBannerDto } from './dto/update-contest-banner.dto';

const uploadDestination =
  process.env.NODE_ENV === 'production' ? '/data/uploads' : './uploads';

@Injectable()
export class ContestService {
  private readonly logger = new Logger(ContestService.name);

  constructor(
    private prisma: PrismaService,
    private notificationsService: NotificationsService,
  ) {}

  private isRunning(now = new Date()) {
    return !CONTEST.endsAt || now < CONTEST.endsAt;
  }

  private qualifyingOrders(): Prisma.OrderWhereInput {
    return {
      status: 'DELIVERED',
      type: { in: CONTEST.orderTypes },
      createdAt: {
        gte: CONTEST.startsAt,
        ...(CONTEST.endsAt ? { lt: CONTEST.endsAt } : {}),
      },
    };
  }

  private countForUser(userId: string) {
    return this.prisma.order.count({ where: { ...this.qualifyingOrders(), userId } });
  }

  private async getSettings() {
    return this.prisma.settings.upsert({
      where: { id: 'default' },
      create: { id: 'default' },
      update: {},
      select: { contestBannerPath: true, contestEnabled: true },
    });
  }

  async getBanner() {
    const s = await this.getSettings();
    return { bannerPath: s.contestBannerPath, enabled: s.contestEnabled };
  }

  async updateBanner(dto: UpdateContestBannerDto) {
    const prev = await this.getSettings();
    await this.prisma.settings.update({
      where: { id: 'default' },
      data: {
        ...(dto.bannerPath !== undefined ? { contestBannerPath: dto.bannerPath } : {}),
        ...(dto.enabled !== undefined ? { contestEnabled: dto.enabled } : {}),
      },
    });
    if (dto.bannerPath !== undefined && prev.contestBannerPath !== dto.bannerPath) {
      await this.removeUpload(prev.contestBannerPath);
    }
    return this.getBanner();
  }

  async deleteBanner() {
    const prev = await this.getSettings();
    await this.prisma.settings.update({
      where: { id: 'default' },
      data: { contestBannerPath: null },
    });
    await this.removeUpload(prev.contestBannerPath);
    return this.getBanner();
  }

  private async removeUpload(path: string | null) {
    if (!path?.startsWith('/uploads/')) return;
    await unlink(join(uploadDestination, basename(path))).catch(() => undefined);
  }

  async getProgress(userId: string) {
    if (!this.isRunning()) return null;
    const settings = await this.getSettings();
    if (!settings.contestEnabled) return null;
    const count = await this.countForUser(userId);
    return {
      id: CONTEST.id,
      title: CONTEST.title,
      prizes: CONTEST.prizes,
      startsAt: CONTEST.startsAt.toISOString(),
      endsAt: CONTEST.endsAt?.toISOString() ?? null,
      requiredOrders: CONTEST.requiredOrders,
      done: Math.min(count, CONTEST.requiredOrders),
      isParticipant: count >= CONTEST.requiredOrders,
      bannerPath: settings.contestBannerPath,
    };
  }

  async getParticipants() {
    const groups = await this.prisma.order.groupBy({
      by: ['userId'],
      where: { ...this.qualifyingOrders(), userId: { not: null } },
      _count: { _all: true },
      having: { userId: { _count: { gte: CONTEST.requiredOrders } } },
    });
    const ids = groups.map(g => g.userId as string);
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, phone: true },
    });
    const byId = new Map(users.map(u => [u.id, u]));
    return groups
      .map(g => ({ ...byId.get(g.userId as string), orders: g._count._all }))
      .sort((a, b) => b.orders - a.orders);
  }

  /** Вызывается после перевода заказа в DELIVERED. */
  async onOrderDelivered(order: {
    userId: string | null;
    type: string;
    createdAt: Date;
    user?: { pushToken?: string | null } | null;
  }) {
    try {
      if (!order.userId || !this.isRunning()) return;
      if (!CONTEST.orderTypes.includes(order.type)) return;
      if (order.createdAt < CONTEST.startsAt) return;
      if (CONTEST.endsAt && order.createdAt >= CONTEST.endsAt) return;

      const count = await this.countForUser(order.userId);
      if (count === CONTEST.requiredOrders && order.user?.pushToken) {
        await this.notificationsService.sendPushNotification(
          order.user.pushToken,
          '🎉 Вы участник конкурса!',
          `Вы сделали ${CONTEST.requiredOrders} заказа и участвуете в розыгрыше призов`,
          { type: 'contest' },
        );
      }
    } catch (err: any) {
      this.logger.error(`Contest hook failed: ${err?.message ?? err}`);
    }
  }
}
