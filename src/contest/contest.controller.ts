import {
  Body,
  Controller,
  Delete,
  Get,
  Put,
  Request,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorator/roles.decorator';
import { ContestService } from './contest.service';
import { UpdateContestBannerDto } from './dto/update-contest-banner.dto';

@Controller('contest')
export class ContestController {
  constructor(private readonly contestService: ContestService) {}

  @Get('me')
  @UseGuards(JwtAuthGuard)
  getMyProgress(@Request() req) {
    return this.contestService.getProgress(req.user.id);
  }

  @Get('participants')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  getParticipants() {
    return this.contestService.getParticipants();
  }

  @Get('banner')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  getBanner() {
    return this.contestService.getBanner();
  }

  @Put('banner')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @UsePipes(new ValidationPipe({ whitelist: true }))
  updateBanner(@Body() dto: UpdateContestBannerDto) {
    return this.contestService.updateBanner(dto);
  }

  @Delete('banner')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  deleteBanner() {
    return this.contestService.deleteBanner();
  }
}
