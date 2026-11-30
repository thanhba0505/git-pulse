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
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { AuthenticatedUser, JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AutoStandupService } from './auto-standup.service';
import { UpsertAutoStandupJobDto } from './dto/auto-standup.dto';

@ApiTags('Auto Daily Standup')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('auto-standup')
export class AutoStandupController {
  constructor(private readonly autoStandupService: AutoStandupService) {}

  @Get()
  @ApiOperation({ summary: 'Get user Auto Daily Standup jobs and readiness status' })
  async getWorkspaceState(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.autoStandupService.getWorkspaceState(req.user.id);
  }

  @Post('jobs')
  @ApiOperation({
    summary: 'Create a new Auto Daily Standup job and register it on Central Gateway Cron Broker',
  })
  async createJob(
    @Req() req: Request & { user: AuthenticatedUser },
    @Body() dto: UpsertAutoStandupJobDto,
  ) {
    return this.autoStandupService.createJob(req.user.id, dto);
  }

  @Put('jobs/:id')
  @ApiOperation({
    summary:
      'Update an Auto Daily Standup job and sync its schedule to Central Gateway Cron Broker',
  })
  async updateJob(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpsertAutoStandupJobDto,
  ) {
    return this.autoStandupService.updateJob(req.user.id, id, dto);
  }

  @Delete('jobs/:id')
  @ApiOperation({
    summary: 'Delete an Auto Daily Standup job and remove it from Central Gateway Cron Broker',
  })
  async deleteJob(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.autoStandupService.deleteJob(req.user.id, id);
  }

  @Post('jobs/:id/run-now')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @ApiOperation({
    summary: 'Manually trigger today execution for a specific Auto Daily Standup job',
  })
  async runNow(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const run = await this.autoStandupService.runNowForJob(req.user.id, id);
    return { run };
  }

  @Post('sync-cron')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary: 'Re-sync all user Auto Daily Standup jobs with Central Gateway Cron Broker',
  })
  async syncCron(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.autoStandupService.syncUserCronJobsWithGateway(req.user.id);
  }
}
