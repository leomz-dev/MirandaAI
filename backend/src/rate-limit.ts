import { isAllowedSupabaseOrigin } from './config.ts';
import { uuid } from './domain.ts';

export class RateLimitError extends Error {}

export function rateLimitService(origin: string, secret: string, allowedOrigin?: string) {
  if (!isAllowedSupabaseOrigin(origin, allowedOrigin) || !secret.startsWith('sb_secret_')) throw new RateLimitError('RATE_LIMIT_NOT_CONFIGURED');
  return async (owner: string, bucket: string, limit: number, windowSeconds: number) => {
    if (!uuid(owner) || !/^[a-z_]{1,80}$/.test(bucket)) throw new RateLimitError('INVALID_RATE_LIMIT');
    const response = await fetch(`${origin}/rest/v1/rpc/take_api_budget`, {
      method: 'POST',
      headers: { apikey: secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_owner_id: owner, p_bucket: bucket, p_limit: limit, p_window_seconds: windowSeconds }),
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new RateLimitError('RATE_LIMIT_BACKEND_UNAVAILABLE');
    const result = await response.json();
    if (result.status === 'limited') return { allowed: false, retryAfter: Number(result.retry_after) || 30 };
    if (result.status !== 'ok') throw new RateLimitError('RATE_LIMIT_BACKEND_UNAVAILABLE');
    return { allowed: true, retryAfter: 0 };
  };
}
