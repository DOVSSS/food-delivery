import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Request,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorator/roles.decorator';
import { VillageService } from './village.service';
import { CreateVillageDto, SetVillageRoutesDto, UpdateVillageDto } from './dto/village.dto';

const validate = new ValidationPipe({ transform: true, whitelist: true });

@Controller('villages')
export class VillageController {
  constructor(private readonly villageService: VillageService) {}

  @Get()
  list() {
    return this.villageService.list();
  }

  @Get('all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  listAll() {
    return this.villageService.list(true);
  }

  @Get('routes')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  listRoutes() {
    return this.villageService.listRoutes();
  }

  @Put('routes')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @UsePipes(validate)
  setRoutes(@Body() dto: SetVillageRoutesDto) {
    return this.villageService.setRoutes(dto);
  }

  @Get('delivery-fee')
  @UseGuards(JwtAuthGuard)
  deliveryFee(@Request() req, @Query('restaurantId') restaurantId: string) {
    return this.villageService.deliveryFeeForRestaurant(req.user.id, restaurantId);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @UsePipes(validate)
  create(@Body() dto: CreateVillageDto) {
    return this.villageService.create(dto);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @UsePipes(validate)
  update(@Param('id') id: string, @Body() dto: UpdateVillageDto) {
    return this.villageService.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @HttpCode(200)
  delete(@Param('id') id: string) {
    return this.villageService.delete(id);
  }
}
