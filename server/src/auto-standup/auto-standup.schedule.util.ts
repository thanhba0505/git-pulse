import { BadRequestException } from '@nestjs/common';
import { redactTokens } from '../common/token-redactor.util';

export const DEFAULT_AUTO_STANDUP_TIMEZONE = 'Asia/Ho_Chi_Minh';
export const DEFAULT_AUTO_STANDUP_TIME = '20:00';
export const DEFAULT_AUTO_STANDUP_WEEKDAYS = [1, 2, 3, 4, 5] as const;

export interface LocalTimeParts {
  localDate: string;
  weekday: number;
  hhmm: string;
  totalMinutes: number;
  dayStartUtc: Date;
}

export interface ScheduleDueResult {
  due: boolean;
  localDate: string;
  dayStartUtc: Date;
  reason?: string;
}

const WEEKDAY_MAP: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

const DATE_PARTS_CACHE = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timezone: string): Intl.DateTimeFormat {
  const existing = DATE_PARTS_CACHE.get(timezone);
  if (existing) {
    return existing;
  }

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });
  DATE_PARTS_CACHE.set(timezone, formatter);
  return formatter;
}

/**
 * Validates that a timezone identifier is supported by the host Intl runtime.
 */
export function isValidIanaTimezone(timezone: string): boolean {
  const trimmed = timezone.trim();
  if (!trimmed) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

/**
 * Parses HH:mm (24h) into minutes since local midnight, or throws on malformed input.
 */
export function parseRunTimeToMinutes(runTime: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(runTime.trim());
  if (!match) {
    throw new Error(`Invalid runTime format '${runTime}'. Expected HH:mm.`);
  }
  return Number.parseInt(match[1], 10) * 60 + Number.parseInt(match[2], 10);
}

function extractFormattedFields(date: Date, timezone: string) {
  const parts = getFormatter(timezone).formatToParts(date);
  const values: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      values[part.type] = part.value;
    }
  }

  const year = Number.parseInt(values.year, 10);
  const month = Number.parseInt(values.month, 10);
  const day = Number.parseInt(values.day, 10);
  const hour = Number.parseInt(values.hour, 10) % 24;
  const minute = Number.parseInt(values.minute, 10);
  const second = Number.parseInt(values.second, 10);
  const weekday = WEEKDAY_MAP[values.weekday] ?? 1;

  return { year, month, day, hour, minute, second, weekday };
}

/**
 * Computes the UTC instant corresponding to 00:00:00 on the given local calendar date.
 */
function computeLocalDayStartUtc(year: number, month: number, day: number, timezone: string): Date {
  const utcMidnightGuess = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  const atGuess = extractFormattedFields(new Date(utcMidnightGuess), timezone);
  const renderedAtGuess = Date.UTC(
    atGuess.year,
    atGuess.month - 1,
    atGuess.day,
    atGuess.hour,
    atGuess.minute,
    atGuess.second,
    0,
  );
  const offsetMs = renderedAtGuess - utcMidnightGuess;
  const refinedUtc = utcMidnightGuess - offsetMs;

  // Verify one pass in case local midnight crossed a DST transition boundary
  const atRefined = extractFormattedFields(new Date(refinedUtc), timezone);
  const renderedAtRefined = Date.UTC(
    atRefined.year,
    atRefined.month - 1,
    atRefined.day,
    atRefined.hour,
    atRefined.minute,
    atRefined.second,
    0,
  );
  const driftMs = renderedAtRefined - utcMidnightGuess;
  return new Date(refinedUtc - driftMs);
}

/**
 * Converts a UTC instant into local calendar fields and local midnight UTC boundary.
 */
export function getLocalTimeParts(now: Date, timezone: string): LocalTimeParts {
  const safeTz = isValidIanaTimezone(timezone) ? timezone.trim() : DEFAULT_AUTO_STANDUP_TIMEZONE;
  const fields = extractFormattedFields(now, safeTz);
  const localDate = `${String(fields.year).padStart(4, '0')}-${String(fields.month).padStart(2, '0')}-${String(fields.day).padStart(2, '0')}`;
  const hhmm = `${String(fields.hour).padStart(2, '0')}:${String(fields.minute).padStart(2, '0')}`;
  const totalMinutes = fields.hour * 60 + fields.minute;
  const dayStartUtc = computeLocalDayStartUtc(fields.year, fields.month, fields.day, safeTz);

  return {
    localDate,
    weekday: fields.weekday,
    hhmm,
    totalMinutes,
    dayStartUtc,
  };
}

/**
 * Evaluates whether a user schedule is currently due for execution on its local date.
 */
