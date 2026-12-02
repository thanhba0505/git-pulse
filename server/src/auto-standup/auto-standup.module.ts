import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { AuthModule } from '../auth/auth.module';
import { CommonModule } from '../common/common.module';
import { GitHubModule } from '../github/github.module';
import { ParabolModule } from '../parabol/parabol.module';
import { PrismaModule } from '../prisma/prisma.module';
import { PushModule } from '../push/push.module';
import { S2SModule } from '../s2s/s2s.module';
import { SettingsModule } from '../settings/settings.module';
import { AutoStandupCronController } from './auto-standup-cron.controller';
import { AutoStandupController } from './auto-standup.controller';
import { AutoStandupService } from './auto-standup.service';
import { CronSecretGuard } from './guards/cron-secret.guard';

@Module({
  imports: [
    PrismaModule,
    CommonModule,
    AuthModule,
    S2SModule,
    GitHubModule,
    AiModule,
    ParabolModule,
    SettingsModule,
    PushModule,
  ],
  controllers: [AutoStandupController, AutoStandupCronController],
  providers: [AutoStandupService, CronSecretGuard],
  exports: [AutoStandupService],
})
export class AutoStandupModule {}
