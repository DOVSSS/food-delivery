import { IsString, Length, Matches } from 'class-validator'

export class SendPhoneCodeDto {
  @IsString()
  @Length(10, 20)
  phone: string
}

export class CheckPhoneCallDto {
  @IsString()
  @Length(10, 20)
  phone: string

  @IsString()
  @Matches(/^[a-f0-9]{32}$/, { message: 'Сессия входа устарела' })
  token: string
}

export class VerifyPhoneCodeDto {
  @IsString()
  @Length(10, 20)
  phone: string

  @IsString()
  @Matches(/^\d{4,6}$/, { message: 'Неверный формат кода' })
  code: string
}
