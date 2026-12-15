// src/user/user.module.ts
import { Module } from '@nestjs/common';
import { UserService } from './user.service';
import { UserController } from './user.controller';
import { PrismaService } from '../prisma.service';
import { RolesGuard } from '../auth/guards/roles.guard';
import { VillageModule } from '../village/village.module';

@Module({
  imports: [VillageModule],
  controllers: [UserController],
  providers: [UserService, PrismaService, RolesGuard],
  exports: [UserService],
})
export class UserModule {}
