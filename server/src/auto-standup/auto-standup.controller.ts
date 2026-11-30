import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { AuthenticatedUser, JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AutoStandupService } from './auto-standup.service';
import { UpdateAutoStandupConfigDto } from './dto/auto-standup.dto';

@ApiTags('Auto Daily Standup')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('auto-standup')
export class AutoStandupController {
  constructor(private readonly autoStandupService: AutoStandupService) {}

  @Get()
  @ApiOperation({ summary: 'Get Auto Daily Standup settings, readiness status, and recent runs' })
  async getWorkspaceState(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.autoStandupService.getWorkspaceState(req.user.id);
  }

  @Put('config')
  @ApiOperation({
    summary: 'Save Auto Daily Standup settings and auto-sync Central Gateway cron job',
  })
  async updateConfig(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: UpdateAutoStandupConfigDto,
  ) {
    return this.autoStandupService.updateConfig(req.user.id, dto);
  }

  @Post('run-now')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @ApiOperation({ summary: 'Manually trigger today Auto Daily Standup execution for current user' })
  async runNow(@Req() req: Request & { user: AuthenticatedUser }) {
    const run = await this.autoStandupService.runNowForUser(req.user.id);
    return { run };
  }

  @Post('sync-cron')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary: 'Manually re-sync daily standup cron job with Central Gateway Cron Broker',
  })
  async syncCron() {
    return this.autoStandupService.syncCronJobWithGateway();
  }
}
