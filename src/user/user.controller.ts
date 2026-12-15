// src/user/user.controller.ts
import { 
  Controller, 
  Get, 
  Post, 
  Body, 
  Patch, 
  Param, 
  Delete, 
  HttpCode, 
  HttpStatus,
  UsePipes,
  ValidationPipe,
  UseGuards,
  Request,
  ForbiddenException,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { UserService } from './user.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UpdateCourierVehicleDto } from './dto/update-courier-vehicle.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorator/roles.decorator';
import { VillageService } from '../village/village.service';
import { SetMyVillageDto } from '../village/dto/village.dto';

const admin = [JwtAuthGuard, RolesGuard] as const;

@Controller('users')
export class UserController {
  constructor(
    private readonly userService: UserService,
    private readonly villageService: VillageService,
  ) {}

  @Get('me/courier-vehicle')
  @UseGuards(...admin)
  @Roles(Role.COURIER)
  getCourierVehicle(@Request() req) {
    return this.userService.getCourierVehicle(req.user.id);
  }

  @Patch('me/courier-vehicle')
  @UseGuards(...admin)
  @Roles(Role.COURIER)
  @UsePipes(new ValidationPipe({ transform: true }))
  setCourierVehicle(@Request() req, @Body() dto: UpdateCourierVehicleDto) {
    return this.userService.setCourierVehicle(req.user.id, dto.courierVehicle);
  }

  @Get('me/village')
  @UseGuards(JwtAuthGuard)
  getMyVillage(@Request() req) {
    return this.userService.getVillage(req.user.id);
  }

  @Patch('me/village')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true }))
  async setMyVillage(@Request() req, @Body() dto: SetMyVillageDto) {
    if (dto.villageId) await this.villageService.assertSelectable(dto.villageId);
    return this.userService.setVillage(req.user.id, dto.villageId);
  }

  @Patch(':id/village')
  @UseGuards(...admin)
  @Roles(Role.ADMIN)
  @UsePipes(new ValidationPipe({ transform: true }))
  async setUserVillage(@Param('id') id: string, @Body() dto: SetMyVillageDto) {
    if (dto.villageId) await this.villageService.findOrThrow(dto.villageId);
    return this.userService.setVillage(id, dto.villageId);
  }

  @Post()
  @UseGuards(...admin)
  @Roles(Role.ADMIN)
  @UsePipes(new ValidationPipe({ transform: true }))
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createUserDto: CreateUserDto) {
    return this.userService.create(createUserDto);
  }

  @Get()
  @UseGuards(...admin)
  @Roles(Role.ADMIN)
  findAll() {
    return this.userService.findAll();
  }

  @Get('email/:email')
  @UseGuards(...admin)
  @Roles(Role.ADMIN)
  findByEmail(@Param('email') email: string) {
    return this.userService.findByEmail(email);
  }

  @Get('name/:name')
  @UseGuards(...admin)
  @Roles(Role.ADMIN)
  findByName(@Param('name') name: string) {
    return this.userService.findByName(name);
  }

  @Get(':id/orders')
  @UseGuards(...admin)
  @Roles(Role.ADMIN)
  getUserOrders(@Param('id') id: string) {
    return this.userService.getUserOrders(id);
  }

  @Get(':id')
  @UseGuards(...admin)
  @Roles(Role.ADMIN)
  findById(@Param('id') id: string) {
    return this.userService.findById(id);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  @UsePipes(new ValidationPipe({ transform: true }))
  update(@Param('id') id: string, @Body() updateUserDto: UpdateUserDto, @Request() req) {
    const isAdmin = req.user?.role === Role.ADMIN;
    if (!isAdmin && req.user?.id !== id) {
      throw new ForbiddenException('Можно менять только свой профиль');
    }
    if (!isAdmin) {
      delete updateUserDto.role;
    }
    return this.userService.update(id, updateUserDto);
  }

  @Delete('me')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteMe(@Request() req) {
    return this.userService.delete(req.user.id);
  }

  @Delete(':id')
  @UseGuards(...admin)
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  delete(@Param('id') id: string) {
    return this.userService.delete(id);
  }
}
