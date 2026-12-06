import {
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorator/roles.decorator';
import { PrismaService } from '../prisma.service';
import { BroadcastPushDto } from './dto/broadcast-push.dto';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly notificationsService: NotificationsService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('clients-audience')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  async clientsAudience() {
    const totalClients = await this.prisma.user.count({
      where: { role: Role.USER },
    });
    const withPushToken = await this.prisma.user.count({
      where: { role: Role.USER, pushToken: { not: null } },
    });
    return {
      totalClients,
      withPushToken,
      withoutPushToken: totalClients - withPushToken,
    };
  }

  @Post('broadcast/clients')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @UsePipes(new ValidationPipe({ whitelist: true }))
  async broadcastToClients(@Body() dto: BroadcastPushDto) {
    const users = await this.prisma.user.findMany({
      where: { role: Role.USER, pushToken: { not: null } },
      select: { pushToken: true },
    });
    const tokens = users
      .map(u => u.pushToken)
      .filter((t): t is string => !!t);

    const { attempted, errors } =
      await this.notificationsService.sendBroadcastToTokens(
        tokens,
        dto.title.trim(),
        dto.body.trim(),
      );

    return {
      attempted,
      delivered: attempted - errors,
      errors,
      totalClients: await this.prisma.user.count({ where: { role: Role.USER } }),
    };
  }
}