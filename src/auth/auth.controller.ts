import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { UserId } from './current-user.decorator';
import { UserAuthGuard } from './user-auth.guard';
import { UsersService } from './users.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly users: UsersService) {}

  @Post('register')
  register(@Body() body: RegisterDto) {
    return this.users.register(body.email, body.name, body.password);
  }

  @Post('login')
  login(@Body() body: LoginDto) {
    return this.users.login(body.email, body.password);
  }

  @Get('me')
  @UseGuards(UserAuthGuard)
  me(@UserId() userId: string) {
    return this.users.me(userId);
  }
}
