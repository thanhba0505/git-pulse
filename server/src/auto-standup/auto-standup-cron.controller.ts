import { Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { AutoStandupService } from './auto-standup.service';
import { CronSecretGuard } from './guards/cron-secret.guard';

@ApiTags('Internal Cron')
@SkipThrottle()
@UseGuards(CronSecretGuard)
@Controller('internal/cron')
export class AutoStandupCronController {
  constructor(private readonly autoStandupService: AutoStandupService) {}

  @Post('daily-standup-tick')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Scheduled tick triggered by Central Gateway Cron Broker' })
  async runDailyStandupTick() {
    return this.autoStandupService.runScheduledTick(new Date());
  }
}
