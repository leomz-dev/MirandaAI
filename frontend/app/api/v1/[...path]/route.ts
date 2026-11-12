import { handleApi, catalogPreview,catalogEditor,roomService,privateDraftService } from '../../../../backend-api';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const service=async()=>{
    const env=parseEnv(await readFile(resolve(process.cwd(),'../backend/.env.local'),'utf8'));
    return roomService(process.env.NEXT_PUBLIC_SUPABASE_URL??'',env.SUPABASE_SECRET_KEY??'');
  };
  const privateService=async()=>{const env=parseEnv(await readFile(resolve(process.cwd(),'../backend/.env.local'),'utf8'));return privateDraftService(process.env.NEXT_PUBLIC_SUPABASE_URL??'',env.SUPABASE_SECRET_KEY??'');};
  return handleApi(request, (await context.params).path, {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    catalogEnabled: process.env.MIRANDA_CATALOG_ENABLED === 'true',
  }, { privateDrafts:{get:async(owner,kind,key)=>(await privateService()).get(owner,kind,key),save:async(owner,kind,key,input)=>(await privateService()).save(owner,kind,key,input)},rooms:process.env.MIRANDA_ROOM_CONFIGURATION==='true'?{
    get:async(owner,room)=>(await service()).get(owner,room),
    save:async(owner,room,input)=>(await service()).save(owner,room,input),
    upload:async(owner,room,input)=>(await service()).upload(owner,room,input),
  }:undefined,catalogPreview: process.env.NODE_ENV==='development' ? async (query,offset,owner,filters)=>{
    const env=parseEnv(await readFile(new URL('../backend/.env.local',`file:///${process.cwd().replaceAll('\\','/')}/`),'utf8'));
    return catalogPreview(process.env.NEXT_PUBLIC_SUPABASE_URL??'',env.SUPABASE_SECRET_KEY??'',query,offset,await (await privateService()).catalog(owner),filters);
  }:undefined,catalogSave:process.env.NODE_ENV==='development'?async(id,input,owner)=>(await privateService()).saveCatalog(owner,id,input):undefined });
}
export const POST = GET;
