import { isAllowedSupabaseOrigin } from './config.ts';
import type { RenderInput, RenderQueue } from './domain.ts';

export class RenderQueueError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

export function renderQueueService(origin: string, secret: string, allowedOrigin?: string): RenderQueue {
  if (!isAllowedSupabaseOrigin(origin, allowedOrigin) || !secret.startsWith('sb_secret_')) throw new RenderQueueError(503, 'RENDER_NOT_CONFIGURED');
  async function rpc(name: string, body: unknown) {
    const response = await fetch(`${origin}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: { apikey: secret, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new RenderQueueError(503, 'RENDER_BACKEND_UNAVAILABLE');
    return response.json();
  }
  return {
    async enqueue(input: RenderInput, context) {
      const result = await rpc('enqueue_render_job', {
        p_owner_id: context.ownerId, p_room_id: input.room_id,
        p_source_revision: input.source_revision, p_idempotency_key: context.idempotencyKey,
        p_fingerprint: context.fingerprint, p_snapshot: input,
      });
      if (result.status === 'queued' || result.status === 'replayed') {
        return { job_id: result.job_id, status: 'queued' as const };
      }
      if (result.status === 'quota_exceeded') throw new RenderQueueError(429, 'RENDER_QUOTA_EXCEEDED');
      if (['revision_conflict','configuration_conflict','idempotency_conflict'].includes(result.status)) throw new RenderQueueError(409, result.status.toUpperCase());
      if (result.status === 'not_found') throw new RenderQueueError(404, 'NOT_FOUND');
      throw new RenderQueueError(400, String(result.status ?? 'INVALID_RENDER').toUpperCase());
    },
    async get(jobId: string, ownerId: string) {
      const params = new URLSearchParams({ id: `eq.${jobId}`, owner_id: `eq.${ownerId}`,
        select: 'id,status,source_revision,result_asset_id', limit: '1' });
      const response = await fetch(`${origin}/rest/v1/render_jobs?${params}`, {
        headers: { apikey: secret }, cache: 'no-store', signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new RenderQueueError(503, 'RENDER_BACKEND_UNAVAILABLE');
      const row = (await response.json())[0];
      return row ? { job_id: row.id, status: row.status, source_revision: row.source_revision,
        result_asset_id: row.result_asset_id ?? null } : null;
    },
  };
}
