"use client";

import { useState, type CSSProperties } from "react";

type Crop = { x: number; y: number; width: number; height: number };

// These two catalog photographs show the tile in perspective or in a furnished room.
// The original file hash keeps the focus area from carrying over to a replacement photo.
const focusAreas: Record<string, Crop> = {
  b25c0f7b87b8b42baa1bca4d97b80a584c6e6463e0bd02d141743434aa92d9be: { x: .31, y: .38, width: .40, height: .27 },
  "70d3f31a6945f54e4108396409fc72ec3b287307e13333c646e46c8a4901da2b": { x: .03, y: .74, width: .70, height: .15 },
};

function findSample(image: HTMLImageElement): Crop {
  const full = { x: 0, y: 0, width: 1, height: 1 };
  const file = image.src.split("?")[0].split("/").pop()?.split(".")[0] ?? "";
  if (Object.hasOwn(focusAreas, file)) return focusAreas[file];

  // Measure a thumbnail, even when the supplier uploads a multi-megapixel original.
  const scale = 160 / Math.max(image.naturalWidth, image.naturalHeight);
  const canvas = document.createElement("canvas");
  const width = canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return full;
  ctx.drawImage(image, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const columns = new Uint16Array(width);
  const rows = new Uint16Array(height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (pixels[i + 3] > 128 && Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) < 248) {
        columns[x]++;
        rows[y]++;
      }
    }
  }
  const columnHasTile = (n: number) => n >= Math.max(1, height * .018);
  const rowHasTile = (n: number) => n >= Math.max(1, width * .018);
  const left = columns.findIndex(columnHasTile);
  const top = rows.findIndex(rowHasTile);
  if (left < 0 || top < 0) return full;
  let right = width - 1, bottom = height - 1;
  while (!columnHasTile(columns[right])) right--;
  while (!rowHasTile(rows[bottom])) bottom--;
  const spanX = right - left + 1, spanY = bottom - top + 1;
  if (spanX < width * .08 || spanY < height * .08) return full;
  return { x: (left + spanX * .018) / width, y: (top + spanY * .018) / height,
    width: spanX * .964 / width, height: spanY * .964 / height };
}

/** Pisos y enchapes: la foto se recorta a la muestra, porque muchas traen una pieza sobre fondo blanco. */
export const isTile = ({ category, material }: { category?: string; material?: string }) =>
  /\b(pisos?|pared(?:es)?|enchapes?|revestimientos?|baldosas?|azulejos?)\b/i.test(category ?? "")
  || /^(cer[aá]mica|porcelanato|gres)$/i.test(material?.trim() ?? "");

export function TilePhoto({ src, alt, onError }: { src: string; alt: string; onError: () => void }) {
  const [readable, setReadable] = useState(true);
  const [frame, setFrame] = useState<CSSProperties>();
  return <img className="product-tile-image" src={src} alt={alt} loading="lazy" crossOrigin={readable ? "anonymous" : undefined}
    style={frame} onError={() => readable ? setReadable(false) : onError()}
    onLoad={({ currentTarget: image }) => {
      const crop = readable ? findSample(image) : { x: 0, y: 0, width: 1, height: 1 };
      const ratio = image.naturalWidth / image.naturalHeight;
      const rotate = crop.height > crop.width * ratio * 1.1;
      const width = rotate ? crop.height / ratio : crop.width;
      const height = rotate ? crop.width : crop.height / ratio;
      setFrame({
        width: `max(${100 / width}cqw, ${100 / height}cqh)`,
        transform: `rotate(${rotate ? 90 : 0}deg) translate(${-100 * (crop.x + crop.width / 2)}%, ${-100 * (crop.y + crop.height / 2)}%)`,
      });
    }} />;
}
