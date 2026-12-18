import { Module } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ContestService } from './contest.service';
import { ContestController } from './contest.controller';

@Module({
  imports: [NotificationsModule],
  controllers: [ContestController],
  providers: [ContestService, PrismaService, RolesGuard],
  exports: [ContestService],
})
export class ContestModule {}
