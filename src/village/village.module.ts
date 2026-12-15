import { Module } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { SettingsModule } from '../settings/settings.module';
import { RolesGuard } from '../auth/guards/roles.guard';
import { VillageController } from './village.controller';
import { VillageService } from './village.service';

@Module({
  imports: [SettingsModule],
  controllers: [VillageController],
  providers: [VillageService, PrismaService, RolesGuard],
  exports: [VillageService],
})
export class VillageModule {}
