import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DraftError, dataErrorStatus, type DraftApi, type Row, PROJECT_PAGE_SIZE } from './drafts';

let client: SupabaseClient | undefined;
let probe: SupabaseClient | undefined;
const boundedFetch:typeof fetch=(input,init)=>fetch(input,{...init,signal:init?.signal?AbortSignal.any([init.signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)});
export function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  const parsed = new URL(url);
  const allowedOrigin = new URL(process.env.NEXT_PUBLIC_MIRANDA_SUPABASE_ORIGIN?.trim() || url).origin;
  if (!((parsed.protocol === 'https:' && parsed.origin === allowedOrigin) || (['localhost', '127.0.0.1'].includes(parsed.hostname) && parsed.protocol === 'http:')) || !key.startsWith('sb_publishable_')) throw new Error('Configuración de entorno inválida. Usa una clave publicable.');
  client ??= createClient(url, key,{global:{fetch:boundedFetch}});
  return client;
}
/** Comprueba la contraseña con una sesión aparte, que se cierra enseguida: la del usuario no se toca. Devuelve el código del error, o vacío. */
export async function checkPassword(email: string, password: string): Promise<string> {
  probe ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global: { fetch: boundedFetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'miranda-password-check' },
  });
  const { error } = await probe.auth.signInWithPassword({ email, password });
  if (error) return error.code ?? 'unavailable';
  await probe.auth.signOut({ scope: 'local' }).catch(() => {});
  return '';
}
export function draftApi(authClient: SupabaseClient, userId: string): DraftApi {
  // Capture identity for every request, including checkpoints after an Auth change.
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global:{fetch:boundedFetch},
    accessToken: async () => {
      const { data } = await authClient.auth.getSession();
      if (data.session?.user.id !== userId) throw new DraftError('unauthenticated');
      return data.session.access_token;
    },
  });
  const check = (error: { code?: string } | null, status?: number) => {
    if (error) throw new DraftError(dataErrorStatus(error.code, status));
  };
  return {
    async list(table, projectId, offset = 0) {
      const all: Row[] = [];
      for (let from = offset; ; from += 500) {
        let query = client.from(table).select('*').eq('owner_id', userId).order(table === 'projects' ? 'updated_at' : 'created_at', { ascending: table !== 'projects' }).order('id').range(from, from + (table === 'projects' ? PROJECT_PAGE_SIZE : 500) - 1);
        if (Array.isArray(projectId)) query = query.in('project_id', projectId);
        else if (projectId) query = query.eq('project_id', projectId);
        const { data, error, status } = await query;
        check(error, status);
        all.push(...(data ?? []));
        if (table === 'projects' || !data || data.length < 500) return all;
      }
    },
    async create(table, row) {
      const { error, status } = await client.from(table).upsert(row, { onConflict: 'id', ignoreDuplicates: true });
      check(error, status);
      const result = await client.from(table).select('*').eq('owner_id', userId).eq('id', row.id).maybeSingle();
      check(result.error, result.status);
      if (!result.data) throw new DraftError('not_found', String(row.id));
      return result.data;
    },
    async save(rpc, args) {
      const { data, error, status } = await client.rpc(rpc, args);
      check(error, status);
      return data;
    },
  };
}
