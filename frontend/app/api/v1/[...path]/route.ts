import { handleApi } from '../../../../backend-api';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request, context: { params: Promise<{ path: string[] }> }) {
  return handleApi(request, (await context.params).path, {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    catalogEnabled: process.env.MIRANDA_CATALOG_ENABLED === 'true',
  });
}
export const POST = GET;
