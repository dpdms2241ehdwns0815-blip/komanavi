/**
 * Per-User Media Presign Rate Limiter (30/hour, 100/day -> HTTP 429)
 */

export interface RateLimitResult {
  allowed: boolean;
  hourlyUsed: number;
  dailyUsed: number;
  retryAfterSec: number;
}

export class UserUploadRateLimiter {
  private readonly hourlyLimit: number;
  private readonly dailyLimit: number;
  private readonly buckets = new Map<string, number[]>();

  constructor(hourlyLimit = 30, dailyLimit = 100) {
    this.hourlyLimit = hourlyLimit;
    this.dailyLimit = dailyLimit;
  }

  checkAndConsume(userId: string, nowMs = Date.now()): RateLimitResult {
    const hourAgo = nowMs - 3_600_000;
    const dayAgo = nowMs - 86_400_000;

    const existing = this.buckets.get(userId) ?? [];
    const recentDay = existing.filter((ts) => ts > dayAgo);
    const recentHour = recentDay.filter((ts) => ts > hourAgo);

    if (recentHour.length >= this.hourlyLimit) {
      const oldestHourTs = recentHour[0] ?? nowMs;
      const retryAfterSec = Math.max(1, Math.ceil((oldestHourTs + 3_600_000 - nowMs) / 1000));
      this.buckets.set(userId, recentDay);
      return {
        allowed: false,
        hourlyUsed: recentHour.length,
        dailyUsed: recentDay.length,
        retryAfterSec,
      };
    }

    if (recentDay.length >= this.dailyLimit) {
      const oldestDayTs = recentDay[0] ?? nowMs;
      const retryAfterSec = Math.max(1, Math.ceil((oldestDayTs + 86_400_000 - nowMs) / 1000));
      this.buckets.set(userId, recentDay);
      return {
        allowed: false,
        hourlyUsed: recentHour.length,
        dailyUsed: recentDay.length,
        retryAfterSec,
      };
    }

    recentDay.push(nowMs);
    this.buckets.set(userId, recentDay);

    return {
      allowed: true,
      hourlyUsed: recentHour.length + 1,
      dailyUsed: recentDay.length,
      retryAfterSec: 0,
    };
  }

  reset(): void {
    this.buckets.clear();
  }
}
