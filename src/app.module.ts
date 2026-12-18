import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { ConfigModule } from '@nestjs/config';
import { RestaurantModule } from './restaurant/restaurant.module';
import { ProductModule } from './product/product.module';
import { UserModule } from './user/user.module';
import { PrismaService } from './prisma.service';
import { OrderModule } from './order/order.module';
import { UploadModule } from './upload/upload.module';  // ← добавить
import { CategoryModule } from './category/category.module';
import { SettingsModule } from './settings/settings.module';
import { MediaModule } from './media/media.module';
import { LegalController } from './legal/legal.controller';
import { RevenueModule } from './revenue/revenue.module';
import { NotificationsModule } from './notifications/notifications.module';
import { VillageModule } from './village/village.module';
import { ContestModule } from './contest/contest.module';

@Module({
  imports: [
    ConfigModule.forRoot(),
    AuthModule,
    RestaurantModule,
    ProductModule,
    UserModule,
    OrderModule,
    UploadModule, 
     CategoryModule,
     SettingsModule,
     MediaModule,
     RevenueModule,
     NotificationsModule,
     VillageModule,
     ContestModule,
  ],
  controllers: [AppController, LegalController],
  providers: [AppService, PrismaService],
})
export class AppModule {}