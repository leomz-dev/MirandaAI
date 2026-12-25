import { categoryOptions, categorySources, roomSources } from "./catalog-taxonomy.ts";
import { isAllowedSupabaseOrigin } from './config.ts';

export class CatalogServiceError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export type PublishedCatalogPrice = {
  city: string;
  unit: 'unit' | 'm2' | 'ml';
  amount_cop: string;
  valid_from: string;
  valid_until: string;
  is_test?: boolean;
};

export type PublishedCatalogItem = {
  id: string;
  sku: string;
  name: string;
  category: string;
  material: string;
  finish: string;
  dimensions: string;
  unit: 'unit' | 'm2' | 'ml';
  description: string;
  status: 'published';
  review_required: false;
  prices: PublishedCatalogPrice[];
  images: { url: string | null; ambiguous: false }[];
};

export type PublishedCatalogResponse = {
  mode: 'published';
  facets: { category: string[]; material: string[]; finish: string[] };
  total: number;
  next_offset: number | null;
  items: PublishedCatalogItem[];
};

type RpcRow = {
  id: string;
  sku: string;
  name: string;
  category: string;
  material?: string;
  finish?: string;
  dimensions?: string;
  unit?: string;
  description?: string;
  prices?: PublishedCatalogPrice[];
  image_keys?: string[];
};

type RpcResult = {
  total: number;
  next_offset: number | null;
  facets?: { category?: string[]; material?: string[]; finish?: string[] };
  items?: RpcRow[];
};

export function catalogService(
  origin: string,
  secret: string,
  options: { allowedOrigin?: string; assetsBucket?: string } = {},
) {
  if (!isAllowedSupabaseOrigin(origin, options.allowedOrigin) || !secret.startsWith('sb_secret_')) {
    throw new CatalogServiceError(503, 'CATALOG_NOT_APPROVED');
  }
  const bucket = options.assetsBucket || 'catalog-reference-staging';

  async function request<T>(path: string, body?: unknown): Promise<T> {
    const r = await fetch(origin + path, {
      method: body ? 'POST' : 'GET',
      headers: { apikey: secret, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new CatalogServiceError(503, 'CATALOG_NOT_APPROVED');
    return r.json() as Promise<T>;
  }

  return {
    async search(
      query: string,
      offset: number,
      filters: Record<string, string> = {},
    ): Promise<PublishedCatalogResponse> {
      const scoped = Boolean(filters.category || filters.space);
      const rpc = scoped ? 'search_scoped_catalog' : 'search_published_catalog';
      const result = await request<RpcResult>(`/rest/v1/rpc/${rpc}`, {
        p_query: query,
        ...(scoped
          ? { p_categories: categorySources(filters.category ?? ''), p_spaces: roomSources(filters.space ?? '') }
          : { p_category: '' }),
        p_material: filters.material ?? '',
        p_finish: filters.finish ?? '',
        p_sort: filters.sort ?? 'name',
        p_offset: offset,
        p_limit: 25,
      });
      const rows = result.items ?? [];
      const paths = [...new Set(rows.flatMap((row) => row.image_keys ?? []).filter(Boolean))];
      const urls = new Map<string, string>();
      if (paths.length) {
        try {
          const signed = await request<{ path?: string; signedURL?: string }[]>(
            `/storage/v1/object/sign/${bucket}`,
            { paths, expiresIn: 600 },
          );
          for (const entry of signed) {
            if (entry.path && entry.signedURL) {
              urls.set(entry.path, `${origin}/storage/v1${entry.signedURL}`);
            }
          }
        } catch {
          // Image signing failures degrade gracefully to empty image URLs without blocking catalog browsing.
        }
      }

      return {
        mode: 'published',
        facets: {
          category: categoryOptions(result.facets?.category ?? []),
          material: result.facets?.material ?? [],
          finish: result.facets?.finish ?? [],
        },
        total: result.total ?? rows.length,
        next_offset: result.next_offset ?? null,
        items: rows.map((row) => {
          const material = row.material ?? '';
          const finish = row.finish ?? '';
          const dimensions = row.dimensions ?? '';
          const unit = row.unit === 'm2' || row.unit === 'ml' ? row.unit : 'unit';
          return {
            id: row.id,
            sku: row.sku,
            name: row.name,
            category: row.category,
            material,
            finish,
            dimensions,
            unit,
            description:
              row.description || [material, finish, dimensions].filter(Boolean).join(' · '),
            status: 'published',
            review_required: false,
            // `prices` alimenta el editor, con fecha final excluida; `rates` se muestra, con el último día incluido.
            prices: (row.prices ?? []).map(({ is_test: _, ...price }) => price),
            rates: (row.prices ?? []).map(({ is_test, ...price }) => ({ ...price, valid_until: price.valid_until &&
              new Date(Date.parse(price.valid_until) - 86400000).toISOString().slice(0, 10), ...(is_test ? { test: true } : {}) })),
            images: (row.image_keys ?? []).map((key) => ({
              url: urls.get(key) ?? null,
              ambiguous: false,
            })),
          };
        }),
      };
    },
  };
}
