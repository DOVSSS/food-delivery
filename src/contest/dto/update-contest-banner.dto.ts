import { IsBoolean, IsOptional, IsString, Matches } from 'class-validator';

export class UpdateContestBannerDto {
  @IsOptional()
  @IsString()
  @Matches(/^\/uploads\/[\w.-]+$/, { message: 'Некорректный путь картинки' })
  bannerPath?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}
