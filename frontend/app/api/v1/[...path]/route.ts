import { handleApi, catalogPreview,catalogEditor } from '../../../../backend-api';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request, context: { params: Promise<{ path: string[] }> }) {
  return handleApi(request, (await context.params).path, {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    catalogEnabled: process.env.MIRANDA_CATALOG_ENABLED === 'true',
  }, { catalogPreview: process.env.NODE_ENV==='development' ? async (query,offset,owner)=>{
    const env=parseEnv(await readFile(new URL('../backend/.env.local',`file:///${process.cwd().replaceAll('\\','/')}/`),'utf8'));
    return catalogPreview(process.env.NEXT_PUBLIC_SUPABASE_URL??'',env.SUPABASE_SECRET_KEY??'',query,offset,catalogEditor(resolve(process.cwd(),'../backend/.catalog-drafts'),owner).read());
  }:undefined,catalogSave:process.env.NODE_ENV==='development'?async(id,input,owner)=>catalogEditor(resolve(process.cwd(),'../backend/.catalog-drafts'),owner).save(id,input):undefined });
}
export const POST = GET;
