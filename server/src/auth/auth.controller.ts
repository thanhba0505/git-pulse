import {
  Controller,
  Post,
  Get,
  Body,
  Res,
  Req,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { Response, Request } from 'express';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { GoogleLoginDto } from './dto/google-login.dto';
import { SsoCallbackDto } from './dto/sso-callback.dto';
import { JwtAuthGuard, AuthenticatedUser } from './guards/jwt-auth.guard';

@ApiTags('Authentication & Gateway SSO')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Đăng nhập bằng tên người dùng hoặc email và mật khẩu',
  })
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) response: Response) {
    const user = await this.authService.validateUser(dto);
    return this.authService.login(user, response);
  }

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Đăng ký tài khoản mới' })
  async register(@Body() dto: RegisterDto, @Res({ passthrough: true }) response: Response) {
    return this.authService.register(dto, response);
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Yêu cầu khôi phục mật khẩu' })
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto.email);
  }

  @Post('sso/callback')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Xác thực Single Sign-On (SSO) từ Central Gateway qua PKCE',
  })
  async loginWithSso(@Body() dto: SsoCallbackDto, @Res({ passthrough: true }) response: Response) {
    return this.authService.loginWithSso(dto, response);
  }

  @Post('google')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Đăng nhập qua Google OAuth ủy quyền Central Gateway',
  })
  async googleLogin(@Body() dto: GoogleLoginDto, @Res({ passthrough: true }) response: Response) {
    return this.authService.loginWithGoogle(dto, response);
  }

  @Get('dev/users')
  @ApiOperation({
    summary: 'Lấy danh sách tài khoản phục vụ popup đăng nhập nhanh trên dev',
  })
  async getDevUsers() {
    return this.authService.getDevUsers();
  }

  @Get('session')
  @ApiOperation({
    summary: 'Kiểm tra trạng thái phiên đăng nhập hiện tại (không trả 401 khi chưa đăng nhập)',
  })
  async getSession(@Req() req: Request) {
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader?.replace(/^Bearer\s+/i, '').trim();
    const token =
      req.cookies?.['git_pulse_session'] ||
      req.cookies?.['access_token'] ||
      (bearerToken && bearerToken.length > 0 ? bearerToken : undefined);
    return this.authService.resolveSessionToken(token);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Lấy thông tin người dùng đang đăng nhập' })
  async getProfile(@Req() req: Request & { user: AuthenticatedUser }) {
    return { user: req.user };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đăng xuất và xóa phiên làm việc' })
  async logout(@Res({ passthrough: true }) res: Response) {
    const isProduction = process.env.NODE_ENV === 'production';
    const cookieOptions = {
      path: '/',
      sameSite: isProduction ? ('none' as const) : ('lax' as const),
      secure: isProduction,
    };
    res.clearCookie('git_pulse_session', cookieOptions);
    res.clearCookie('access_token', cookieOptions);
    return { success: true };
  }
}