export function isScheduleDue(
  config: {
    enabled: boolean;
    timezone: string;
    runTime: string;
    weekdays: ReadonlyArray<number>;
  },
  now: Date,
): ScheduleDueResult {
  const parts = getLocalTimeParts(now, config.timezone);

  if (!config.enabled) {
    return {
      due: false,
      localDate: parts.localDate,
      dayStartUtc: parts.dayStartUtc,
      reason: 'disabled',
    };
  }

  if (!config.weekdays.includes(parts.weekday)) {
    return {
      due: false,
      localDate: parts.localDate,
      dayStartUtc: parts.dayStartUtc,
      reason: 'outside_weekdays',
    };
  }

  const targetMinutes = parseRunTimeToMinutes(config.runTime);
  if (parts.totalMinutes < targetMinutes) {
    return {
      due: false,
      localDate: parts.localDate,
      dayStartUtc: parts.dayStartUtc,
      reason: 'before_run_time',
    };
  }

  return {
    due: true,
    localDate: parts.localDate,
    dayStartUtc: parts.dayStartUtc,
  };
}

export interface CronSchedulePayload {
  timezone: string;
  hours: number[];
  minutes: number[];
  mdays: number[];
  months: number[];
  wdays: number[];
}

const MAX_EXACT_SCHEDULE_SLOTS = 24;

function toCronWeekday(isoWeekday: number): number {
  return isoWeekday === 7 ? 0 : isoWeekday;
}

/**
 * Builds the tightest cron-job.org schedule matching active configs without excessive polling.
 */
export function buildOptimalCronSchedule(
  activeConfigs: ReadonlyArray<{
    timezone: string;
    runTime: string;
    weekdays: ReadonlyArray<number>;
  }>,
): CronSchedulePayload {
  if (activeConfigs.length === 0) {
    return {
      timezone: DEFAULT_AUTO_STANDUP_TIMEZONE,
      hours: [20],
      minutes: [0],
      mdays: [-1],
      months: [-1],
      wdays: [1, 2, 3, 4, 5],
    };
  }

  const normalizedTzs = new Set(
    activeConfigs.map((cfg) =>
      isValidIanaTimezone(cfg.timezone) ? cfg.timezone.trim() : DEFAULT_AUTO_STANDUP_TIMEZONE,
    ),
  );

  if (normalizedTzs.size === 1) {
    const commonTz = Array.from(normalizedTzs)[0];
    const hourSet = new Set<number>();
    const minuteSet = new Set<number>();
    const wdaySet = new Set<number>();

    for (const cfg of activeConfigs) {
      const totalMins = parseRunTimeToMinutes(cfg.runTime);
      hourSet.add(Math.floor(totalMins / 60));
      minuteSet.add(totalMins % 60);
      for (const isoDay of cfg.weekdays) {
        wdaySet.add(toCronWeekday(isoDay));
      }
    }

    const hours = Array.from(hourSet).sort((a, b) => a - b);
    const minutes = Array.from(minuteSet).sort((a, b) => a - b);
    const wdays =
      wdaySet.size === 7 || wdaySet.size === 0 ? [-1] : Array.from(wdaySet).sort((a, b) => a - b);

    if (hours.length * minutes.length <= MAX_EXACT_SCHEDULE_SLOTS) {
      return {
        timezone: commonTz,
        hours,
        minutes,
        mdays: [-1],
        months: [-1],
        wdays,
      };
    }
  }

  // Fallback for multi-timezone or widely dispersed user times: 15-minute UTC tick
  return {
    timezone: 'UTC',
    hours: [-1],
    minutes: [0, 15, 30, 45],
    mdays: [-1],
    months: [-1],
    wdays: [-1],
  };
}

export class AutoStandupStageError extends BadRequestException {
  readonly code: string;
  readonly stageMessage: string;

  constructor(code: string, message: string) {
    super({ code, message });
    this.code = code;
    this.stageMessage = message;
  }
}

export function classifyStandupError(error: unknown): { code: string; message: string } {
  if (error instanceof AutoStandupStageError) {
    return {
      code: error.code,
      message: redactTokens(error.stageMessage),
    };
  }

  if (typeof error === 'object' && error !== null) {
    const maybeErr = error as {
      code?: unknown;
      message?: unknown;
      getResponse?: () => unknown;
    };

    if (typeof maybeErr.getResponse === 'function') {
      const response = maybeErr.getResponse();
      if (typeof response === 'object' && response !== null) {
        const payload = response as { code?: unknown; message?: unknown };
        const payloadCode = typeof payload.code === 'string' ? payload.code : undefined;
        const payloadMsg = Array.isArray(payload.message)
          ? payload.message.join(', ')
          : typeof payload.message === 'string'
            ? payload.message
            : undefined;
        if (payloadMsg) {
          return {
            code: payloadCode || 'STANDUP_HTTP_ERROR',
            message: redactTokens(payloadMsg),
          };
        }
      }
    }

    if (typeof maybeErr.message === 'string' && maybeErr.message.trim().length > 0) {
      return {
        code: typeof maybeErr.code === 'string' ? maybeErr.code : 'STANDUP_EXECUTION_ERROR',
        message: redactTokens(maybeErr.message),
      };
    }
  }

  return {
    code: 'STANDUP_UNKNOWN_ERROR',
    message: 'Đã xảy ra lỗi không xác định khi chạy Auto Daily Standup.',
  };
}
