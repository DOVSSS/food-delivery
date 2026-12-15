import { BadRequestException, HttpException, HttpStatus, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { AuthDto } from './dto/auth.dto';
import { CheckPhoneCallDto, SendPhoneCodeDto, VerifyPhoneCodeDto } from './dto/phone-auth.dto';
import { SmsService } from './sms.service';
import { faker } from '@faker-js/faker';
import * as argon2 from 'argon2';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { User, Role } from '@prisma/client';  // ← Role добавлен

const CODE_TTL_MS = 5 * 60 * 1000
const CODE_MAX_ATTEMPTS = 5
const RESEND_INTERVAL_MS = 60 * 1000
const MAX_CODES_PER_PHONE_PER_DAY = 6
const MAX_CODES_PER_IP_PER_HOUR = 20
const PHONE_EMAIL_DOMAIN = 'phone.dzu'

/** Приводит номер к виду 7XXXXXXXXXX или возвращает null. */
export function normalizePhone(input: string): string | null {
    let digits = (input ?? '').replace(/\D/g, '')
    if (digits.length === 11 && digits.startsWith('8')) digits = '7' + digits.slice(1)
    if (digits.length === 10 && digits.startsWith('9')) digits = '7' + digits
    return /^7\d{10}$/.test(digits) ? digits : null
}

@Injectable()
export class AuthService {
    constructor(
        private prisma: PrismaService,
        private jwt: JwtService,
        private sms: SmsService,
    ) {}

    async sendPhoneCode(dto: SendPhoneCodeDto, ip: string) {
        const phone = normalizePhone(dto.phone)
        if (!phone) throw new BadRequestException('Введите номер в формате +7 900 000-00-00')

        const now = Date.now()
        const last = await this.prisma.phoneCode.findFirst({
            where: { phone },
            orderBy: { createdAt: 'desc' },
        })
        if (last && now - last.createdAt.getTime() < RESEND_INTERVAL_MS) {
            const wait = Math.ceil((RESEND_INTERVAL_MS - (now - last.createdAt.getTime())) / 1000)
            throw new HttpException(`Повторно запросить код можно через ${wait} сек.`, HttpStatus.TOO_MANY_REQUESTS)
        }

        const [perPhone, perIp] = await Promise.all([
            this.prisma.phoneCode.count({
                where: { phone, createdAt: { gte: new Date(now - 24 * 60 * 60 * 1000) } },
            }),
            ip
                ? this.prisma.phoneCode.count({
                    where: { ip, createdAt: { gte: new Date(now - 60 * 60 * 1000) } },
                })
                : Promise.resolve(0),
        ])
        if (perPhone >= MAX_CODES_PER_PHONE_PER_DAY || perIp >= MAX_CODES_PER_IP_PER_HOUR) {
            throw new HttpException('Слишком много попыток, попробуйте позже', HttpStatus.TOO_MANY_REQUESTS)
        }

        if (this.sms.mode === 'callcheck') {
            const check = await this.sms.startCallCheck(phone, ip)
            const token = randomBytes(16).toString('hex')
            await this.prisma.phoneCode.create({
                data: {
                    phone,
                    codeHash: this.hashCode(phone, token),
                    checkId: check.checkId,
                    ip,
                    expiresAt: new Date(now + CODE_TTL_MS),
                },
            })
            return {
                mode: this.sms.mode,
                resendIn: RESEND_INTERVAL_MS / 1000,
                token,
                callPhone: check.callPhone,
                callPhonePretty: check.callPhonePretty,
                callPhone2: check.callPhone2,
                callPhone2Pretty: check.callPhone2Pretty,
            }
        }

        const generated = String(randomInt(1000, 10000))
        const code = await this.sms.sendCode(phone, generated, ip)

        await this.prisma.phoneCode.create({
            data: {
                phone,
                codeHash: this.hashCode(phone, code),
                ip,
                expiresAt: new Date(now + CODE_TTL_MS),
            },
        })

        return { mode: this.sms.mode, resendIn: RESEND_INTERVAL_MS / 1000 }
    }

    async verifyPhoneCode(dto: VerifyPhoneCodeDto) {
        const phone = normalizePhone(dto.phone)
        if (!phone) throw new BadRequestException('Некорректный номер телефона')

        const record = await this.prisma.phoneCode.findFirst({
            where: { phone, checkId: null, usedAt: null, expiresAt: { gt: new Date() } },
            orderBy: { createdAt: 'desc' },
        })
        if (!record || record.attempts >= CODE_MAX_ATTEMPTS) {
            throw new BadRequestException('Код истёк, запросите новый')
        }

        const expected = Buffer.from(record.codeHash, 'hex')
        const actual = Buffer.from(this.hashCode(phone, dto.code), 'hex')
        if (!timingSafeEqual(expected, actual)) {
            await this.prisma.phoneCode.update({
                where: { id: record.id },
                data: { attempts: { increment: 1 } },
            })
            const left = CODE_MAX_ATTEMPTS - record.attempts - 1
            throw new BadRequestException(left > 0 ? `Неверный код, осталось попыток: ${left}` : 'Код истёк, запросите новый')
        }

        await this.prisma.phoneCode.update({
            where: { id: record.id },
            data: { usedAt: new Date() },
        })

        return this.completePhoneLogin(phone)
    }

    /** Приложение опрашивает этот метод, пока пользователь звонит на выданный номер. */
    async checkPhoneCall(dto: CheckPhoneCallDto) {
        const phone = normalizePhone(dto.phone)
        if (!phone) throw new BadRequestException('Некорректный номер телефона')

        const record = await this.prisma.phoneCode.findFirst({
            where: { phone, checkId: { not: null }, usedAt: null, expiresAt: { gt: new Date() } },
            orderBy: { createdAt: 'desc' },
        })
        const expected = record ? Buffer.from(record.codeHash, 'hex') : null
        const actual = Buffer.from(this.hashCode(phone, dto.token), 'hex')
        if (!record?.checkId || !expected || !timingSafeEqual(expected, actual)) {
            throw new BadRequestException('Время на звонок истекло, попробуйте снова')
        }

        const status = await this.sms.getCallCheckStatus(record.checkId)
        if (status === 'pending') return { status: 'pending' as const }
        if (status === 'expired') throw new BadRequestException('Время на звонок истекло, попробуйте снова')

        const { count } = await this.prisma.phoneCode.updateMany({
            where: { id: record.id, usedAt: null },
            data: { usedAt: new Date() },
        })
        if (count === 0) throw new BadRequestException('Время на звонок истекло, попробуйте снова')

        return { status: 'ok' as const, ...(await this.completePhoneLogin(phone)) }
    }

    private async completePhoneLogin(phone: string) {
        const user = await this.findOrCreatePhoneUser(phone)
        const tokens = await this.issueTokens(user.id, user.role)
        return {
            user: this.returnUserFields(user),
            isNewUser: !user.name.trim(),
            ...tokens,
        }
    }

    /**
     * Ищет клиента по последним 10 цифрам телефона: старые аккаунты хранят номер в произвольном формате.
     * Курьеры, рестораны и админы по СМС не входят — только роль USER.
     */
    private async findOrCreatePhoneUser(phone: string): Promise<User> {
        const last10 = phone.slice(1)
        const formatted = `+${phone}`

        const matches = await this.prisma.$queryRaw<{ id: string }[]>`
            SELECT u.id FROM users u
            WHERE u.role = 'USER'
              AND right(regexp_replace(u.phone, '\\D', '', 'g'), 10) = ${last10}
            ORDER BY u.phone_verified DESC,
                     (SELECT count(*) FROM orders o WHERE o."userId" = u.id) DESC,
                     u.created_at ASC
            LIMIT 1`

        let existingId = matches[0]?.id
        if (!existingId) {
            const byEmail = await this.prisma.user.findUnique({
                where: { email: `${phone}@${PHONE_EMAIL_DOMAIN}` },
            })
            if (byEmail?.role === Role.USER) existingId = byEmail.id
        }

        if (existingId) {
            return this.prisma.user.update({
                where: { id: existingId },
                data: { phone: formatted, phoneVerified: true },
            })
        }

        return this.prisma.user.create({
            data: {
                email: `${phone}@${PHONE_EMAIL_DOMAIN}`,
                password: await argon2.hash(randomBytes(32).toString('hex')),
                name: '',
                phone: formatted,
                phoneVerified: true,
                avatarPath: '/uploads/default-avatar.png',
            },
        })
    }

    private hashCode(phone: string, code: string) {
        const secret = process.env.JWT_SECRET ?? ''
        return createHash('sha256').update(`${phone}:${code}:${secret}`).digest('hex')
    }

    async login(dto: AuthDto) {
        const user = await this.validateUser(dto)
        const tokens = await this.issueTokens(user.id, user.role)  // ← role
        return {
            user: this.returnUserFields(user),
            ...tokens
        }
    }

    async getNewTokens(refreshToken: string) {
        const result = await this.jwt.verifyAsync(refreshToken)
        if (!result) throw new UnauthorizedException('invalid refresh token')

        const user = await this.prisma.user.findUnique({
            where: { id: result.id }
        })
        if (!user) throw new NotFoundException('пользователь не найден')

        const tokens = await this.issueTokens(user.id, user.role)  // ← role

        return {
            user: this.returnUserFields(user),
            ...tokens
        }
    }

    async register(dto: AuthDto) {
        const oldUser = await this.prisma.user.findUnique({
            where: { email: dto.email }
        })
        if (oldUser) throw new BadRequestException('такой email уже существует')

       const user = await this.prisma.user.create({
  data: {
    email: dto.email,
    name: dto.name ?? faker.person.firstName(),
    phone: dto.phone ?? '',
    address: dto.address ?? '',
    password: await argon2.hash(dto.password),
    avatarPath: '/uploads/default-avatar.png',
  }
})

        const tokens = await this.issueTokens(user.id, user.role)  // ← role

        return {
            user: this.returnUserFields(user),
            ...tokens
        }
    }

    private async issueTokens(userId: string, role: Role) {  // ← role параметр
        const data = { id: userId, role }  // ← role в payload

        const isAdmin = role === Role.ADMIN
        const accessToken = this.jwt.sign(data, { expiresIn: isAdmin ? '1d' : '1h' })
        const refreshToken = this.jwt.sign(data, { expiresIn: isAdmin ? '1d' : '15d' })
        return { accessToken, refreshToken }
    }

   private returnUserFields(user: User) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    phone: user.phone,
    address: user.address,
    role: user.role,
    villageId: user.villageId,
  }
}

    private async validateUser(dto: AuthDto) {
        const user = await this.prisma.user.findUnique({
            where: { email: dto.email }
        })
        if (!user) throw new NotFoundException('пользователь не найден')

        const isValid = await argon2.verify(user.password, dto.password)
        if (!isValid) throw new UnauthorizedException('invalid password')

        return user
    }
}