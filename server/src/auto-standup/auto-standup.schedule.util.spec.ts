import {
  buildOptimalCronSchedule,
  getLocalTimeParts,
  isScheduleDue,
  isValidIanaTimezone,
  parseRunTimeToMinutes,
} from './auto-standup.schedule.util';

describe('auto-standup.schedule.util', () => {
  it('validates IANA timezones accurately', () => {
    expect(isValidIanaTimezone('Asia/Ho_Chi_Minh')).toBe(true);
    expect(isValidIanaTimezone('UTC')).toBe(true);
    expect(isValidIanaTimezone('Invalid/Not_A_Zone')).toBe(false);
    expect(isValidIanaTimezone('')).toBe(false);
  });

  it('parses valid HH:mm times and rejects invalid formats', () => {
    expect(parseRunTimeToMinutes('00:00')).toBe(0);
    expect(parseRunTimeToMinutes('20:00')).toBe(1200);
    expect(parseRunTimeToMinutes('23:59')).toBe(1439);
    expect(() => parseRunTimeToMinutes('24:00')).toThrow();
    expect(() => parseRunTimeToMinutes('20:60')).toThrow();
  });

  it('converts UTC instants to local calendar date and local midnight UTC boundary (UTC+7)', () => {
    // 2026-11-27T18:00:00Z -> 2026-11-28 01:00:00+07:00 (Saturday = 6)
    const parts = getLocalTimeParts(new Date('2026-11-27T18:00:00.000Z'), 'Asia/Ho_Chi_Minh');
    expect(parts.localDate).toBe('2026-11-28');
    expect(parts.hhmm).toBe('01:00');
    expect(parts.weekday).toBe(6);
    expect(parts.dayStartUtc.toISOString()).toBe('2026-11-27T17:00:00.000Z');
  });

  it('marks schedule due at or after runTime on allowed weekdays only', () => {
    const fridayAt2000Utc7 = new Date('2026-11-27T13:00:00.000Z');
    const fridayAt1959Utc7 = new Date('2026-11-27T12:59:00.000Z');
    const saturdayAt2000Utc7 = new Date('2026-11-28T13:00:00.000Z');

    const baseConfig = {
      enabled: true,
      timezone: 'Asia/Ho_Chi_Minh',
      runTime: '20:00',
      weekdays: [1, 2, 3, 4, 5],
    };

    expect(isScheduleDue(baseConfig, fridayAt2000Utc7)).toMatchObject({
      due: true,
      localDate: '2026-11-27',
    });
    expect(isScheduleDue(baseConfig, fridayAt1959Utc7)).toMatchObject({
      due: false,
      reason: 'before_run_time',
    });
    expect(isScheduleDue(baseConfig, saturdayAt2000Utc7)).toMatchObject({
      due: false,
      reason: 'outside_weekdays',
    });
    expect(isScheduleDue({ ...baseConfig, enabled: false }, fridayAt2000Utc7)).toMatchObject({
      due: false,
      reason: 'disabled',
    });
  });

  it('builds exact cron-job.org schedule for single-timezone custom HH:mm times', () => {
    expect(
      buildOptimalCronSchedule([
        { timezone: 'Asia/Ho_Chi_Minh', runTime: '20:07', weekdays: [1, 2, 3, 4, 5, 7] },
      ]),
    ).toEqual({
      timezone: 'Asia/Ho_Chi_Minh',
      hours: [20],
      minutes: [7],
      mdays: [-1],
      months: [-1],
      wdays: [0, 1, 2, 3, 4, 5],
    });
  });

  it('falls back to 15-minute UTC polling across multiple timezones', () => {
    expect(
      buildOptimalCronSchedule([
        { timezone: 'Asia/Ho_Chi_Minh', runTime: '20:00', weekdays: [1, 2, 3, 4, 5] },
        { timezone: 'UTC', runTime: '17:30', weekdays: [1, 2, 3, 4, 5] },
      ]),
    ).toEqual({
      timezone: 'UTC',
      hours: [-1],
      minutes: [0, 15, 30, 45],
      mdays: [-1],
      months: [-1],
      wdays: [-1],
    });
  });
});
