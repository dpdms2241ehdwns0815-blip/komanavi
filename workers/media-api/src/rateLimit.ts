/** Atomic, cross-Worker rate limiting backed by the Supabase service RPC. */

export interface RateLimitResult {
  allowed: boolean;
  available: boolean;
  hourlyUsed: number;
  dailyUsed: number;
  retryAfterSec: number;
}

export interface AtomicRateLimitDecision {
  allowed: boolean;
  count?: number;
  retry_after_sec?: number;
}

export type AtomicRateLimitRpc = (
  key: string,
  maxHits: number,
  windowSec: number
) => Promise<AtomicRateLimitDecision>;

export class UserUploadRateLimiter {
  private readonly check: AtomicRateLimitRpc;
  private readonly hourlyLimit: number;
  private readonly dailyLimit: number;

  constructor(check: AtomicRateLimitRpc, hourlyLimit = 30, dailyLimit = 100) {
    this.check = check;
    this.hourlyLimit = hourlyLimit;
    this.dailyLimit = dailyLimit;
  }

  async checkAndConsume(userId: string): Promise<RateLimitResult> {
    if (!userId || !this.check) {
      return { allowed: false, available: false, hourlyUsed: 0, dailyUsed: 0, retryAfterSec: 60 };
    }

    try {
      const hour = await this.check(`media_upload:${userId}:hour`, this.hourlyLimit, 3_600);
      if (!hour || typeof hour.allowed !== 'boolean') throw new Error('INVALID_RATE_LIMIT_RESPONSE');
      if (!hour.allowed) {
        return {
          allowed: false,
          available: true,
          hourlyUsed: hour.count ?? this.hourlyLimit,
          dailyUsed: 0,
          retryAfterSec: Math.max(1, hour.retry_after_sec ?? 3_600),
        };
      }

      const day = await this.check(`media_upload:${userId}:day`, this.dailyLimit, 86_400);
      if (!day || typeof day.allowed !== 'boolean') throw new Error('INVALID_RATE_LIMIT_RESPONSE');
      if (!day.allowed) {
        return {
          allowed: false,
          available: true,
          hourlyUsed: hour.count ?? 0,
          dailyUsed: day.count ?? this.dailyLimit,
          retryAfterSec: Math.max(1, day.retry_after_sec ?? 86_400),
        };
      }

      return {
        allowed: true,
        available: true,
        hourlyUsed: hour.count ?? 0,
        dailyUsed: day.count ?? 0,
        retryAfterSec: 0,
      };
    } catch {
      // Database/rate-limit outages must stop uploads, never reset counters.
      return { allowed: false, available: false, hourlyUsed: 0, dailyUsed: 0, retryAfterSec: 60 };
    }
  }
}
