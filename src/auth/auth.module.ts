import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthController } from './auth.controller';
import { DashboardAuthGuard } from './dashboard-auth.guard';
import { OwnerGuard } from './owner.guard';
import { UserAuthGuard } from './user-auth.guard';
import { UsersService } from './users.service';

@Module({
  imports: [
    PrismaModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: { expiresIn: '30d' },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [UsersService, UserAuthGuard, DashboardAuthGuard, OwnerGuard],
  exports: [JwtModule, UsersService, UserAuthGuard, DashboardAuthGuard, OwnerGuard],
})
export class AuthModule {}
