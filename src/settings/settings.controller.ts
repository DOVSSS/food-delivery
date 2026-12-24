import { Body, Controller, Get, Patch, UsePipes, ValidationPipe } from '@nestjs/common';
import { SettingsService } from './settings.service';
import { UpdateSettingsDto } from './dto/update-settings.dto';

@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  get() {
    return this.settingsService.get();
  }

  @Patch()
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  update(@Body() dto: UpdateSettingsDto) {
    return this.settingsService.update(dto);
  }
}