import { renderWorker, openaiImageEditProvider } from '../src/render-worker.ts';

const origin = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
const openaiKey = process.env.OPENAI_API_KEY;
if (process.env.MIRANDA_RENDER_WORKER_READY !== 'true' || !origin || !secret || !openaiKey) {
  throw new Error('Set MIRANDA_RENDER_WORKER_READY=true, SUPABASE_URL, SUPABASE_SECRET_KEY and OPENAI_API_KEY in the worker environment.');
}
const worker = renderWorker(origin, secret,
  openaiImageEditProvider(openaiKey, process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.6-flare'),
  process.env.MIRANDA_ALLOWED_SUPABASE_ORIGIN || origin);

do {
  const handled = await worker.runOnce();
  if (process.argv.includes('--once')) break;
  if (!handled) await new Promise(resolve => setTimeout(resolve, 5000));
} while (true);
