// src/user/user.service.ts
import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import * as argon2 from 'argon2';

@Injectable()
export class UserService {
  constructor(private prisma: PrismaService) {}

  async getCourierVehicle(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { courierVehicle: true },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async setCourierVehicle(id: string, courierVehicle: string) {
    return this.prisma.user.update({
      where: { id },
      data: { courierVehicle },
      select: { courierVehicle: true },
    });
  }

  async getVillage(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { villageId: true, village: { select: { id: true, name: true } } },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async setVillage(id: string, villageId: string | null) {
    return this.prisma.user.update({
      where: { id },
      data: { villageId },
      select: { villageId: true, village: { select: { id: true, name: true } } },
    });
  }

  async create(createUserDto: CreateUserDto) {
    // Проверка на существующего пользователя
    const existingUser = await this.prisma.user.findUnique({
      where: { email: createUserDto.email },
    });

    if (existingUser) {
      throw new ConflictException('User with this email already exists');
    }

    // Хеширование пароля с помощью argon2
    const hashedPassword = await argon2.hash(createUserDto.password);

    const user = await this.prisma.user.create({
      data: {
        email: createUserDto.email,
        password: hashedPassword,
        name: createUserDto.name,
        avatarPath: createUserDto.avatarPath || '/uploads/default-avatar.png',
        phone: createUserDto.phone || '',
        ...(createUserDto.role ? { role: createUserDto.role } : {}),
      },
    });
    return this.withoutSecrets(user);
  }

  async update(id: string, updateUserDto: UpdateUserDto) {
    // Проверяем существует ли пользователь
    const current = await this.findById(id);

    delete (updateUserDto as { phoneVerified?: unknown }).phoneVerified;
    const digits = (p: string) => p.replace(/\D/g, '').slice(-10);
    const phoneChanged =
      updateUserDto.phone !== undefined && digits(updateUserDto.phone) !== digits(current.phone);

    // Если есть новый email, проверяем уникальность
    if (updateUserDto.email) {
      const existingUser = await this.prisma.user.findFirst({
        where: {
          email: updateUserDto.email,
          NOT: { id }
        }
      });

      if (existingUser) {
        throw new ConflictException('User with this email already exists');
      }
    }

    // Хешируем новый пароль если он есть
    let hashedPassword: string | undefined;
    if (updateUserDto.password) {
      hashedPassword = await argon2.hash(updateUserDto.password);
    }

    return this.prisma.user.update({
      where: { id },
      data: {
        ...updateUserDto,
        password: hashedPassword,
        ...(phoneChanged ? { phoneVerified: false } : {}),
      },
      select: {
        id: true,
        email: true,
        name: true,
        avatarPath: true,
        phone: true,
        address: true,
        role: true,
        createdAt: true,
        updatedAt: true,
      }
    });
  }

  
  async findAll() {
    const users = await this.prisma.user.findMany({
      include: {
        orders: {
          select: {
            id: true,
            reference: true,
            status: true,
            total: true,
            createdAt: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return users.map(({ password, pushToken, address, ...user }) => user);
  }

  async findById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: {
        orders: {
          orderBy: {
            createdAt: 'desc'
          }
        }
      }
    });

    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }

    return this.withoutSecrets(user);
  }

  async findByEmail(email: string) {
    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      throw new NotFoundException(`User with email ${email} not found`);
    }

    return this.withoutSecrets(user);
  }

  async findByName(name: string) {
    const user = await this.prisma.user.findFirst({
      where: { name },
    });

    if (!user) {
      throw new NotFoundException(`User with name ${name} not found`);
    }

    return this.withoutSecrets(user);
  }

  async delete(id: string) {
    await this.findById(id);
    
    const user = await this.prisma.user.delete({
      where: { id },
    });
    return this.withoutSecrets(user);
  }

  private withoutSecrets<T extends { password?: string; pushToken?: string | null }>(user: T) {
    const { password: _password, pushToken: _pushToken, ...safe } = user;
    return safe;
  }

  async savePushToken(userId: string, token: string) {
  return this.prisma.user.update({
    where: { id: userId },
    data: { pushToken: token },
  });
}

  async getUserOrders(userId: string) {
    await this.findById(userId);
    
    return this.prisma.order.findMany({
      where: { userId },
      include: {
        items: {
          include: {
            product: {
              select: {
                name: true,
                image: true,
              }
            }
          }
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });
  }
}