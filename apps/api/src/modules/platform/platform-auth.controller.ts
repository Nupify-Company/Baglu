import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Public } from '../../common/decorators/public.decorator.js';
import type { Environment } from '../../config/env.validation.js';
import { LoginOriginGuard } from '../auth/origin.guard.js';
import {
  ConfirmEnrollDto,
  EnrollDto,
  PlatformLoginDto,
} from './dto/platform.dto.js';
import { PLATFORM_COOKIE, PlatformAuthGuard } from './platform-auth.guard.js';
import { PlatformAuthService } from './platform-auth.service.js';

@Public()
@ApiTags('Platform - authentication')
@Controller('platform/auth')
export class PlatformAuthController {
  constructor(
    private readonly auth: PlatformAuthService,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  @Post('enroll')
  @UseGuards(LoginOriginGuard, ThrottlerGuard)
  @SkipThrottle({ 'platform-account': true })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Step 1: use the one-time token, choose a password, get the authenticator secret',
  })
  enroll(@Body() dto: EnrollDto) {
    return this.auth.enroll(dto.email, dto.token, dto.password);
  }

  @Post('enroll/confirm')
  @UseGuards(LoginOriginGuard, ThrottlerGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Step 2: prove the authenticator works with a code',
  })
  async confirm(@Body() dto: ConfirmEnrollDto): Promise<void> {
    await this.auth.confirmEnrollment(dto.email, dto.password, dto.code);
  }

  @Post('login')
  @UseGuards(LoginOriginGuard, ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Password and authenticator code, always both' })
  async login(
    @Body() dto: PlatformLoginDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const session = await this.auth.login(dto.email, dto.password, dto.code);
    reply.setCookie(PLATFORM_COOKIE, session.token, {
      httpOnly: true,
      secure: this.config.get('NODE_ENV', { infer: true }) === 'production',
      // The panel never needs to be reached from another site.
      sameSite: 'strict',
      path: '/',
    });
    return { admin: session.admin };
  }

  @Post('logout')
  @UseGuards(PlatformAuthGuard)
  @SkipThrottle()
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    await this.auth.logout(request.platform!.sessionId);
    reply.clearCookie(PLATFORM_COOKIE, { path: '/' });
  }

  @Get('me')
  @UseGuards(PlatformAuthGuard)
  @SkipThrottle()
  me(@Req() request: FastifyRequest) {
    const { adminId, email, name } = request.platform!;
    return { id: adminId, email, name };
  }
}
