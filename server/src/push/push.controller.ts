import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { AuthenticatedUser, JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { SettingsService } from '../settings/settings.service';
import { SendTestPushDto, UpsertPushSubscriptionDto } from './dto/push-subscription.dto';
import { PushService } from './push.service';

@ApiTags('Web Push Notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('push')
export class PushController {
  constructor(
    private readonly pushService: PushService,
    private readonly settingsService: SettingsService,
  ) {}

  @Get('vapid-public-key')
  @ApiOperation({ summary: 'Get VAPID public key and Web Push availability status' })
  getVapidPublicKey() {
    return this.pushService.getPublicConfig();
  }

  @Get('subscriptions')
  @ApiOperation({ summary: 'List active browser Push subscriptions for the current user' })
  async listSubscriptions(@Req() req: Request & { user: AuthenticatedUser }) {
    const subscriptions = await this.pushService.listSubscriptions(req.user.id);
    return { subscriptions };
  }

  @Post('subscriptions')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Register or update a browser Web Push subscription' })
  async upsertSubscription(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: UpsertPushSubscriptionDto,
  ) {
    const userAgentHeader = req.headers['user-agent'];
    const userAgent = typeof userAgentHeader === 'string' ? userAgentHeader : undefined;
    const subscription = await this.pushService.upsertSubscription(req.user.id, dto, userAgent);
    return { subscription };
  }

  @Delete('subscriptions/:id')
  @ApiOperation({ summary: 'Remove a registered browser Web Push subscription' })
  async removeSubscription(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.pushService.removeSubscription(req.user.id, id);
  }

  @Post('test')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Send a test desktop notification to verify Web Push delivery' })
  async sendTest(@Req() req: Request & { user: AuthenticatedUser }, @Body() dto: SendTestPushDto) {
    const settings = await this.settingsService.getSettings(req.user.id);
    const language = settings.language === 'en' ? 'en' : 'vi';
    const report = await this.pushService.sendTestNotification(req.user.id, dto.endpoint, language);
    return { report };
  }
}
