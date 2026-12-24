import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';
import { SettingsService } from './settings/settings.service';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly settingsService: SettingsService,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health')
  health(): { ok: true; ts: string } {
    return { ok: true, ts: new Date().toISOString() };
  }

  @Get('app-version')
  getAppVersion() {
    return this.settingsService.getAppVersion();
  }
}