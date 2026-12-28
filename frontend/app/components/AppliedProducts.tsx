"use client";

import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Icon } from "./Icon";
import { PhotoZoom, type Picture } from "./PhotoZoom";
import { ProductPhoto } from "./ProductCard";
import { productFor, type CatalogItem } from "../lib/useProposal";

/** `product` falta en los acabados que no son una referencia del catálogo, como el estucado. */
export type Applied = { key: string; target: string; name: string; product?: { product_id: string; sku?: string } };

function AppliedPhoto({ client, item, product, visible, onZoom }: {
  client: SupabaseClient;
  item: Applied;
  product: NonNullable<Applied["product"]>;
  visible: boolean;
  onZoom: (picture: Picture) => void;
}) {
  const { product_id, sku } = product;
  /** Sin definir mientras se consulta: así no dice «Sin foto» antes de tiempo. */
  const [found, setFound] = useState<CatalogItem | null>();
  // Se pide al abrir la pestaña, porque los enlaces de las fotos vencen a los pocos minutos.
  useEffect(() => {
    if (!visible || !sku) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      const result = await productFor(client, { product_id, sku });
      if (!active) return;
      // Sin conexión queda la foto que ya estaba, y se vuelve a intentar.
      if (result === undefined) timer = setTimeout(load, 8000);
      else setFound(result);
    };
    void load();
    return () => { active = false; clearTimeout(timer); };
  }, [client, product_id, sku, visible]);
  async function zoom(src: string) {
    // La tarjeta conserva la foto aunque su enlace haya vencido; para ampliarla hace falta uno vigente.
    const index = found?.images?.findIndex(image => image.url === src) ?? -1;
    const fresh = sku ? await productFor(client, { product_id, sku }) : null;
    onZoom({ src: fresh?.images?.[index]?.url ?? src, caption: item.name });
  }
  if (sku && found === undefined) return <div className="product-photo" />;
  return <>
    <ProductPhoto product={{ ...found, sku: sku ?? "", name: item.name, finish: "" }}
      onZoom={src => void zoom(src)} />
    {found?.review_required && found.images?.some(image => image.url) && <small>Foto de referencia</small>}
  </>;
}

/** Lo elegido para el ambiente, en tarjetas pequeñas con la foto de cada producto. */
export function AppliedProducts({ client, items, visible, labelledBy }: {
  client: SupabaseClient;
  items: Applied[];
  visible: boolean;
  labelledBy: string;
}) {
  const [zoom, setZoom] = useState<Picture | null>(null);
  return <>
    <ul className="applied-products" aria-labelledby={labelledBy}>
      {items.map(item => <li key={item.key} className="product-card">
        {item.product
          ? <AppliedPhoto key={item.product.product_id} client={client} item={item} product={item.product} visible={visible} onZoom={setZoom} />
          : <div className="product-photo"><Icon name={item.key === "ceiling" ? "ceiling" : "wall"} size={36} weight="duotone" /></div>}
        <p><strong>{item.target}</strong>{item.name}</p>
      </li>)}
    </ul>
    {zoom && <PhotoZoom picture={zoom} onClose={() => setZoom(null)} />}
  </>;
}
