import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import type { Request } from 'express';

/**
 * Verifies incoming scheduled tick requests via constant-time comparison against CRON_SECRET.
 */
@Injectable()
export class CronSecretGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expectedSecret = process.env.CRON_SECRET?.trim();
    if (!expectedSecret) {
      throw new ServiceUnavailableException('CRON_SECRET is not configured on Git Pulse server.');
    }

    const request = context.switchToHttp().getRequest<Request>();
    const rawHeader = request.headers['x-cron-secret'];
    const providedSecret = typeof rawHeader === 'string' ? rawHeader.trim() : '';

    if (!providedSecret) {
      throw new UnauthorizedException('Missing X-Cron-Secret header.');
    }

    const expectedDigest = crypto.createHash('sha256').update(expectedSecret).digest();
    const providedDigest = crypto.createHash('sha256').update(providedSecret).digest();

    if (!crypto.timingSafeEqual(expectedDigest, providedDigest)) {
      throw new UnauthorizedException('Invalid X-Cron-Secret header.');
    }

    return true;
  }
}
