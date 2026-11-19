export type CatalogMode = 'published' | 'staging_review' | 'disabled';

export function isAllowedSupabaseOrigin(
  url: string | undefined,
  allowedOrigin = process.env.MIRANDA_ALLOWED_SUPABASE_ORIGIN || process.env.MIRANDA_SUPABASE_ORIGIN || process.env.NEXT_PUBLIC_SUPABASE_URL,
): boolean {
  if (!url) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (['localhost', '127.0.0.1'].includes(parsed.hostname) && parsed.protocol === 'http:') {
    return true;
  }
  let target: string;
  try { target = new URL(allowedOrigin?.trim() || '').origin; } catch { return false; }
  return parsed.protocol === 'https:' && parsed.origin === target;
}

export function resolveCatalogMode(env: Record<string, string | undefined> = process.env): CatalogMode {
  const explicit = env.MIRANDA_CATALOG_MODE?.trim().toLowerCase();
  if (explicit === 'published' || explicit === 'staging_review' || explicit === 'disabled') {
    return explicit;
  }
  if (env.MIRANDA_CATALOG_ENABLED === 'true') {
    return 'published';
  }
  if (env.NODE_ENV === 'development') {
    return 'staging_review';
  }
  return 'disabled';
}

export type BackendRuntimeConfig = {
  url: string;
  publishableKey: string;
  secretKey: string;
  allowedOrigin: string;
  catalogMode: CatalogMode;
  roomConfigurationEnabled: boolean;
  quotationsEnabled: boolean;
};

export async function loadBackendRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
): Promise<BackendRuntimeConfig> {
  const secretKey = env.SUPABASE_SECRET_KEY?.trim() || '';
  const allowedOrigin = (env.MIRANDA_ALLOWED_SUPABASE_ORIGIN?.trim() || env.MIRANDA_SUPABASE_ORIGIN?.trim() || env.NEXT_PUBLIC_SUPABASE_URL?.trim() || '').replace(/\/+$/, '');
  return {
    url: env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? '',
    publishableKey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '',
    secretKey,
    allowedOrigin,
    catalogMode: resolveCatalogMode(env),
    roomConfigurationEnabled: env.MIRANDA_ROOM_CONFIGURATION === 'true',
    quotationsEnabled: env.MIRANDA_QUOTATIONS === 'true',
  };
}
