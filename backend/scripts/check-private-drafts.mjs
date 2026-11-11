// Read-only storage verification plus an RPC rejected before any write.
import {readFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
import {privateDraftService} from '../src/private-drafts.ts';
const env=parseEnv(await readFile(new URL('../.env.local',import.meta.url),'utf8'));
const storageOrigin = env.MIRANDA_SUPABASE_ORIGIN?.trim();
if (!storageOrigin || new URL(storageOrigin).protocol !== 'https:' ||
    new URL(storageOrigin).origin !== storageOrigin || env.MIRANDA_ALLOWED_SUPABASE_ORIGIN?.trim() !== storageOrigin) {
  throw new Error('Set matching HTTPS origins in backend/.env.local');
}
const service=privateDraftService(storageOrigin,env.SUPABASE_SECRET_KEY??'',storageOrigin);
const owner='ffffffff-ffff-4fff-8fff-fffffffffff1',room='ffffffff-ffff-4fff-8fff-fffffffffff2';
const result=await service.get(owner,'image_plan',room);
if(result.record)throw new Error('Unexpected fixture record');
await service.catalog(owner);
try{await service.save(owner,'image_plan',room,{expected_revision:0,payload:{instructions:'storage verification',references:[]}});throw new Error('Unexpected write');}catch(error){if(error.status!==404)throw error;}
console.log('PASS: cloud private draft reads and missing-room RPC rejection; no fixture records created.');
