import {
  ExecutionContext,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { CronSecretGuard } from './cron-secret.guard';

function createContext(headers: Record<string, string | undefined>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers }),
    }),
  } as unknown as ExecutionContext;
}

describe('CronSecretGuard', () => {
  const originalSecret = process.env.CRON_SECRET;

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalSecret;
    }
  });

  it('fails closed when CRON_SECRET is not configured', () => {
    delete process.env.CRON_SECRET;
    const guard = new CronSecretGuard();
    expect(() => guard.canActivate(createContext({ 'x-cron-secret': 'anything' }))).toThrow(
      ServiceUnavailableException,
    );
  });

  it('rejects missing or mismatched X-Cron-Secret headers', () => {
    process.env.CRON_SECRET = 'super_secret_cron_value_32_chars_min';
    const guard = new CronSecretGuard();

    expect(() => guard.canActivate(createContext({}))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(createContext({ 'x-cron-secret': 'wrong_secret' }))).toThrow(
      UnauthorizedException,
    );
  });

  it('allows requests with exact matching X-Cron-Secret header', () => {
    process.env.CRON_SECRET = 'super_secret_cron_value_32_chars_min';
    const guard = new CronSecretGuard();

    expect(
      guard.canActivate(createContext({ 'x-cron-secret': 'super_secret_cron_value_32_chars_min' })),
    ).toBe(true);
  });
});
