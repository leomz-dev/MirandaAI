"use client";

import { useState } from "react";
import { Icon, type IconName } from "./Icon";
import { TilePhoto } from "./TilePhoto";

export type ProductCardData = {
  name: string;
  sku: string;
  category?: string;
  material?: string;
  finish?: string;
  dimensions?: string;
  description?: string;
  images?: { url: string | null }[];
  review_required?: boolean;
  prices?: readonly unknown[];
};

type Props = {
  product: ProductCardData;
  catalogMode: "published" | "staging_review";
  action: string;
  onAction: () => void;
  onPreview?: () => void;
  selected?: boolean;
  disabled?: boolean;
  variant?: "catalog" | "room";
};

export function ProductPhoto({ product, onPreview }: Pick<Props, "product" | "onPreview">) {
  const [failed, setFailed] = useState<readonly string[]>([]);
  const images = [...new Set(product.images?.map(image => image.url).filter((url): url is string => Boolean(url)))];
  const src = images.find(url => !failed.includes(url));
  const tile = /\b(pisos?|pared(?:es)?|enchapes?|revestimientos?|baldosas?|azulejos?)\b/i.test(product.category ?? "")
    || /^(cer[aá]mica|porcelanato|gres)$/i.test(product.material?.trim() ?? "");
  const photoClass = tile && src ? "product-photo product-photo--tile" : "product-photo";
  const alt = onPreview ? "" : product.name;
  const onError = () => src && setFailed(previous => [...previous, src]);
  const content = <>
    {src ? (tile ? <TilePhoto key={src} src={src} alt={alt} onError={onError} /> :
      <img src={src} alt={alt} loading="lazy" onError={onError} />) :
      <span className="product-no-photo"><Icon name="image" size={30} weight="duotone" />Sin fotografía disponible</span>}
    {images.length > 1 && src && <span className="product-photo-count"><Icon name="image" size={14} />{images.length} imágenes</span>}
  </>;
  return onPreview
    ? <button type="button" className={photoClass} aria-label={`Ver imágenes de ${product.name}`} onClick={onPreview}>{content}</button>
    : <div className={photoClass}>{content}</div>;
}

export function ProductCard({ product, catalogMode, action, onAction, onPreview, selected = false, disabled = false, variant = "catalog" }: Props) {
  const count = product.prices?.length ?? 0;
  const published = catalogMode === "published";
  const rate = count
    ? `${count} ${count === 1 ? "tarifa" : "tarifas"} ${published ? (count === 1 ? "publicada" : "publicadas") : "en borrador"}`
    : published ? "Tarifa pendiente" : "Sin precio publicado";
  const specs = [["Material", product.material], ["Acabado", product.finish], ["Medidas", product.dimensions]]
    .filter(([, value]) => value?.trim());
  const icon: IconName = selected ? "check" : variant === "room" ? "plus" : "arrow";
  return (
    <article className={`product-card product-card--${variant}`} data-selected={selected || undefined}>
      <ProductPhoto product={product} onPreview={onPreview} />
      <div className="product-info">
        <div className="product-id">{product.category && <span>{product.category}</span>}<code>{product.sku}</code></div>
        <h3>{product.name}</h3>
        {specs.length > 0 ? <dl className="product-specs">{specs.map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}</dl> : product.description && <p className="product-description">{product.description}</p>}
        {product.review_required && <p className="product-warning">Por revisar: asociación o duplicado de imagen</p>}
      </div>
      <footer className="product-footer">
        <p>{rate}</p>
        <button type="button" disabled={disabled || selected} className="product-action" onClick={onAction}>
          {selected ? "Añadido al ambiente" : action}<Icon name={icon} size={18} />
        </button>
      </footer>
    </article>
  );
}

