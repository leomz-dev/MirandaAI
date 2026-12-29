import { uuid } from './domain.ts';
import { isAllowedSupabaseOrigin } from './config.ts';
import { publishableBasePrices, publishablePrices, type BaseFinishPrice, type CatalogPriceDraft } from './catalog-editor.ts';

export type ReferencePrices = { version: string; prices: CatalogPriceDraft[] };
export type BaseFinishPrices = { version: string; prices: BaseFinishPrice[] };

export class AdminError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function adminService(origin: string, secret: string, allowedOrigin?: string) {
  if (!isAllowedSupabaseOrigin(origin, allowedOrigin) || !secret.startsWith('sb_secret_')) {
    throw new AdminError(503, 'ADMIN_NOT_CONFIGURED');
  }
  async function listUsers(actor: string) {
    if (!uuid(actor)) throw new AdminError(400, 'INVALID_USER');
    const response = await fetch(`${origin}/rest/v1/rpc/admin_list_users`, {
      method: 'POST',
      headers: { apikey: secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_actor: actor }),
      cache: 'no-store',
      signal: AbortSignal.timeout(25000),
    });
    if (!response.ok) throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
    const result = await response.json();
    if (result.status === 'forbidden') throw new AdminError(403, 'ADMIN_REQUIRED');
    if (result.status !== 'ok' || !Array.isArray(result.users)) throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
    return result.users;
  }
  /** Una referencia en revisión se identifica por su lote y su fila importada. */
  async function referencePriceCall(action: string, actor: string, id: string, extra: object = {}): Promise<ReferencePrices> {
    const [, batch, row] = /^([0-9a-f-]{36}):([1-9]\d{0,3})$/i.exec(typeof id === 'string' ? id : '') ?? [];
    if (!uuid(actor) || !uuid(batch)) throw new AdminError(400, 'INVALID_CATALOG_EDIT');
    const response = await fetch(`${origin}/rest/v1/rpc/${action}_catalog_reference_prices`, {
      method: 'POST',
      headers: { apikey: secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_actor_id: actor, p_batch_id: batch, p_source_row: Number(row), ...extra }),
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
    const { status, version, prices } = await response.json();
    if (status === 'ok') return { version, prices };
    if (status === 'forbidden') throw new AdminError(403, 'ADMIN_REQUIRED');
    if (status === 'not_found') throw new AdminError(404, 'REFERENCE_NOT_FOUND');
    if (status === 'version_conflict') throw new AdminError(409, 'CATALOG_PRICES_CONFLICT');
    if (['price_overlap', 'invalid_price'].includes(status)) throw new AdminError(400, 'INVALID_CATALOG_EDIT');
    throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
  }
  /** Precios de los acabados base en una ciudad: por m², o de un metraje. */
  async function baseFinishCall(action: string, actor: string, city: unknown, area: unknown, extra: object = {}): Promise<BaseFinishPrices> {
    if (!uuid(actor) || typeof city !== 'string' || !city.trim() || city.length > 80 ||
        (area !== null && !(typeof area === 'number' && area > 0 && area < 1000)))
      throw new AdminError(400, 'INVALID_BASE_FINISH_PRICES');
    const response = await fetch(`${origin}/rest/v1/rpc/${action}_base_finish_prices`, {
      method: 'POST',
      headers: { apikey: secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_actor_id: actor, p_city: city, p_area_m2: area, ...extra }),
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
    const { status, version, prices } = await response.json();
    if (status === 'ok') return { version, prices };
    if (status === 'forbidden') throw new AdminError(403, 'ADMIN_REQUIRED');
    if (status === 'not_found') throw new AdminError(404, 'AREA_NOT_FOUND');
    if (status === 'version_conflict') throw new AdminError(409, 'CATALOG_PRICES_CONFLICT');
    if (['price_overlap', 'invalid_price'].includes(status)) throw new AdminError(400, 'INVALID_BASE_FINISH_PRICES');
    throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
  }
  return {
    listUsers,
    baseFinishPrices: (actor: string, city: unknown, area: unknown) => baseFinishCall('get', actor, city, area),
    /** Desde aquí los usa la cotización. `version` son los precios que tenía delante quien los cambió. */
    async publishBaseFinishPrices(actor: string, city: unknown, area: unknown, version: unknown, prices: unknown) {
      if (typeof version !== 'string' || !publishableBasePrices(prices, area !== null)) throw new AdminError(400, 'INVALID_BASE_FINISH_PRICES');
      return baseFinishCall('publish', actor, city, area, { p_expected_version: version, p_prices: prices });
    },
    referencePrices: (actor: string, id: string) => referencePriceCall('get', actor, id),
    /** Desde aquí los usa la cotización. `version` son las tarifas que tenía delante quien las cambió. */
    async publishReferencePrices(actor: string, id: string, version: unknown, prices: unknown) {
      if (typeof version !== 'string' || !publishablePrices(prices)) throw new AdminError(400, 'INVALID_CATALOG_EDIT');
      return referencePriceCall('publish', actor, id, { p_expected_version: version, p_prices: prices });
    },
    async inviteUser(actor: string, input: {email: string; role: string; delivery: string; resend?: string}) {
      const { role, delivery, resend } = input;
      const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          !['asesor', 'administrador'].includes(role) || !['email', 'link'].includes(delivery) ||
          (resend !== undefined && !uuid(resend))) {
        throw new AdminError(400, 'INVALID_INVITATION');
      }
      // This RPC authorizes the session actor before any privileged Auth call.
      const members: {id: string; email: string | null; pending: boolean; removing?: boolean}[] = await listUsers(actor);
      const member = members.find(person => person.email?.toLowerCase() === email);
      if (member?.removing) throw new AdminError(409, 'REMOVAL_PENDING');
      if (resend && (member?.id !== resend || !member.pending)) throw new AdminError(409, 'INVITE_CHANGED');
      if (!resend && member) throw new AdminError(409, 'EMAIL_EXISTS');

      const manual = delivery === 'link';
      const endpoint = new URL(manual ? '/auth/v1/admin/generate_link' : '/auth/v1/invite', origin);
      const site = process.env.MIRANDA_APP_URL?.trim();
      if (!manual && site) endpoint.searchParams.set('redirect_to', new URL(site).origin);
      const headers = { apikey: secret, 'Content-Type': 'application/json' };
      const response = await fetch(endpoint.href, {
        method: 'POST', headers, cache: 'no-store', signal: AbortSignal.timeout(25000),
        body: JSON.stringify(manual ? { type: 'invite', email } : { email }),
      });
      const user = await response.json();
      if (!response.ok) {
        if (response.status === 429) throw new AdminError(429, 'INVITE_LIMIT');
        if (['email_exists', 'user_already_exists'].includes(user.error_code)) throw new AdminError(409, 'EMAIL_EXISTS');
        throw new AdminError(503, manual ? 'INVITE_FAILED' : 'INVITE_EMAIL_FAILED');
      }
      if (!uuid(user.id) || user.email?.toLowerCase() !== email || (resend && user.id !== resend) ||
          (manual && !user.hashed_token)) throw new AdminError(409, 'INVITE_CHANGED');

      // Auth creates an advisor first. Never silently report a failed promotion as successful.
      const recorded = await fetch(new URL('/rest/v1/rpc/admin_record_invite', origin).href, {
        method: 'POST', headers, cache: 'no-store', signal: AbortSignal.timeout(25000),
        body: JSON.stringify({p_actor: actor, p_target: user.id, p_email: email, p_role: role, p_resend: !!resend}),
      });
      if (!recorded.ok) throw new AdminError(503, 'INVITE_CHANGED');
      const assigned = await recorded.json();
      if (!['asesor', 'administrador'].includes(assigned)) throw new AdminError(409, 'INVITE_CHANGED');
      return { role: assigned, ...(manual ? { token: user.hashed_token } : {}) };
    },
    async removeUser(actor: string, target: string, email: string | null, role: string, pending: boolean) {
      if (!uuid(actor) || !uuid(target) || (email !== null && typeof email !== 'string') ||
          !['administrador', 'asesor'].includes(role) || typeof pending !== 'boolean') {
        throw new AdminError(400, 'INVALID_USER');
      }
      if (actor.toLowerCase() === target.toLowerCase()) throw new AdminError(409, 'SELF_REMOVAL');
      const headers = { apikey: secret, 'Content-Type': 'application/json' };
      const response = await fetch(`${origin}/rest/v1/rpc/admin_remove_user`, {
        method: 'POST', headers, cache: 'no-store', signal: AbortSignal.timeout(25000),
        body: JSON.stringify({p_actor: actor, p_target: target, p_email: email, p_role: role, p_pending: pending}),
      });
      if (!response.ok) throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
      const status = await response.json();
      if (status === 'forbidden') throw new AdminError(403, 'ADMIN_REQUIRED');
      if (status === 'self') throw new AdminError(409, 'SELF_REMOVAL');
      if (status === 'not_found') throw new AdminError(404, 'USER_NOT_FOUND');
      if (status === 'changed') throw new AdminError(409, 'MEMBER_CHANGED');
      if (status !== 'ready') throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');

      // Auth soft deletion invalidates credentials and invites but keeps the UUID.
      // Never fall back to hard deletion: projects and quotations have cascading FKs.
      try {
        const deleted = await fetch(`${origin}/auth/v1/admin/users/${target}`, {
          method: 'DELETE', headers, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(25000),
          body: JSON.stringify({should_soft_delete: true}),
        });
        if (!deleted.ok) throw new AdminError(503, 'REMOVAL_PENDING');
      } catch {
        // Membership is already revoked. A retry must not grant access or duplicate the audit.
        throw new AdminError(503, 'REMOVAL_PENDING');
      }
      return { status: 'removed' };
    },
    async changeUserRole(actor: string, target: string, role: string) {
      if (!uuid(actor) || !uuid(target) || !['administrador', 'asesor'].includes(role)) {
        throw new AdminError(400, 'INVALID_USER_ROLE');
      }
      const response = await fetch(`${origin}/rest/v1/rpc/admin_change_user_role`, {
        method: 'POST',
        headers: { apikey: secret, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_actor: actor, p_target: target, p_role: role }),
        cache: 'no-store',
        signal: AbortSignal.timeout(25000),
      });
      if (!response.ok) throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
      const status = await response.json();
      if (status === 'forbidden') throw new AdminError(403, 'ADMIN_REQUIRED');
      if (status === 'not_found') throw new AdminError(404, 'USER_NOT_FOUND');
      if (status === 'last_administrator') throw new AdminError(409, 'LAST_ADMINISTRATOR');
      if (status === 'invalid_role') throw new AdminError(400, 'INVALID_USER_ROLE');
      if (!['updated', 'unchanged'].includes(status)) throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
      return { status };
    },
    async listCatalogDrafts(actor: string, offset: number) {
      if (!uuid(actor) || !Number.isSafeInteger(offset) || offset < 0 || offset > 10000) throw new AdminError(400, 'INVALID_OFFSET');
      const response = await fetch(`${origin}/rest/v1/rpc/list_catalog_draft_candidates`, {
        method: 'POST',
        headers: { apikey: secret, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_actor_id: actor, p_offset: offset }),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
      const result = await response.json();
      if (result.status === 'forbidden') throw new AdminError(403, 'ADMIN_REQUIRED');
      if (result.status !== 'ok') throw new AdminError(400, 'INVALID_OFFSET');
      return result;
    },
    async publishCatalogDraft(actor: string, owner: string, productId: string, revision: number) {
      if (!uuid(actor) || !uuid(owner) || !uuid(productId) || !Number.isSafeInteger(revision) || revision < 1) {
        throw new AdminError(400, 'INVALID_PUBLICATION');
      }
      const response = await fetch(`${origin}/rest/v1/rpc/publish_catalog_product_draft`, {
        method: 'POST',
        headers: { apikey: secret, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_actor_id: actor, p_owner_id: owner, p_product_id: productId, p_expected_revision: revision }),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new AdminError(503, 'ADMIN_BACKEND_UNAVAILABLE');
      const result = await response.json();
      if (result.status === 'published') return result;
      if (result.status === 'forbidden') throw new AdminError(403, 'ADMIN_REQUIRED');
      if (['draft_not_found', 'product_not_found'].includes(result.status)) throw new AdminError(404, result.status.toUpperCase());
      if (['revision_conflict', 'product_not_draft', 'price_overlap'].includes(result.status)) throw new AdminError(409, result.status.toUpperCase());
      throw new AdminError(422, String(result.status ?? 'INVALID_PUBLICATION').toUpperCase());
    },
  };
}
