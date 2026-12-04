import { Body, Controller, HttpCode, Post, Req, UsePipes, ValidationPipe } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { AuthDto } from './dto/auth.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { CheckPhoneCallDto, SendPhoneCodeDto, VerifyPhoneCodeDto } from './dto/phone-auth.dto';
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}


@UsePipes(new ValidationPipe)
  @HttpCode(200)
  @Post('login')
  async login(@Body() dto: AuthDto){
    return this.authService.login(dto)
  }

@UsePipes(new ValidationPipe)
  @HttpCode(200)
  @Post('login/access-token')
  async getNewTokens(@Body() dto: RefreshTokenDto){
    return this.authService.getNewTokens(dto.refreshToken)
  }


  @UsePipes(new ValidationPipe)
  @HttpCode(200)
  @Post('register')
  async register(@Body() dto: AuthDto){
    return this.authService.register(dto)
  }

  @UsePipes(new ValidationPipe)
  @HttpCode(200)
  @Post('phone/send-code')
  async sendPhoneCode(@Body() dto: SendPhoneCodeDto, @Req() req: Request){
    const forwarded = req.headers['x-forwarded-for']
    const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0].trim() || req.ip || ''
    return this.authService.sendPhoneCode(dto, ip)
  }

  @UsePipes(new ValidationPipe)
  @HttpCode(200)
  @Post('phone/check-call')
  async checkPhoneCall(@Body() dto: CheckPhoneCallDto){
    return this.authService.checkPhoneCall(dto)
  }

  @UsePipes(new ValidationPipe)
  @HttpCode(200)
  @Post('phone/verify')
  async verifyPhoneCode(@Body() dto: VerifyPhoneCodeDto){
    return this.authService.verifyPhoneCode(dto)
  }
}
