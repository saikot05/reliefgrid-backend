import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { AppConfig } from '../config/configuration.js';
import { MembershipsService } from '../memberships/memberships.service.js';
import { AuthService } from './auth.service.js';
import {
  LoginDto,
  LogoutDto,
  RefreshTokenDto,
  RegisterDto,
} from './dto/auth.dto.js';
import { GetUser, type AuthenticatedUser } from './get-user.decorator.js';
import { RateLimit, RateLimitGuard } from './rate-limit.guard.js';
import { Public } from './roles.decorator.js';

const REFRESH_COOKIE_NAME = 'rg_refresh';
const REFRESH_COOKIE_PATH = '/api/v1/auth';

function parseCookieHeader(
  header: string | undefined,
  name: string,
): string | undefined {
  if (!header) {
    return undefined;
  }
  const pairs = header.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) {
      continue;
    }
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      const raw = pair.slice(idx + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return undefined;
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  private readonly isProd: boolean;
  private readonly refreshMaxAgeMs: number;

  constructor(
    private readonly authService: AuthService,
    private readonly membershipsService: MembershipsService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {
    this.isProd = this.configService.get('nodeEnv', { infer: true }) === 'production';
    const jwtConfig = this.configService.get('jwt', { infer: true });
    this.refreshMaxAgeMs = jwtConfig.refreshExpiresDays * 24 * 60 * 60 * 1000;
  }

  private setRefreshCookie(res: Response, refreshToken: string): void {
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.isProd,
      path: REFRESH_COOKIE_PATH,
      maxAge: this.refreshMaxAgeMs,
    });
  }

  private clearRefreshCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.isProd,
      path: REFRESH_COOKIE_PATH,
    });
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit('register')
  @Post('register')
  @ApiOperation({ summary: 'Self-register a new volunteer user' })
  async register(
    @Body() dto: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.register(dto, {
      userAgent: req.headers['user-agent'] ?? null,
      ipAddress: req.ip ?? null,
    });
    this.setRefreshCookie(res, result.refreshToken);
    return result;
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit('login')
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Authenticate with email and password' })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.authService.validateUser(dto.email, dto.password);
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }
    const result = await this.authService.login(user, {
      userAgent: req.headers['user-agent'] ?? null,
      ipAddress: req.ip ?? null,
    });
    this.setRefreshCookie(res, result.refreshToken);
    return result;
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit('refresh')
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate refresh token and issue new access token' })
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookieToken = parseCookieHeader(
      req.headers['cookie'],
      REFRESH_COOKIE_NAME,
    );
    const rawToken = cookieToken ?? dto.refreshToken;
    if (!rawToken) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    const result = await this.authService.refreshToken(rawToken, {
      userAgent: req.headers['user-agent'] ?? null,
      ipAddress: req.ip ?? null,
    });
    this.setRefreshCookie(res, result.refreshToken);
    return result;
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Revoke current or all refresh token sessions' })
  async logout(
    @GetUser() user: AuthenticatedUser,
    @Body() dto: LogoutDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookieToken = parseCookieHeader(
      req.headers['cookie'],
      REFRESH_COOKIE_NAME,
    );
    const result = await this.authService.logout(
      user.id,
      dto.refreshToken ?? cookieToken,
      {
        userAgent: req.headers['user-agent'] ?? null,
        ipAddress: req.ip ?? null,
      },
    );
    this.clearRefreshCookie(res);
    return result;
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get authenticated user profile and memberships' })
  async me(@GetUser() user: AuthenticatedUser) {
    const memberships = await this.membershipsService.findByUser(user.id);
    return {
      user,
      memberships,
    };
  }
}
