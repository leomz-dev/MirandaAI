"use client";

import { useState, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { isTile, TilePhoto } from "./TilePhoto";
import { hasPendingPrices, ratePrice, ratesOf, type Rate } from "../lib/rates";

export type ProductCardData = {
  id?: string;
  name: string;
  sku: string;
  category?: string;
  material?: string;
  finish?: string;
  dimensions?: string;
  description?: string;
  images?: { url: string | null }[];
  review_required?: boolean;
  prices?: readonly Rate[];
  prices_base?: readonly Rate[];
  /** Tarifas que usa la cotización para una referencia en revisión. */
  rates?: readonly Rate[];
  /** Mayor que cero si hay un borrador privado de la ficha. */
  revision?: number;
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
  /** Precio ya resuelto para la ciudad y la fecha del proyecto. */
  price?: string;
  /** Por qué no se puede elegir ahora: se escribe en el botón. */
  reason?: string;
  /** Acabados del mismo modelo. */
  children?: ReactNode;
};

/** «cartagena » → «Cartagena»: el catálogo escribe los acabados de varias formas. */
export function finishName(product?: Pick<ProductCardData, "finish">) {
  const name = product?.finish?.trim() ?? "";
  return name.charAt(0).toLocaleUpperCase("es") + name.slice(1);
}

/** Junta las referencias que solo cambian de acabado, en el orden del catálogo. */
export function byModel<T extends ProductCardData>(products: T[]): T[][] {
  const models = new Map<string, T[]>();
  for (const product of products) {
    const key = [product.name, product.category, product.material, product.dimensions]
      .map(value => (value ?? "").trim().toLocaleLowerCase("es")).join("|");
    const model = models.get(key);
    // Sin acabado, o con uno repetido, no se distinguirían dentro de la misma tarjeta.
    if (model && finishName(product) && model.every(other => finishName(other) && finishName(other) !== finishName(product))) model.push(product);
    else models.set(model ? `${key}|${product.id}` : key, [product]);
  }
  return Array.from(models.values());
}

type CardState = { price: string; selected: boolean; reason: string; onAction: () => void };
/** Una tarjeta por modelo, con sus acabados para elegir dentro. */
export function ModelCard<T extends ProductCardData>({ options, stateOf, children, ...card }: Pick<Props, "catalogMode" | "action"> & {
  options: T[];
  stateOf: (product: T) => CardState;
  children?: (product: T) => ReactNode;
}) {
  const [picked, setPicked] = useState("");
  const product = options.find(o => o.id === picked) ?? options.find(o => stateOf(o).selected) ?? options[0];
  const state = stateOf(product);
  return <div className="material-choice">
    <ProductCard {...card} {...state} variant="room" product={product} disabled={!!state.reason}>
      {options.length > 1 && <fieldset className="product-finishes">
        <legend>{options.length} acabados</legend>
        {options.map(option => <button type="button" key={option.id} aria-pressed={option === product} onClick={() => setPicked(option.id ?? "")}>
          {stateOf(option).selected && <Icon name="check" size={14} />}{finishName(option)}</button>)}
      </fieldset>}
    </ProductCard>
    {children?.(product)}
  </div>;
}

export function ProductPhoto({ product, onPreview, onZoom, thumbnail }: Pick<Props, "product" | "onPreview"> & {
  onZoom?: (src: string) => void;
  thumbnail?: boolean;
}) {
  const [failed, setFailed] = useState<readonly string[]>([]);
  const images = [...new Set(product.images?.map(image => image.url).filter((url): url is string => Boolean(url)))];
  const src = images.find(url => !failed.includes(url));
  const tile = isTile(product);
  const photoClass = tile && src ? "product-photo product-photo--tile" : "product-photo";
  const alt = onPreview || onZoom || thumbnail ? "" : product.name;
  const onError = () => src && setFailed(previous => [...previous, src]);
  const content = <>
    {src ? (tile ? <TilePhoto key={src} src={src} alt={alt} onError={onError} /> :
      <img src={src} alt={alt} loading="lazy" onError={onError} />) :
      <span className="product-no-photo"><Icon name="image" size={30} weight="duotone" />{onZoom || thumbnail ? "Sin foto" : "Sin fotografía disponible"}</span>}
    {onZoom && src && <span className="proposal-zoom-mark"><Icon name="zoom" size={16} /></span>}
    {!thumbnail && !onZoom && images.length > 1 && src && <span className="product-photo-count"><Icon name="image" size={14} />{images.length} imágenes</span>}
  </>;
  if (thumbnail) return <span className={photoClass}>{content}</span>;
  if (onZoom && src) return <button type="button" className={photoClass} onClick={() => onZoom(src)}
    aria-label={`Ampliar foto de ${[product.name, finishName(product)].filter(Boolean).join(", ")}`}>{content}</button>;
  return onPreview
    ? <button type="button" className={photoClass} aria-label={`Ver imágenes de ${product.name}`} onClick={onPreview}>{content}</button>
    : <div className={photoClass}>{content}</div>;
}

export function ProductCard({ product, catalogMode, action, onAction, onPreview, selected = false, disabled = false, variant = "catalog", price, reason, children }: Props) {
  const count = product.prices?.length ?? 0;
  const published = catalogMode === "published";
  const rates = ratesOf(product);
  const lowest = rates.length ? rates.reduce((a, b) => Number(b.amount_cop) < Number(a.amount_cop) ? b : a) : null;
  const rate = price ?? (lowest
    ? `Desde ${ratePrice(lowest)}${lowest.test ? " · precio de prueba" : ""}`
    : count
    ? `${count} ${count === 1 ? "tarifa" : "tarifas"} ${published ? (count === 1 ? "publicada" : "publicadas") : "sin aplicar"}`
    : published ? "Tarifa pendiente" : "Sin precio publicado");
  const specs = [["Material", product.material], ["Acabado", finishName(product)], ["Medidas", product.dimensions]]
    .filter(([, value]) => value?.trim());
  const icon: IconName = selected ? "check" : variant === "room" ? "plus" : "arrow";
  return (
    <article className={`product-card product-card--${variant}`} data-selected={selected || undefined}>
      <ProductPhoto key={product.id} product={product} onPreview={onPreview} />
      <div className="product-info">
        <div className="product-id">{product.category && <span>{product.category}</span>}<code>{product.sku}</code></div>
        <h3>{product.name}</h3>
        {specs.length > 0 ? <dl className="product-specs">{specs.map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}</dl> : product.description && <p className="product-description">{product.description}</p>}
        {product.review_required && <p className="product-warning">{variant === "room" ? "La foto es de referencia: puede mostrar otro acabado." : "Revisa la foto: puede ser de otra referencia."}</p>}
        {children}
      </div>
      <footer className="product-footer">
        <p>{rate}{!price && lowest && !published && hasPendingPrices(product) && <><br />Tienes cambios de precio sin aplicar: aún no se usan al cotizar</>}</p>
        <button type="button" disabled={disabled || selected} className="product-action" onClick={onAction}>
          {selected ? "Ya está en el ambiente" : reason || action}<Icon name={icon} size={18} />
        </button>
      </footer>
    </article>
  );
}

