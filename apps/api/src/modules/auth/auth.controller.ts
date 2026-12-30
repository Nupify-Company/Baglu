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
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AuthService, type AuthenticatedUser } from './auth.service.js';
import { LoginDto } from './dto/login.dto.js';
import {
  ForgotPasswordDto,
  ResetPasswordDto,
} from './dto/password-reset.dto.js';
import { PasswordResetService } from './password-reset.service.js';
import { LoginOriginGuard, OriginGuard } from './origin.guard.js';
import { SessionCookies } from './session-cookies.js';
import {
  type ClientMeta,
  INVALID_SESSION_MESSAGE,
  SessionService,
} from './session.service.js';

const clientMeta = (request: FastifyRequest): ClientMeta => ({
  userAgent: request.headers['user-agent'] ?? null,
  ip: request.ip ?? null,
});

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly cookies: SessionCookies,
    private readonly passwordReset: PasswordResetService,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UseGuards(LoginOriginGuard, ThrottlerGuard)
  @ApiOperation({ summary: 'Validate credentials and start a session' })
  @ApiResponse({ status: 200, description: 'Session cookies were set' })
  @ApiResponse({ status: 401, description: 'Invalid credentials' })
  @ApiResponse({ status: 403, description: 'Origin not allowed' })
  @ApiResponse({ status: 429, description: 'Too many attempts' })
  async login(
    @Body() dto: LoginDto,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<{ user: AuthenticatedUser }> {
    const user = await this.auth.validateCredentials(dto.email, dto.password);
    const session = await this.sessions.createSession(
      user.id,
      clientMeta(request),
    );
    this.cookies.set(reply, session);
    return { user };
  }

  // Public to the access-token guard: it is authenticated by the refresh
  // cookie (and OriginGuard), not by an access token.
  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: 'Rotate the refresh token and renew access' })
  @ApiResponse({ status: 200, description: 'New session cookies were set' })
  @ApiResponse({ status: 401, description: 'Invalid or expired session' })
  @ApiResponse({ status: 403, description: 'Origin not allowed' })
  async refresh(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<{ user: AuthenticatedUser }> {
    const token = this.cookies.refreshToken(request);
    if (!token) {
      this.cookies.clear(reply);
      throw new UnauthorizedException(INVALID_SESSION_MESSAGE);
    }
    try {
      const { user, session } = await this.sessions.refresh(
        token,
        clientMeta(request),
      );
      this.cookies.set(reply, session);
      return { user };
    } catch (error) {
      if (error instanceof UnauthorizedException) this.cookies.clear(reply);
      throw error;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(OriginGuard)
  @ApiOperation({ summary: 'Revoke the current session' })
  @ApiResponse({ status: 204, description: 'Session revoked, cookies cleared' })
  @ApiResponse({ status: 403, description: 'Origin not allowed' })
  async logout(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    const token = this.cookies.refreshToken(request);
    if (token) await this.sessions.revokeByRefreshToken(token);
    this.cookies.clear(reply);
  }

  @Get('me')
  @ApiOperation({ summary: 'Return the authenticated user' })
  @ApiResponse({ status: 200, description: 'The current user' })
  @ApiResponse({ status: 401, description: 'Authentication required' })
  me(@CurrentUser() user: AuthenticatedUser): { user: AuthenticatedUser } {
    return { user };
  }

  @Public()
  @Post('password/forgot')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(ThrottlerGuard)
  @ApiOperation({ summary: 'Request a password reset email' })
  @ApiResponse({
    status: 202,
    description: 'Same answer whether or not the account exists',
  })
  @ApiResponse({ status: 429, description: 'Too many attempts' })
  async forgotPassword(
    @Body() dto: ForgotPasswordDto,
  ): Promise<{ message: string }> {
    await this.passwordReset.request(dto.email);
    return {
      message: 'If the email is registered, a reset link has been sent',
    };
  }

  @Public()
  @Post('password/reset')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  // The body has no email, so only the per-address limit makes sense here; the
  // token itself carries 256 bits of entropy.
  @SkipThrottle({ 'login-account': true })
  @ApiOperation({ summary: 'Set a new password using a reset token' })
  @ApiResponse({
    status: 204,
    description: 'Password changed, sessions revoked',
  })
  @ApiResponse({ status: 400, description: 'Invalid or expired token' })
  @ApiResponse({ status: 429, description: 'Too many attempts' })
  async resetPassword(@Body() dto: ResetPasswordDto): Promise<void> {
    await this.passwordReset.reset(dto.token, dto.password);
  }
}
