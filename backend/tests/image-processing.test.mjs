import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { sanitizeImage } from '../src/image-processing.ts';

test('room image ingest removes metadata and bounds dimensions', async () => {
  const input = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#d4c7b8' } })
    .jpeg().withExif({ IFD0: { Artist: 'Private author' } }).toBuffer();
  assert.ok((await sharp(input).metadata()).exif);
  const output = await sanitizeImage(input, 'image/jpeg');
  const metadata = await sharp(output).metadata();
  assert.equal(metadata.exif, undefined);
  assert.ok(metadata.width <= 2048 && metadata.height <= 2048);
  await assert.rejects(sanitizeImage(new Uint8Array([1, 2, 3]), 'image/jpeg'));
});
