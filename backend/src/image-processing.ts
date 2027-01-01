import sharp from 'sharp';

export async function sanitizeImage(bytes: Uint8Array, mimeType: 'image/jpeg' | 'image/png') {
  if (bytes.length < 1 || bytes.length > 12582912) throw new Error('INVALID_IMAGE_SIZE');
  const pipeline = sharp(bytes, { limitInputPixels: 40_000_000, failOn: 'error' })
    .rotate()
    .resize(2048, 2048, { fit: 'inside', withoutEnlargement: true });
  const output = mimeType === 'image/png'
    ? await pipeline.png({ compressionLevel: 9 }).toBuffer()
    : await pipeline.jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  if (!output.length || output.length > 12582912) throw new Error('INVALID_IMAGE_SIZE');
  return output;
}

/** Foto de catálogo: siempre JPG, sin datos de la cámara y con fondo blanco donde era transparente. */
export async function catalogPhoto(bytes: Uint8Array) {
  if (bytes.length < 1 || bytes.length > 12582912) throw new Error('INVALID_IMAGE_SIZE');
  return sharp(bytes, { limitInputPixels: 40_000_000, failOn: 'error' })
    .rotate()
    .resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
}

/** Plano de un apartamento: WebP con fondo blanco y líneas nítidas, sin datos de la cámara. */
export async function planImage(bytes: Uint8Array) {
  if (bytes.length < 1 || bytes.length > 12582912) throw new Error('INVALID_IMAGE_SIZE');
  return sharp(bytes, { limitInputPixels: 40_000_000, failOn: 'error' })
    .rotate()
    .resize(2400, 2400, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .webp({ quality: 90 })
    .toBuffer();
}
