import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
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

  @Post('daily-standup/:configId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Execute a specific Auto Daily Standup job triggered by Central Gateway',
  })
  async runStandupJob(@Param('configId', new ParseUUIDPipe()) configId: string) {
    return this.autoStandupService.runJobById(configId, new Date());
  }
}
