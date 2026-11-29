import { FetchPreferences, PrActivity } from '../types';

const ACTIVITY_CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_KEY_PREFIX = 'git_pulse_activity_cache:';

export const DEFAULT_FETCH_PREFERENCES: FetchPreferences = {
  defaultGroupBy: 'owner',
  defaultTimeRange: 'today',
  includePersonal: true,
  includedOrgs: [],
  prStates: ['draft', 'open', 'merged', 'closed'],
  fetchRole: 'author',
  includeDirectCommits: true,
  includePrWithoutCommitsInRange: true,
  compactCommits: false,
};

interface CachedActivityPayload {
  timestamp: number;
  activities: PrActivity[];
}

const memoryActivityCache = new Map<string, CachedActivityPayload>();

function getCacheKey(
  userId: string,
  accountKey: string,
  sinceOption: 'today' | '24h' | '7d',
): string {
  return `${CACHE_KEY_PREFIX}${userId}:${accountKey}:${sinceOption}`;
}

export function readCachedActivities(
  userId: string,
  accountKey: string,
  sinceOption: 'today' | '24h' | '7d',
): PrActivity[] | null {
  const key = getCacheKey(userId, accountKey, sinceOption);
  const mem = memoryActivityCache.get(key);
  if (mem) {
    if (Date.now() - mem.timestamp <= ACTIVITY_CACHE_TTL_MS) {
      return mem.activities;
    }
    memoryActivityCache.delete(key);
  }

  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedActivityPayload;
    if (!parsed || !Array.isArray(parsed.activities)) return null;
    if (Date.now() - parsed.timestamp > ACTIVITY_CACHE_TTL_MS) return null;
    memoryActivityCache.set(key, parsed);
    return parsed.activities;
  } catch {
    return null;
  }
}

export function writeCachedActivities(
  userId: string,
  accountKey: string,
  sinceOption: 'today' | '24h' | '7d',
  activities: PrActivity[],
): void {
  const key = getCacheKey(userId, accountKey, sinceOption);
  const payload: CachedActivityPayload = {
    timestamp: Date.now(),
    activities,
  };
  memoryActivityCache.set(key, payload);

  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearAllActivityCache(): void {
  memoryActivityCache.clear();
  if (typeof window === 'undefined') return;
  try {
    for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith(CACHE_KEY_PREFIX)) {
        window.sessionStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage errors
  }
}
