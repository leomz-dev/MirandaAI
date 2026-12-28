"use client";
import { useEffect, useId, useState, useRef, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { categoryOptions, roomSelection } from "../../../backend/src/catalog-taxonomy";
import { ceilingLabel, ceilingOptions, emptyFinishes, floorTypeOf, floorTypes, normalizeFinishes, projectTypeLabel, roomElements, selectionKey, wallLabel, wallOptions, type RoomElement, type RoomFinishes } from "../../../backend/src/project-scope";
import { isFloorTarget, isWallTarget, lineAmount, lineSurface, stuccoArea, surfaceOf } from "../../../backend/src/general-prices";
import { roomChoices, roomProgress, type RoomChoices } from "../../../backend/src/room-progress";
import { areaOf, carried, choiceKey, follows, isEmptyPart, joined, needsReview, originOf, ownZone, partIn, partKey, partOf, refitted, roomRoles, sameMeasures, settledMeasures, sharedChoice, sharedParts, validSharedParts, withOrigin, withOwnTiles, withShared, type Measures, type RoomContent, type SharedChoice, type SharedPart, type Spread } from "../../../backend/src/shared-finishes";
import { roomAreas } from "../lib/room-areas";
import { canonicalDecimal, shownDecimal } from "../lib/decimal";
import { archiveBackup, roomBackupKey, roomBackups, settled, sharedWorkKey, track, writeBackup } from "../lib/room-backup";
import { cop, rateFor, ratePrice, ratesOf, unitShort } from "../lib/rates";
import { FormHeading, PhotoInput, SearchField } from "./FormUI";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { DecimalInput } from "./DecimalInput";
import { Icon, type IconName } from "./Icon";
import base from "./BaseFinishes.module.css";
import { roomTitle, roomTitles, type Project, type Visit } from "../lib/types";
import { byModel, finishName, ModelCard, ProductPhoto, type ProductCardData } from "./ProductCard";
import { PhotoZoom, type Picture } from "./PhotoZoom";
import { productFor, type CatalogItem } from "../lib/useProposal";
import { errorCode, errorText, integrationMessages, integrationRequest, isFinal } from "../lib/integration";
type Selection = {
  product_id: string;
  quantity: string;
  unit: "unit" | "m2" | "ml";
  target: string;
  sku?: string;
  name?: string;
  category?: string;
};
type Draft = {
  expected_revision: number;
  source_revision: number;
  selection: Selection[];
  photo_key: string | null;
  finishes: RoomFinishes;
  /** Render que verá el cliente. Ausente en copias anteriores a esta opción: el servidor conserva el suyo. */
  render_id?: string | null;
  /** Piso o paredes elegidos aquí que faltan por llevar a los demás ambientes. */
  share?: SharedPart[];
  /** El ambiente cambió de medidas y quedan cantidades sin revisar. */
  review_quantities?: boolean;
  /** Medidas con las que se calcularon las cantidades. Ausente si cambiaron y no se sabe cuáles eran. */
  measures?: Measures;
};
type Product = ProductCardData & {
  id: string;
  /** Eliminada del catálogo: solo la conserva quien ya la eligió. */
  archived?: boolean;
  unit?: "unit" | "m2" | "ml";
};
const validQuantity = (s: Selection) =>
  s.unit === "unit"
    ? /^[1-9]\d{0,5}$/.test(s.quantity)
    : /^(?:0|[1-9]\d{0,5})(?:\.\d{1,3})?$/.test(s.quantity) &&
      Number(s.quantity) > 0;
type Remote = {
  record: null | {
    revision: number;
    source_revision: number;
    snapshot: { selection: Selection[]; photo_key: string | null; finishes?: Partial<RoomFinishes>; render_id?: string | null; review_quantities?: boolean; measures?: Measures };
  };
  photo_url: string | null;
  /** Piso y paredes del resto del proyecto. */
  shared?: Record<SharedPart, SharedChoice<Selection> | null>;
};
const MAX_LINES = 20;
const NO_SPACE = "Este dispositivo no tiene espacio para guardar una copia. Mantén la página abierta hasta que diga «Guardado».";
const validTileHeight = (value: string | null) => !value || (/^\d{1,2}(\.\d{1,3})?$/.test(value) && Number(value) > 0);
/** Lo mismo dos veces en la misma zona. */
const isRepeated = (selection: Selection[], index: number) => selection.some((s, i) =>
  i !== index && selectionKey(s) === selectionKey(selection[index]));
const isIncomplete = (selection: Selection[], index: number) =>
  !validQuantity(selection[index]) || !selection[index].target.trim() || isRepeated(selection, index);
/** Se puede guardar: ningún dato quedó a medias. */
const isComplete = (d: Draft) => validTileHeight(d.finishes.tile_height) && !d.selection.some((_, i) => isIncomplete(d.selection, i));
/** La base devuelve las claves en otro orden y añade el nombre vigente: se compara solo lo elegido. */
const contentOf = (d: Draft) => JSON.stringify([
  d.selection.map(s => [selectionKey(s), s.unit, s.quantity]), d.photo_key, d.render_id ?? null, !!d.review_quantities, normalizeFinishes(d.finishes)]);
const sameConfiguration = (a: Draft, b: Draft) => contentOf(a) === contentOf(b);
type Copy = { draft: Draft; savedAt: number; /** Lo último confirmado cuando se hizo la copia. */ confirmed: Draft | null };
/** Copia de este dispositivo. Las antiguas guardaban «12,5» como se escribe. */
function readCopy(raw: string | null): Copy | null {
  try {
    const { _savedAt, _confirmed, ...d } = JSON.parse(raw ?? "");
    if (!Array.isArray(d.selection) || typeof d.expected_revision !== "number") return null;
    const finishes = normalizeFinishes(d.finishes);
    const draft: Draft = {
      ...d,
      share: validSharedParts(d.share) ? d.share : undefined,
      selection: d.selection.map((s: Selection) => ({ ...s, quantity: canonicalDecimal(String(s.quantity ?? "")) })),
      finishes: { ...finishes, tile_height: finishes.tile_height && canonicalDecimal(finishes.tile_height) },
    };
    return { draft, savedAt: _savedAt ?? 0, confirmed: readCopy(JSON.stringify(_confirmed ?? null))?.draft ?? null };
  } catch { return null; }
}
/** Lo guardado en el servidor, que es lo único que puede usar el render. */
export type RoomState = {
  /** 0 si aún no hay configuración guardada. */
  revision: number;
  selection: { product_id: string; sku?: string; name?: string; target: string; finish: string }[];
  wall: RoomFinishes["wall"];
  ceiling: RoomFinishes["ceiling"];
  photo_key: string | null;
  photo_url: string | null;
  /** Render elegido para la presentación al cliente. */
  render_id: string | null;
  chooseRender: (id: string | null) => void;
  /** Hay cambios sin guardar o la configuración se está cargando. */
  pending: boolean;
};

const finishIcons: Record<string, IconName> = {
  piso: "floor", muros: "wall", paredes: "wall", baldosa: "wall", altura_enchape: "height", cielo_raso: "ceiling", techo: "ceiling",
  iluminacion: "light", centro_entretenimiento: "screen", puerta: "door", mueble: "furniture",
};

/** Fila de Acabados base: la misma en Remodelación y en Obra gris. */
function BaseFinishRow({ element, detail, field, children }: {
  element: RoomElement;
  detail?: ReactNode;
  /** Campo que nombra la fila, cuando no lleva botones. */
  field?: string;
  children: ReactNode;
}) {
  return <li>
    <div role="group" aria-label={element.label} className={base.row}>
      <div className={base.title}>
        <span className={base.icon}><Icon name={finishIcons[element.id] ?? "box"} weight="duotone" size={24} /></span>
        <div>
          <strong>{field ? <label htmlFor={field}>{element.label}</label> : element.label}</strong>
          {detail && <div className={base.detail}>{detail}</div>}
        </div>
      </div>
      <div className={element.kind === "ceiling" ? base.ceiling : base.actions}>{children}</div>
    </div>
  </li>;
}

function SelectedMaterialCard({ client, line, product, title, quantity, lookup, index, open, incomplete, cost, onOpen, onClose, actions, children }: {
  client: SupabaseClient;
  line: Selection;
  product?: Product;
  title: string;
  quantity: string;
  lookup: boolean;
  index: number;
  open: boolean;
  incomplete: boolean;
  cost: string;
  onOpen: () => void;
  onClose: () => void;
  actions: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  const [zoom, setZoom] = useState<Picture | null>(null);
  const [reference, setReference] = useState<CatalogItem | null>(null);
  const sku = line.sku || product?.sku;
  const id = line.product_id;
  // La lista de tarifas publicadas no siempre incluye fotos. Resolvemos la misma
  // referencia que en la propuesta sin modificar los datos que se cotizan.
  useEffect(() => {
    if (!lookup || !sku) return;
    let active = true;
    void productFor(client, { product_id: id, sku }).then(item => {
      if (active) setReference(item ?? null);
    });
    return () => { active = false; };
  }, [client, id, sku, lookup]);
  const photo = lookup ? reference : product;
  const finish = finishName(product) || finishName(photo ?? undefined);
  const description = [title, finish].filter(Boolean).join(", ");
  const zone = line.target || "Zona pendiente";
  const image = { ...photo, sku: sku ?? "", name: title, finish };
  const specs = [
    ["Acabado", finish],
    ["Material", product?.material || photo?.material],
    ["Medidas", product?.dimensions || photo?.dimensions],
  ].filter(([, value]) => value);
  return <>
    <button type="button" className="material-card" id={`selection-${index}`} data-incomplete={incomplete || undefined}
      aria-haspopup="dialog" aria-label={`${zone} · ${description} · ${quantity}${incomplete ? " · Falta completar" : ""}`} onClick={onOpen}>
      <ProductPhoto product={image} thumbnail />
      <span className="material-card-label">
        <strong>{zone}</strong><Icon name="arrow" size={16} />
      </span>
      <span className="material-card-name">{title}</span>
      {incomplete && <span className="material-card-warning"><Icon name="warning" size={14} />Falta completar</span>}
    </button>
    {open && <Dialog titleId={titleId} onClose={onClose} className="form-dialog material-detail" initialFocus="button">
      <div className="form-editor">
        <FormHeading id={titleId} context="Material" detail={product?.category || "Elegido"} title={title} onClose={onClose} closeLabel="Cerrar detalle" />
        <div className="form-body material-detail-body">
          <div className="material-detail-media">
            <ProductPhoto product={image} onZoom={src => setZoom({ src, caption: description })} />
            {photo?.review_required && photo.images?.some(item => item.url) && <small>Foto de referencia</small>}
          </div>
          <div className="material-detail-data">
            {sku && <p className="material-sku">Ref. {sku}</p>}
            {specs.length > 0 && <dl>{specs.map(([label, value]) =>
              <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
            <strong className="material-detail-cost">{cost}</strong>
          </div>
          {children}
        </div>
        <footer className="material-detail-actions">{actions}</footer>
      </div>
    </Dialog>}
    {open && zoom && <PhotoZoom picture={zoom} onClose={() => setZoom(null)} />}
  </>;
}

export function RoomConfigurator({
  client,
  userId,
  project,
  visit,
  visible,
  next,
  onQuote,
  onState,
  onSaved,
  onProgress,
  onSpread,
}: {
  client: SupabaseClient;
  userId: string;
  project: Project;
  visit: Visit;
  visible: boolean;
  /** El ambiente que sigue. Sin él, el paso siguiente es la cotización. */
  next?: { label: string; go: () => void };
  onQuote: () => void;
  onState?: (state: RoomState) => void;
  /** El servidor confirmó un guardado, incluso si el ambiente ya se cerró. */
  onSaved?: () => void;
  /** Lo que tiene guardado este ambiente, para el avance del proyecto. */
  onProgress?: (choices: RoomChoices) => void;
  /** El piso o las paredes de aquí llegaron a los demás ambientes. */
  onSpread?: (spread: Spread) => void;
}) {
  const previewUrl = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    },
    [],
  );
  const key = roomBackupKey(userId, visit.id);
  const backupKey = useRef(key);
  /**
   * La copia más reciente pasa a ser la de esta pestaña y las demás se archivan: si quedara la de una
   * pestaña cerrada, volvería a aparecer como lo actual después de guardar otra cosa encima.
   */
  function adoptBackup() {
    const copies = roomBackups(key).flatMap(k => {
      const raw = localStorage.getItem(k);
      const copy = readCopy(raw);
      return copy ? [{ k, raw: raw!, copy }] : [];
    }).sort((a, b) => b.copy.savedAt - a.copy.savedAt);
    const [latest, ...older] = copies;
    if (!latest) return null;
    try {
      if (latest.k !== backupKey.current) {
        localStorage.setItem(backupKey.current, latest.raw);
        localStorage.removeItem(latest.k);
      }
      for (const { k, raw, copy } of older) {
        if (k !== backupKey.current) localStorage.removeItem(k);
        if (!sameConfiguration(copy.draft, latest.copy.draft)) archiveBackup(key, raw);
      }
    } catch {}
    return latest.copy;
  }
  /** Lo último que confirmó el servidor: con ello se distingue lo elegido aquí de lo que llegó de otro ambiente. */
  const confirmed = useRef<Draft | null>(null);
  const keep = (d: Draft) => writeBackup(backupKey.current, { ...d, _confirmed: confirmed.current });
  function clearBackup(sent: Draft) {
    for (const k of roomBackups(key)) {
      const copy = readCopy(localStorage.getItem(k));
      if (k === backupKey.current || (copy && sameConfiguration(copy.draft, sent))) localStorage.removeItem(k);
    }
  }
  const [draft, setDraft] = useState<Draft>({
    expected_revision: 0,
    source_revision: visit.revision ?? 0,
    selection: [],
    photo_key: null,
    finishes: emptyFinishes(),
    render_id: null,
  });
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  /** Por qué no se guardó o no se cargó. Sin fallo no hay aviso: basta con el estado de arriba. */
  const [failure, setFailure] = useState<{ code: string; text: string } | null>(null);
  const [notice, setNotice] = useState("");
  /** No se pudo leer lo guardado: editar encima lo reemplazaría sin verlo. */
  const [unread, setUnread] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  /** El piso y las paredes son del proyecto; en baños y zona de labores se pueden cambiar, y en la cocina solo las paredes. */
  const roles = roomRoles(visit.space);
  const [shared, setShared] = useState<Remote["shared"]>();
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
  // Un guardado o una foto en curso leen y completan lo elegido aunque el ambiente ya no esté en pantalla.
  const currentDraft = useRef(draft);
  function put(next: Draft) {
    currentDraft.current = next;
    setDraft(next);
  }
  const pendingSave = useRef(false);
  function mark(value: boolean) {
    pendingSave.current = value;
    setDirty(value);
  }
  const gone = useRef(false);
  /** Motivo por el que repetir el guardado no sirve. Vacío si se guarda solo. */
  const paused = useRef("");
  function pause(code: string) {
    // Los datos del ambiente aún se están guardando: basta con volver a intentarlo.
    paused.current = isFinal(code) && code !== "REVISION_CONFLICT" ? code : "";
  }
  /** Lo último enviado sin respuesta: el servidor pudo guardarlo igual. */
  const unanswered = useRef<Draft | null>(null);
  const attempts = useRef(0);
  const operation = useRef(false);
  const inFlight = useRef<Promise<void> | null>(null);
  const projectWork = sharedWorkKey(userId, project.id);
  const tileHeightValid = validTileHeight(draft.finishes.tile_height);
  const repeated = (index: number) => isRepeated(draft.selection, index);
  const valid = isComplete(draft);
  // Obra gris: el precio se cierra por metraje del apartamento, así que solo se eligen
  // referencias y acabados, sin medidas ni cantidades por espacio.
  const fixed = project.projectType === "obra_gris";
  const width = Number(visit.width), length = Number(visit.length), height = Number(visit.wallHeight);
  const areas = roomAreas(visit);
  const measures = { width: visit.width, length: visit.length, height: visit.wallHeight };
  type Surface = keyof typeof areas;
  function remainingArea(surface: Surface, exceptIndex?: number) {
    const used = draft.selection.filter((line, index) => index !== exceptIndex && line.unit === "m2" &&
      (surface === "Piso" ? isFloorTarget : isWallTarget)(line.target))
      .reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);
    const remaining = Number((areas[surface] - used).toFixed(3));
    return remaining > 0 && remaining < 1000000 ? String(remaining) : "";
  }
  const [category,setCategory] = useState("");
  const [browse,setBrowse] = useState(false);
  const [scope,setScope] = useState("Completo");
  const [custom,setCustom] = useState("");
  // Las líneas se identifican por su posición: el mismo producto puede estar en el piso y en la pared.
  const [detailIndex, setDetailIndex] = useState<number | null>(null);
  const [editing,setEditing] = useState<number|null>(null);
  const [operationType,setOperationType] = useState<"replace"|"split">("replace");
  /** Se pidió «Añadir otro»: la siguiente elección no sustituye a la anterior. */
  const [adding,setAdding] = useState(false);
  const [compare,setCompare] = useState<Product[]>([]);
  const original = editing===null ? undefined : draft.selection[editing];
  const surface = fixed ? null : category==="Pared" ? "Paredes" : category==="Piso" ? "Piso" : null;
  const capacity = surface ? remainingArea(surface) : "";
  const tileHeight = Number(draft.finishes.tile_height);
  // Misma superficie bruta de los cuatro muros, limitada a la altura del enchape.
  const tileArea = width>0 && length>0 && tileHeight>0 ? String(Number((2*(width+length)*Math.min(tileHeight, height>0 ? height : tileHeight)).toFixed(3))) : "";
  const measuredQuantity = scope==="Completo" ? capacity : scope==="Enchape" ? tileArea : custom;
  const proposedQuantity = original && operationType==="replace" ? original.quantity : original || surface ? measuredQuantity : "1";
  const splitOK = !original || operationType!=="split" || (Number(custom)>0 && Number(custom)<Number(original.quantity));
  const [floorFilter,setFloorFilter] = useState("");
  function chooseCategory(name:string) {
    setCategory(name);setBrowse(true);setScope("Completo");setCustom("");setCompare([]);setQuery("");setTerm("");setEditing(null);setAdding(false);setNotice("");
    setFloorFilter(name==="Piso" ? draft.finishes.floor_type ?? "" : "");
  }
  // La lista es más alta que la pantalla: el foco solo la dejaría a la mitad.
  function showPicker() {
    requestAnimationFrame(()=>{
      const picker = document.getElementById("material-picker");
      picker?.focus({preventScroll:true});
      picker?.scrollIntoView({block:"start"});
    });
  }
  function openPicker(element:RoomElement) {
    chooseCategory(element.category!);
    // El enchape y la pintura comparten la categoría del catálogo, no la decisión.
    setAdding(element.kind==="wall" ? draft.selection.some(line=>surfaceIn(line)==="enchape") : elementLines(element).length>0);
    showPicker();
  }
  function editLine(index:number, split:boolean) {
    setDetailIndex(null);
    const line = draft.selection[index];
    const name = isWallTarget(line.target) ? "Pared" : isFloorTarget(line.target) ? "Piso" :
      categoryOptions([productOf(line.product_id)?.category || ""])[0] || "";
    chooseCategory(name);setEditing(index);setOperationType(split?"split":"replace");
    // Al sustituir o repartir un piso se parte del mismo tipo que la referencia original.
    if(name==="Piso") setFloorFilter(floorTypeOf(productOf(line.product_id)?.material) || draft.finishes.floor_type || "otros");
    if(split) setScope("Parte");
    showPicker();
  }
  function unitFor(product:Product):Selection["unit"] {
    return product.unit ?? (/piso|pared|enchape/i.test(product.category ?? "") ? "m2" : "unit");
  }
  /** Zona en la que quedaría el producto. Vacía si el asesor debe escribirla. */
  function targetFor(product:Product) {
    const headings = categoryOptions([product.category || ""]);
    // Lo que cubre solo una parte del piso o de los muros es de este ambiente; lo que los cubre enteros, del proyecto.
    const part = original ? operationType==="split" && partIn(original) : scope!=="Completo" && surface && partOf(surface);
    if (roles && part) return ownZone(part, product.name);
    return original?.target || surface || category || (headings.length===1 ? (headings[0]==="Pared"?"Paredes":headings[0]) : "");
  }
  const chosen = (product:Product) => {
    const wanted = selectionKey({product_id:product.id,target:targetFor(product)});
    return draft.selection.some(line=>selectionKey(line)===wanted);
  };
  /** Obra gris cobra un solo piso, enchape o pintura por ambiente: elegir otro cambia el que había, salvo con «Añadir otro». */
  function replaced(product:Product) {
    const kind = fixed && !original && !adding ? surfaceOf(product.category ?? "",{name:product.name,target:targetFor(product)}) : null;
    return kind ? draft.selection.map(line=>surfaceIn(line)).lastIndexOf(kind) : -1;
  }
  function productAction(product: Product) {
    if (original) return "Elegir esta referencia";
    if (replaced(product) >= 0) return "Cambiar por esta referencia";
    if (category === "Piso") return "Usar este piso";
    if (category === "Pared") return fixed && /pintura/i.test(product.name) ? "Usar esta pintura" : "Usar este enchape";
    return category ? "Elegir referencia" : "Añadir al ambiente";
  }
  /** Por qué no se puede elegir ahora. Vacío si se puede. */
  function blockedReason(product:Product) {
    if(loading) return "Cargando el ambiente…";
    if(disabled) return "Guardando el ambiente…";
    if(draft.selection.length>=MAX_LINES && (original ? operationType==="split" : replaced(product)<0)) return `Máximo ${MAX_LINES} materiales por ambiente`;
    if(fixed) return "";
    if(original && operationType==="split") {
      // Repartir exige la misma unidad; al sustituir por otra, la cantidad se vuelve a calcular o a pedir.
      return !splitOK || !validQuantity({...original,quantity:custom}) ? "Escribe el área que cubre" :
        original.unit!==unitFor(product) ? "Se vende en otra unidad" : "";
    }
    if(surface && unitFor(product)==="m2" && !original) {
      if(!validQuantity({unit:"m2",quantity:measuredQuantity} as Selection)) return scope!=="Completo" ? "Escribe el área que cubre" :
        areas[surface] ? "El área ya está asignada" : "Faltan las medidas del ambiente";
      if(areas[surface] && Number(measuredQuantity)>Number(capacity)) return "Supera el área disponible";
    }
    return "";
  }
  function focusLine(index: number, completeMissing = false) {
    requestAnimationFrame(()=>{
      const line = document.getElementById(`selection-${index}`);
      line?.focus({preventScroll:true});
      line?.scrollIntoView({block:"center"});
      if (completeMissing && line) setDetailIndex(index);
    });
  }
  function addProduct(product:Product) {
    if(blockedReason(product) || chosen(product)) return;
    const target = targetFor(product);
    // En Obra gris, un piso, enchape o pintura solo registra la referencia (1 ud.): su importe sale del metraje.
    const included = fixed && !!surfaceOf(product.category ?? "",{name:product.name,target});
    const unit = included ? "unit" : unitFor(product);
    const quantity = included ? "1" : original && original.unit===unit ? (operationType==="split"?custom:original.quantity) : surface && unit==="m2" ? measuredQuantity :
      unit==="m2" ? (target==="Piso" || target==="Paredes" ? remainingArea(target,editing ?? undefined) : "") : "1";
    const line = {product_id:product.id,sku:product.sku,name:product.name,category:product.category,target,unit,quantity};
    let selection = [...draft.selection,line];
    let index = draft.selection.length;
    if(original && editing!==null) {
      const split = !fixed && operationType==="split";
      selection = draft.selection.map((row,i)=>i!==editing ? row : !split ? line :
        {...row,quantity:String(Number((Number(original.quantity)-Number(custom)).toFixed(3)))});
      if(split) selection.push(line); else index = editing;
    }
    const previous = replaced(product);
    if(previous>=0) {
      selection = draft.selection.map((row,i)=>i===previous ? line : row);
      index = previous;
    }
    // Una referencia de piso y pared usada en muros no cambia el tipo de piso.
    const floor = target==="Piso";
    change({selection, ...(floor ? {finishes:{...draft.finishes, floor_type: floorTypeOf(product.material) || null}} : {})});
    setEditing(null);setAdding(false);setCompare([]);
    setNotice(`${product.name.trim()}${finishName(product) ? `, ${finishName(product)}` : ""}: ${previous>=0 || (original && operationType==="replace") ? "cambiado" : "añadido"}${target ? ` en ${target.toLowerCase()}${isShared(line) ? " de todo el proyecto" : ""}` : ". Escribe en qué zona va"}.`);
    focusLine(index, isIncomplete(selection, index));
  }
  const inArea = "Incluido en el precio por metraje";
  /** Precio de una referencia en la ciudad y fecha del proyecto: por unidad o, con cantidad, el importe. */
  function priceText(product:Product, quantity?:string) {
    if(!project.city || !project.executionDate) return `Precio al indicar la ${project.city ? "fecha de ejecución" : "ciudad"}`;
    const rate=rateFor(ratesOf(product),project.city,project.executionDate);
    if(!rate || rate.unit!==unitFor(product)) return `Sin tarifa para ${project.city} en la fecha de ejecución`;
    if(quantity!==undefined && !validQuantity({unit:rate.unit,quantity} as Selection)) return "Importe pendiente · falta cantidad";
    return (quantity===undefined ? ratePrice(rate) : cop(/^\d+$/.test(rate.amount_cop) ? String(lineAmount(BigInt(rate.amount_cop),quantity)) : Number(rate.amount_cop)*Number(quantity))) + (rate.test ? " · precio de prueba" : "");
  }
  const surfaceIn = (line:Pick<Selection,"product_id"|"target"|"name">) => lineSurface(productOf(line.product_id)?.category,line);
  // En Obra gris el metraje cubre pisos, enchapes y pintura; los demás productos se suman aparte.
  const cardPrice = (product:Product) => fixed && surfaceOf(product.category ?? "",{name:product.name,target:category}) ? inArea : priceText(product);
  /** Cantidad con la que se añadiría: lo que no se vende por m² entra de a uno, aunque la superficie esté medida. */
  function comparedQuantity(product:Product) {
    const unit=unitFor(product);
    if(original ? original.unit===unit : unit==="m2") return proposedQuantity;
    return unit!=="m2" ? "1" : surface ? measuredQuantity : "";
  }
  const estimate = (product:Product) => fixed ? cardPrice(product) : priceText(product,comparedQuantity(product));
  /** Línea de Obra gris sin cantidad propia: la cubre el precio por metraje. */
  const covered = (line:Selection) => fixed && !!surfaceIn(line) && (!!productOf(line.product_id) || (line.unit==="unit" && line.quantity==="1"));
  const quantityLabel = (line: Selection) => `${shownDecimal(line.quantity) || "—"} ${unitShort(line.unit)}`;
  /** Varios muebles se llaman igual y solo cambian de acabado: el nombre lo dice siempre. */
  const lineFinish = (line:Selection) => finishName(productOf(line.product_id));
  const lineTitle = (line: Selection) => (line.name || productOf(line.product_id)?.name || line.sku || "Producto").trim();
  const lineName = (line:Selection) => [lineTitle(line), lineFinish(line)].filter(Boolean).join(", ");
  function lineCost(line:Selection) {
    const product=productOf(line.product_id);
    if(!product) return "Su precio se consulta al cotizar";
    if(covered(line)) return inArea;
    return product.unit && line.unit!==product.unit ? "Revisa la unidad: su precio está en otra" : priceText(product,line.quantity);
  }
  const configuration = `rooms/${visit.id}/configuration`;
  async function saveConfiguration() {
    if (disabled || operation.current || !pendingSave.current || !isComplete(currentDraft.current)) return;
    operation.current = true;
    setSaving(true);
    inFlight.current = track(key, sendConfiguration());
    await inFlight.current;
    setSaving(false);
  }
  /** El servidor confirmó el reparto: el resto del proyecto tiene ahora lo mismo que este ambiente. */
  function showSpread(parts: SharedPart[], saved: RoomContent<Selection>, spread?: Spread) {
    setShared(old => ({ piso: null, paredes: null, ...old,
      ...Object.fromEntries(parts.map(part => [part, isEmptyPart(saved, part) ? null : sharedChoice(saved, part)])) }));
    if (!spread) return;
    onSpread?.(spread);
    const titles = roomTitles(project.visits);
    const rooms = spread.waiting.flatMap(id => titles.get(id) ?? []);
    const what = parts.length > 1 ? "El piso y las paredes se añadirán" : parts[0] === "piso" ? "El piso se añadirá" : "Las paredes se añadirán";
    if (rooms.length) setNotice(`${what} al medir ${rooms.join(", ")}.`);
  }
  /** Lo de esta pantalla sobre lo que guardó el servidor, si allí solo cambió el piso o las paredes del proyecto. */
  function rebased(mine: Draft, server: Draft): Draft | null {
    for (const known of [confirmed.current, unanswered.current]) {
      const same = (field: "photo_key" | "render_id") => [known, mine].some(d => (d?.[field] ?? null) === (server[field] ?? null));
      if (!known || !same("photo_key") || !same("render_id")) continue;
      const both = joined<Selection>(known, mine, server, mine.share);
      if (both && both.selection.length <= MAX_LINES) return {
        ...mine, ...both,
        expected_revision: server.expected_revision,
        source_revision: server.source_revision,
        measures: mine.measures && known.measures && !sameMeasures(mine.measures, known.measures) ? mine.measures : server.measures,
        review_quantities: mine.review_quantities || server.review_quantities,
      };
    }
    return null;
  }
  async function sendConfiguration() {
    let conflicts = 0;
    try {
      for (;;) {
        const sent = currentDraft.current;
        // Sin espacio para la copia se envía igual: el servidor es quien la confirma.
        keep(sent);
        try {
          const r = await integrationRequest<{
            record: NonNullable<Remote["record"]>;
            photo_url: string | null;
            spread?: Spread;
          }>(client, configuration, {
            ...sent,
            source_revision: visit.revision,
            expected_project_revision: project.revision,
          });
          unanswered.current = null;
          attempts.current = 0;
          paused.current = "";
          setFailure(null);
          onSaved?.();
          reportProgress.current?.(roomChoices(r.record.snapshot));
          confirmed.current = fromServer(r.record);
          const sharing = sent.share?.filter(part => roles?.[part] === "common");
          if (sharing?.length) showSpread(sharing, confirmed.current, r.spread);
          if (currentDraft.current === sent) {
            put(fromServer(r.record));
            mark(false);
            clearBackup(sent);
            setPhoto(r.photo_url);
            return;
          }
          // Se eligió algo más mientras se guardaba: sigue sobre la versión recién guardada.
          put({ ...currentDraft.current, share: pendingShare(currentDraft.current, sent), expected_revision: r.record.revision, source_revision: r.record.source_revision });
          keep(currentDraft.current);
          // En pantalla lo envía el guardado automático; si el ambiente ya se cerró, no lo haría nadie.
          if (!gone.current || !isComplete(currentDraft.current)) return;
        } catch (e) {
          const code = errorCode(e);
          if (code === "ROOM_REVISION_CONFLICT" && conflicts++ < 3) {
            const remote = await integrationRequest<Remote>(client, configuration).catch(() => null);
            const server = remote?.record && fromServer(remote.record);
            // El guardado anterior llegó aunque se perdiera la respuesta: no son dos versiones.
            if (server && [sent, unanswered.current].some(d => d && sameConfiguration(d, server))) {
              confirmed.current = server;
              put({ ...currentDraft.current, expected_revision: server.expected_revision });
              continue;
            }
            // Desde otro ambiente se cambió el piso o las paredes de todo el proyecto: se une a lo elegido aquí.
            const both = server && rebased(currentDraft.current, server);
            if (both) {
              confirmed.current = server;
              setShared(remote.shared);
              put(both);
              continue;
            }
          }
          if (!isFinal(code)) unanswered.current = sent;
          pause(code);
          attempts.current = Math.min(attempts.current + 1, 4);
          setFailure({ code, text: errorText(e, "No se pudo guardar. Lo reintentamos en unos segundos.") });
          return;
        }
      }
    } finally {
      operation.current = false;
    }
  }
  const ownTiles = (d: Draft): Draft => ({ ...d, ...withOwnTiles<Selection>(d, roles) });
  function fromServer(record: Remote["record"]): Draft {
    return {
      expected_revision: record?.revision ?? 0,
      source_revision: record?.source_revision ?? visit.revision ?? 0,
      ...withOwnTiles<Selection>({ selection: record?.snapshot.selection ?? [], finishes: normalizeFinishes(record?.snapshot.finishes) }, roles),
      photo_key: record?.snapshot.photo_key ?? null,
      // Lo guardado antes no dice sus medidas: son las de ahora si la visita no ha cambiado desde entonces.
      measures: record?.snapshot.measures ?? (!record || record.source_revision === visit.revision ? measures : undefined),
      render_id: record?.snapshot.render_id ?? null,
      ...(record?.snapshot.review_quantities ? { review_quantities: true } : {}),
    };
  }
  function retrySave() {
    paused.current = "";
    if (unread) void load();
    else void saveConfiguration();
  }
  /** Lo de esta pantalla reemplaza a lo guardado desde otro dispositivo. */
  async function keepMine() {
    try {
      const remote = await integrationRequest<Remote>(client, configuration);
      paused.current = "";
      attempts.current = 0;
      setFailure(null);
      mark(true);
      confirmed.current = fromServer(remote.record);
      setShared(remote.shared);
      put({ ...currentDraft.current, expected_revision: remote.record?.revision ?? 0 });
    } catch (e) {
      setFailure({ code: "ROOM_REVISION_CONFLICT", text: errorText(e) });
    }
  }
  const saveRef = useRef(saveConfiguration);
  saveRef.current = saveConfiguration;
  useEffect(() => {
    // Una zona a medio escribir se guarda al terminarla.
    if (disabled || saving || !dirty || !valid || paused.current || writing.current) return;
    const timer = setTimeout(
      () => {
        if (navigator.onLine) void saveRef.current();
      },
      attempts.current ? Math.min(30000, 2000 * 2 ** attempts.current) : 1500,
    );
    return () => clearTimeout(timer);
  }, [
    draft,
    dirty,
    saving,
    loading,
    visit.revision,
    project.revision,
    visit.dirty,
    project.dirty,
  ]);
  useEffect(() => {
    gone.current = false;
    const online = () => {
      if (unreadRef.current) void loadRef.current();
      else if (!paused.current) void saveRef.current();
    };
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("online", online);
      gone.current = true;
      if (!paused.current) void saveRef.current();
      // El ambiente que se abre ahora espera a tener el piso y las paredes recién elegidos aquí.
      if (operation.current && currentDraft.current.share?.length && inFlight.current) void track(projectWork, inFlight.current);
    };
  }, []);
  const [query, setQuery] = useState("");
  const [catalogMode, setCatalogMode] = useState<"published" | "staging_review">(
    "staging_review",
  );
  const [hasReviewCatalog, setHasReviewCatalog] = useState(false);
  const [publishedOnly, setPublishedOnly] = useState(false);
  function switchCatalog(published: boolean) {
    if (published === publishedOnly) return;
    ++requestNumber.current;
    setPublishedOnly(published);
    setItems([]);
    setCompare([]);
    setBrowse(true);
    setTerm("");
    setQuery("");
    // Keep the measured area and any active replacement across catalogues.
    if (!surface) setCategory("");
  }
  const requestNumber = useRef(0);
  const [searching, setSearching] = useState(false);
  const [searchMessage, setSearchMessage] = useState("");
  const [items, setItems] = useState<Product[]>([]);
  // Lo ya consultado sigue clasificando y valorando las líneas elegidas al cambiar de catálogo.
  const [seen, setSeen] = useState<Record<string, Product>>({});
  function productOf(id:string):Product|undefined { return items.find(p=>p.id===id) ?? seen[id]; }
  const [term,setTerm] = useState("");
  const categories = categoryOptions(items.map(p=>p.category || "").filter(Boolean));
  const normalize = (v:string)=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const floorItems = items.filter(p=>categoryOptions([p.category || ""]).includes("Piso"));
  const floorStep = category==="Piso" && !floorFilter;
  const results = items.filter(p=>(!category || categoryOptions([p.category || ""]).includes(category)) &&
    (category!=="Piso" || !floorFilter || (floorFilter==="otros" ? !floorTypeOf(p.material) : floorTypeOf(p.material)===floorFilter)) &&
    normalize([p.name,p.sku,p.material,p.finish,p.category].join(" ")).includes(normalize(term.trim())));
  const space = roomSelection(visit.space) || visit.space;
  const elements = roomElements(project.projectType, space);
  const planned = fixed && !!project.builderUnitId;
  const choices = roomChoices(draft);
  const progress = roomProgress(visit, choices, planned);
  function lineHeadings(line: Selection) {
    const product = productOf(line.product_id);
    if (product) return categoryOptions([product.category || ""]);
    return isFloorTarget(line.target) ? ["Piso"] : isWallTarget(line.target) ? ["Pared"] : [line.target.trim()];
  }
  function elementLines(element: RoomElement) {
    if (!element.category) return [];
    return draft.selection.map((line, index) => ({ line, index })).filter(({ line }) => {
      // Un producto de piso y pared cuenta donde se puso, no en las dos partes.
      const surface = surfaceIn(line);
      return surface ? element.category===(surface==="piso" ? "Piso" : "Pared") :
        lineHeadings(line).includes(element.category!) || normalize(line.target)===normalize(element.label);
    });
  }
  const wall = draft.finishes.wall;
  // La pintura va sobre el estuco; solo el enchape le quita superficie.
  const tileLines = draft.selection.flatMap((line, index) => surfaceIn(line) === "enchape" ? [{ line, index }] : []);
  // Misma cuenta que hace la cotización.
  const stucco = fixed ? null : stuccoArea(areas.Paredes, tileLines.map(({ line }) => line));
  const wallHelp = !wall ? "" : stucco===null ? (tileLines.length ? "El estuco cubre los muros sin enchape." : "El estuco cubre todos los muros.") :
    stucco>0 ? `Se aplica a ${tileLines.length ? "los muros sin enchape" : "los cuatro muros"} · ${stucco.toLocaleString("es-CO")} m² brutos, sin descontar vanos.` :
    "El enchape elegido ya cubre los cuatro muros. Reduce su área o quítalo para dejar muros estucados.";
  const missing = "por confirmar, faltan medidas del ambiente";
  // Con el ambiente medido, lo que falta es que el enchape indique cuántos m² cubre.
  const wallMissing = areas.Paredes>0 ? "por confirmar, el enchape no indica sus m²" : missing;
  const wallCost = fixed ? "precio cerrado por metraje" : stucco===null ? wallMissing : stucco>0 ? "se suma por m² al cotizar" : "sin área por estucar";
  const ceilingCost = fixed ? "precio cerrado por metraje" : areas.Piso>0 ? "se suma por m² al cotizar" : missing;
  const pendingElements = elements.filter(element =>
    element.kind==="ceiling" ? !draft.finishes.ceiling :
    element.kind==="tileHeight" ? !draft.finishes.tile_height && !(wall && !tileLines.length) :
    // En Remodelación intervenir las paredes es opcional.
    element.kind==="wall" ? fixed && !wall && !tileLines.length :
    element.category ? !elementLines(element).length && !(wall && !draft.finishes.tile_height && element.category==="Pared") : false);

  const disabled =
    !visit.revision || !!visit.dirty || !!project.dirty || loading || unread;
  /** Lo de este ambiente es lo del proyecto, o el proyecto aún no tiene nada: elegir aquí es elegir para todos. */
  function together(d: Draft, part: SharedPart) {
    const choice = shared?.[part];
    return roles?.[part] === "common" && (!choice || !!d.share?.includes(part) || isEmptyPart(d, part) || partKey(d, part) === choiceKey(choice, part));
  }
  /** Lo que falta por llevar a los demás ambientes después de guardar `sent`. */
  const pendingShare = (now: Draft, sent: Draft) => now.share?.filter(part => !sent.share?.includes(part) || partKey(now, part) !== partKey(sent, part));
  /** Una zona a medio escribir no dice nada: «Piso» pasa por «Pis» al convertirse en «Piso balcón». */
  const writing = useRef<Draft | null>(null);
  /** El piso o las paredes cambiaron: a quién le corresponde el cambio. */
  function decide(old: Draft, next: Draft, renamed = false): Draft {
    let result = next;
    for (const part of sharedParts) {
      if (!roles || partKey(old, part) === partKey(next, part)) continue;
      // Con otro nombre de zona, el material queda solo aquí y el proyecto conserva el suyo: para quitarlo de todos está «Quitar».
      const left = renamed && isEmptyPart(next, part);
      const share = (result.share ?? []).filter(other => other !== part);
      // Volver a lo que ya lleva el proyecto no es una elección nueva, salvo que la anterior ya vaya en camino.
      const choice = shared?.[part], known = !!choice && !old.share?.includes(part) && partKey(next, part) === choiceKey(choice, part);
      result = {
        ...result,
        share: together(old, part) && !left && !known ? [...share, part] : share.length ? share : undefined,
        finishes: withOrigin(result.finishes, part, roles[part] === "flexible" ? "room" : left ? null : "project"),
      };
    }
    return result;
  }
  /**
   * `automatic`: completa el ambiente con lo del proyecto, no es una elección nueva.
   * `writing`: se está escribiendo una zona; se decide al terminar, en `finishZone`.
   */
  function change(patch: Partial<Draft>, kind: "choice" | "automatic" | "writing" = "choice") {
    const old = currentDraft.current;
    let next: Draft = { ...old, ...patch, finishes: { ...old.finishes, ...patch.finishes } };
    if (kind === "writing") writing.current ??= old;
    if (kind === "choice") next = decide(old, next);
    // Al guardar quedan las medidas de ahora: lo que se calculó con otras sigue pendiente de revisar.
    if (outdated && !fixed && !("review_quantities" in patch) && needsReview(old.selection, next.selection, undefined, measures)) next.review_quantities = true;
    if (outdated) next.measures = measures;
    put(next);
    mark(true);
    // El servidor rechazó un dato: al corregirlo se vuelve a intentar.
    if (paused.current.startsWith("INVALID")) {
      paused.current = "";
      setFailure(null);
    }
    if (!keep(next)) setFailure({ code: "", text: NO_SPACE });
    return next;
  }
  /** Se terminó de escribir una zona. */
  function finishZone() {
    const before = writing.current;
    if (!before) return;
    writing.current = null;
    const now = currentDraft.current, next = decide(before, now, true);
    put({ ...next });
    mark(true);
    keep(next);
    for (const part of sharedParts) {
      if (roles?.[part] !== "common" || partKey(before, part) === partKey(next, part)) continue;
      const floor = part === "piso";
      if (next.share?.includes(part)) setNotice(`${floor ? "El piso cambió" : "Las paredes cambiaron"} en todo el proyecto.`);
      else if (isEmptyPart(next, part)) setNotice(`Con ese nombre, el material queda solo en este ambiente. El resto del proyecto conserva ${floor ? "su piso" : "sus paredes"}.`);
    }
  }
  /** La línea es el piso o las paredes que este ambiente comparte con los demás. */
  const commonPart = (line: Selection) => { const part = partIn(line); return part && roles?.[part] === "common" ? part : null; };
  const isShared = (line: Selection) => { const part = partIn(line); return !!part && !!currentDraft.current.share?.includes(part); };
  const setLine = (index: number, patch: Partial<Selection>) =>
    change({ selection: draft.selection.map((line, i) => i === index ? { ...line, ...patch } : line) });
  function changeFinishes(patch: Partial<RoomFinishes>) {
    return change({ finishes: { ...draft.finishes, ...patch } });
  }
  const measuresKey = Object.values(measures).join("|");
  /** Las medidas cambiaron en otra visita y no se sabe con cuáles se calculó lo guardado. */
  const outdated = !draft.measures && draft.expected_revision > 0 && draft.source_revision !== visit.revision;
  // El piso y las paredes del proyecto llegan solos a este ambiente, y siguen a sus medidas si se corrigen.
  useEffect(() => {
    // Con el detalle abierto se está escribiendo una cantidad: lo que falta por cubrir se calcula al cerrarlo.
    if (disabled || paused.current || writing.current || detailIndex !== null) return;
    const old = currentDraft.current, known = old.measures;
    const used = settledMeasures(known, measures);
    const changed = !!known && !sameMeasures(known, used);
    const selection = changed && !fixed ? refitted(old.selection, known, used) : old.selection;
    let next: RoomContent<Selection> = selection === old.selection ? old : { ...old, selection };
    for (const part of sharedParts) {
      const choice = shared?.[part], role = roles?.[part];
      if (!role || !choice || old.share?.includes(part) || !follows(role, next, part) || partKey(next, part) === choiceKey(choice, part)) continue;
      // Un piso distinto, de cuando se elegía por ambiente, no se cambia solo: se pregunta en su fila.
      if (role === "common" && !isEmptyPart(next, part)) continue;
      const filled = withShared(next, choice, part, { measures: used, byArea: fixed, stale: outdated });
      if (filled && filled.selection.length <= MAX_LINES) next = filled;
    }
    const review = changed && !fixed && needsReview(old.selection, carried(selection, next), known, used);
    if (next !== old || (review && !old.review_quantities))
      change({ selection: next.selection, finishes: next.finishes, ...(known ? { measures: used } : {}), ...(review ? { review_quantities: true } : {}) }, "automatic");
    // No hay cantidades que dependan de ellas: basta con recordarlas.
    else if (changed) put({ ...old, measures: used });
    // Las funciones cambian en cada render; aquí están los datos de los que depende.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled, draft, shared, roles, fixed, measuresKey, visit.revision, detailIndex]);
  /** Este ambiente pasa a usar lo del proyecto, o lo hará cuando se mida. */
  function takeProjectChoice(part: SharedPart, choice: SharedChoice<Selection>) {
    const content = currentDraft.current;
    // El área de lo que era solo de aquí, quizá una franja, no dice cuánto cubre lo del proyecto.
    const own = roles?.[part] === "flexible" && originOf(content.finishes, part) !== "project";
    const filled = withShared(content, choice, part, { measures: settledMeasures(content.measures, measures), byArea: fixed, stale: outdated || own });
    change(filled || { finishes: withOrigin(content.finishes, part, "project") }, "automatic");
  }
  /** De quién es el piso o las paredes de este ambiente. */
  function sharedNote(part: SharedPart) {
    const choice = shared?.[part], role = roles?.[part];
    // La fila se llama «Muros» en Obra gris y «Paredes» en Remodelación.
    const say = part === "piso" ? { same: "El mismo", the: "el", these: "este", change: "cambiarlo", none: "Sin el piso" }
      : fixed ? { same: "Los mismos", the: "los", these: "estos", change: "cambiarlos", none: "Sin los muros" }
      : { same: "Las mismas", the: "las", these: "estas", change: "cambiarlas", none: "Sin las paredes" };
    const empty = isEmptyPart(draft, part), sharing = draft.share?.includes(part);
    if (!role || (role === "flexible" && empty && !choice)) return null;
    const name = choice ? [...choice.lines.map(line => lineName(line)), wallLabel(choice.wall)].filter(Boolean).join(" y ") : "";
    const useProject = choice && <button type="button" disabled={disabled} onClick={() => takeProjectChoice(part, choice)}>Usar {say.the} del proyecto</button>;
    if (choice && empty && !sharing && follows(role, draft, part)) return <span>En el proyecto: {name}. {areaOf(part, measures) > 0
      ? "Aquí la superficie ya tiene otros materiales." : "Faltan las medidas de este ambiente."}</span>;
    // Un enchape de una sola pared no es del proyecto, aunque el estucado que lo rodea sí lo sea.
    const own = draft.selection.some(line => {
      const surface = surfaceIn(line);
      return !!surface && !partIn(line) && (surface === "piso") === (part === "piso");
    });
    const common = [...draft.selection.filter(line => partIn(line) === part).map(line => lineName(line)), part === "paredes" ? wallLabel(wall) : ""].filter(Boolean).join(" y ");
    const mixed = own && <span>{common ? `De todo el proyecto: ${common}. Lo demás es solo de este ambiente.` : "Solo en este ambiente."}</span>;
    if (role === "common") return !choice || sharing || partKey(draft, part) === choiceKey(choice, part)
      ? mixed || <span>{say.same} en todo el proyecto.</span>
      : <span className={base.choice}><span>El resto del proyecto lleva {name}.</span>{useProject}
          <button type="button" disabled={disabled} onClick={() => change({ share: [...(draft.share ?? []), part], finishes: withOrigin(draft.finishes, part, "project") })}>Usar {say.these} en todos</button></span>;
    if (originOf(draft.finishes, part) === "project") return mixed || <span>{say.same} del proyecto. Aquí puedes {say.change}.</span>;
    // Se eligió antes de compartirse, o aquí mismo: si el proyecto cambia, este ambiente conserva lo suyo.
    const alike = !own && !!choice && !empty && partKey(draft, part) === choiceKey(choice, part);
    return <span className={base.choice}><span>{empty ? `${say.none} del proyecto.` : alike ? "Igual que en el resto del proyecto, pero elegido aparte." : "Solo en este ambiente."}</span>{useProject}</span>;
  }
  const wallButtons = () => wallOptions.map(option => <button type="button" key={option.id} aria-pressed={wall===option.id} disabled={disabled}
    onClick={()=>{
      const { share } = changeFinishes({wall: wall===option.id ? null : option.id});
      if (roles?.paredes==="common" && share?.includes("paredes")) setNotice(`${option.label}: ${wall===option.id ? "quitado de" : "elegido para"} todo el proyecto.`);
    }}>
    {wall===option.id && <Icon name="check" size={16}/>}{option.label}</button>);
  const latestChange = useRef(change);
  latestChange.current = change;
  const chooseRender = useRef((id: string | null) => { latestChange.current({ render_id: id }); }).current;
  useEffect(() => {
    onState?.({
      revision: draft.expected_revision,
      selection: draft.selection.map((line) => ({ product_id: line.product_id, sku: line.sku || productOf(line.product_id)?.sku, name: line.name, target: line.target, finish: lineFinish(line) })),
      wall: draft.finishes.wall,
      ceiling: draft.finishes.ceiling,
      photo_key: draft.photo_key,
      photo_url: photo,
      render_id: draft.render_id ?? null,
      chooseRender,
      pending: dirty || saving || uploading || disabled,
    });
    // `seen` trae el acabado de lo elegido cuando termina de consultarse el catálogo.
  }, [draft, photo, dirty, saving, uploading, disabled, seen, onState]);
  const reportProgress = useRef(onProgress);
  reportProgress.current = onProgress;
  useEffect(() => {
    if (!loading && !dirty && !unread && visit.revision) reportProgress.current?.(roomChoices(draft));
  }, [draft, loading, dirty, unread, visit.revision]);
  const unreadRef = useRef(unread);
  unreadRef.current = unread;
  async function load(replace = false) {
    setLoading(true);
    backupKey.current =
      key + ":tab:" + (sessionStorage.getItem("miranda-tab") ?? "default");
    try {
      // Un guardado o una foto de la visita anterior a este ambiente puede no haber terminado.
      await settled(key);
      await settled(projectWork);
      const result = await integrationRequest<Remote>(client, configuration);
      const server = fromServer(result.record);
      if (replace) {
        for (const k of roomBackups(key)) {
          const old = localStorage.getItem(k);
          localStorage.removeItem(k);
          try { if (old) archiveBackup(key, old); } catch {}
        }
      }
      const copied = replace ? null : adoptBackup();
      const found = copied && ownTiles(copied.draft);
      confirmed.current = copied?.confirmed ? ownTiles(copied.confirmed) : null;
      // Se guardó este ambiente, pero no se sabe si el piso o las paredes llegaron a los demás: se envía otra vez.
      const unshared = found?.share?.length ? { ...server, share: found.share } : null;
      let copy = found && !sameConfiguration(found, server) ? found : unshared;
      if (found && !copy) clearBackup(found);
      // Mientras tanto pudo llegar el piso o las paredes del proyecto: no son dos versiones.
      if (copy && copy.expected_revision < server.expected_revision) {
        // Aquí quedó sin confirmar un piso para todo el proyecto y ahora hay otro, quizá el de antes, elegido después: decide la persona.
        const mine = copy;
        const clash = mine.share?.some(part => partKey(mine, part) !== partKey(server, part));
        if (!clash) copy = rebased(copy, server) ?? copy;
      }
      confirmed.current = server;
      setShared(result.shared);
      put(copy ?? server);
      mark(!!copy);
      setUnread(false);
      attempts.current = 0;
      // La copia parte de una versión anterior: se comparan antes de tocar nada.
      const behind = !!copy && copy.expected_revision < server.expected_revision;
      paused.current = behind ? "ROOM_REVISION_CONFLICT" : "";
      setFailure(behind ? { code: paused.current, text: integrationMessages.ROOM_REVISION_CONFLICT } : null);
      setDetailIndex(null);
      setEditing(null);
      setPhoto(copy && copy.photo_key !== server.photo_key ? null : result.photo_url);
    } catch (e) {
      const copy = adoptBackup();
      if (copy) {
        confirmed.current = copy.confirmed && ownTiles(copy.confirmed);
        put(ownTiles(copy.draft));
        mark(true);
      } else setUnread(true);
      setFailure({ code: errorCode(e), text: errorText(e, "No se pudieron cargar los acabados guardados.") });
    } finally {
      setLoading(false);
    }
  }
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (visit.revision) void load();
    else setLoading(false);
  }, [visit.id, Boolean(visit.revision)]);
  async function catalogPage(published:boolean, offset:number) {
    const page = await integrationRequest<{mode?:"published"|"staging_review"; items:Product[];next_offset:number|null}>(
      client, "catalog/products?" + new URLSearchParams({
        view: "room",
        archived: "include",
        ...(published ? { source: "published" } : { space: visit.space }),
        offset: String(offset),
      }));
    if (published && page.mode !== "published") throw new Error("No se pudieron consultar los productos publicados.");
    const options = page.mode === "published"
      ? page.items.map(product => product.category === "Muros" ? { ...product, category: "Pared" } : product)
      : page.items;
    setSeen(old => ({ ...old, ...Object.fromEntries(options.map(product => [product.id, product])) }));
    return { mode: page.mode, options, next: page.next_offset!==null && page.next_offset>offset ? page.next_offset : null };
  }
  async function search() {
    const sequence=++requestNumber.current;
    setSearching(true);setSearchMessage("");setItems([]);
    try {
      let offset:number|null=0;
      do {
        const page:Awaited<ReturnType<typeof catalogPage>> = await catalogPage(publishedOnly, offset);
        if(sequence!==requestNumber.current) return;
        if (page.mode === "staging_review") setHasReviewCatalog(true);
        if (page.mode) setCatalogMode(page.mode);
        // Una eliminada solo sirve para lo que ya estaba elegido: no se ofrece.
        setItems(old => [...old, ...page.options.filter(product => !product.archived)]);
        offset=page.next;
      } while(offset!==null);
    } catch(e) {
      if(sequence===requestNumber.current) setSearchMessage(errorText(e,"No se pudo cargar el catálogo."));
    } finally {if(sequence===requestNumber.current) setSearching(false);}
  }
  useEffect(() => {
    if (visible) void search();
    return () => { requestNumber.current++; };
  }, [visible, visit.space, publishedOnly]);
  // Un producto publicado ya elegido no sale en el catálogo completo: se consulta para conocer su unidad y su precio.
  const missingPublished = visible && hasReviewCatalog && draft.selection.some(line => !line.product_id.includes(":") && !productOf(line.product_id));
  useEffect(() => {
    if (!missingPublished) return;
    let active = true;
    void (async () => {
      let offset:number|null = 0;
      while (active && offset!==null) offset = (await catalogPage(true, offset)).next;
    })().catch(() => {});  // Sin respuesta, la línea sigue diciendo que su precio se consulta al cotizar.
    return () => { active = false; };
  }, [missingPublished]);
  // El piso del proyecto puede no estar entre las referencias de este espacio: se consulta para saber su precio y su acabado.
  const elsewhere = visible && !searching && items.length ? [...new Map([...draft.selection, ...sharedParts.flatMap(part => shared?.[part]?.lines ?? [])]
    .filter(line => line.sku && line.product_id.includes(":") && !productOf(line.product_id)).map(line => [line.product_id, line.sku!]))] : [];
  useEffect(() => {
    let active = true;
    for (const [id, sku] of elsewhere) void productFor(client, { product_id: id, sku }).then(item => {
      if (active && item?.id === id) setSeen(old => ({ ...old, [id]: item as Product }));
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, elsewhere.join()]);
  async function upload(file: File) {
    if (disabled || uploading) return;
    setUploading(true);
    setNotice("");
    await track(key, sendPhoto(file));
    setUploading(false);
  }
  async function sendPhoto(file: File) {
    try {
      if (
        !["image/jpeg", "image/png"].includes(file.type) ||
        file.size > 12582912 ||
        !file.size
      )
        throw new Error("Usa JPG o PNG de hasta 12 MB.");
      const intent = await integrationRequest<{
        photo_key: string;
        upload_url: string;
      }>(client, `rooms/${visit.id}/photo-upload`, {
        mime_type: file.type,
        size_bytes: file.size,
      });
      const r = await fetch(intent.upload_url, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
        signal: AbortSignal.timeout(60000),
      });
      if (!r.ok)
        throw new Error(
          "La carga no terminó. Selecciona el archivo para reintentar.",
        );
      change({ photo_key: intent.photo_key });
      if (gone.current) {
        // Ya se está en otro ambiente: la foto se guarda igual. Si hay un guardado en curso, la recoge él.
        if (!paused.current) await saveRef.current();
        return;
      }
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
      previewUrl.current = URL.createObjectURL(file);
      setPhoto(previewUrl.current);
      setNotice("Foto del ambiente cargada.");
    } catch (e) {
      setNotice(errorText(e, "No se pudo subir la foto. Inténtalo de nuevo."));
    }
  }
  const stopped = !!failure && isFinal(failure.code) && failure.code !== "REVISION_CONFLICT";
  const status = loading ? "Cargando…" : unread ? "No cargó" : uploading ? "Subiendo la foto…" : saving ? "Guardando…"
    : disabled ? "Guardando los datos del ambiente…"
    : !dirty ? (draft.expected_revision ? "Guardado" : "Todavía sin acabados")
    : !valid ? "Falta completar un dato" : failure ? "Sin guardar todavía" : "Guardando…";
  const upToDate = !dirty && !saving && !uploading && !disabled && draft.expected_revision > 0;
  /** Cambiar de pantalla no espera al guardado automático. */
  function leave(go: () => void) {
    void saveConfiguration();
    go();
  }
  const models = byModel(results);
  const cardActions = (p: Product) => ({
    price: cardPrice(p), selected: chosen(p), reason: blockedReason(p), onAction: () => addProduct(p),
  });
  const compared = (p: Product) => compare.some(v => v.id === p.id);
  const compareLabel = (p: Product) => compared(p) ? "Quitar de comparación" : compare.length >= 2 ? "Ya comparas dos"
    : compare.length && unitFor(compare[0]) !== unitFor(p) ? "Se mide distinto: no se compara" : "Comparar";
  return (
    <section
      aria-label={`Acabados de ${roomTitle(visit)}`}
      className="form-panel"
    >
      <FormHeading id="room-materials-heading" context="Visita" detail="Materiales" title={`¿Qué vamos a elegir para ${roomTitle(visit)}?`}>
        <span className="form-status" role="status">
          <Icon name={upToDate ? "check" : failure || (dirty && !valid) ? "warning" : "clock"} size={18} />
          {status}
        </span>
      </FormHeading>
      <div className="form-block">
        {failure && <div role="alert" className="quote-issues mb-4">
          <strong>{failure.code === "ROOM_REVISION_CONFLICT" ? "Hay dos versiones de este ambiente" : unread ? "No se pudo cargar el ambiente" : "Los últimos cambios no se han guardado"}</strong>
          <p>{failure.text}</p>
          <div className="quote-flow-actions">
            {failure.code === "ROOM_REVISION_CONFLICT" ? <>
              <Button onClick={() => void keepMine()}>Dejar lo de esta pantalla</Button>
              <Button onClick={() => void load(true)}>Usar lo guardado</Button>
            </> : <Button disabled={saving || loading} onClick={retrySave}>Reintentar</Button>}
            {stopped && failure.code !== "ROOM_REVISION_CONFLICT" && !unread && draft.expected_revision > 0 &&
              <Button onClick={() => void load(true)}>Volver a lo guardado</Button>}
          </div>
        </div>}
        {notice && <p role="status" className="status-note mb-3">{notice}</p>}
        {!planned && draft.expected_revision > 0 && !!visit.revision && (outdated || draft.review_quantities) && (
          <div className="quote-issues mb-4">
            <p>Los datos del ambiente cambiaron después de elegir los acabados. Revisa las cantidades.</p>
            <div className="quote-flow-actions"><Button disabled={disabled} onClick={() => change({ source_revision: visit.revision!, review_quantities: undefined, measures })}>Las cantidades están bien</Button></div>
          </div>
        )}
        {areas.Piso > 0 && <div className="material-area">
          <Icon name="ruler" />
          <span>Piso · <strong>{areas.Piso.toLocaleString("es-CO")} m²</strong></span>
          {areas.Paredes > 0 && <span>Cuatro muros · <strong>{areas.Paredes.toLocaleString("es-CO")} m² brutos</strong></span>}
        </div>}
        <details className="material-photo"><summary><Icon name="camera" size={18}/> Foto del ambiente</summary>
        {photo && (
          <img
            src={photo}
            alt="Foto actual del ambiente"
            className="my-3 max-h-64 w-full rounded-lg object-contain"
          />
        )}
        <PhotoInput label="Subir foto del ambiente" hint="JPG o PNG de hasta 12 MB"
          disabled={disabled || uploading} onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void upload(file);
          }} />
        {draft.photo_key && (
          <button
            disabled={disabled}
            className="rounded-lg border px-3 text-sm"
            onClick={() => {
              setPhoto(null);
              change({ photo_key: null });
            }}
          >
            Quitar la foto
          </button>
        )}
        </details>
        {hasReviewCatalog && <div className="mt-4 border-b border-slate-200 pb-3">
          <div role="group" aria-label="Disponibilidad de materiales" className="material-types">
            <button type="button" aria-pressed={publishedOnly} onClick={() => switchCatalog(true)}>
              Productos publicados
            </button>
            <button type="button" aria-pressed={!publishedOnly} onClick={() => switchCatalog(false)}>
              Catálogo completo
            </button>
          </div>
          <p role="status" className="text-sm text-slate-600">
            {publishedOnly
              ? "Se muestran todos los ambientes. El precio depende de la ciudad y la fecha de ejecución."
              : "Se muestran las referencias de este ambiente. El precio depende de la ciudad y la fecha de ejecución."}
          </p>
        </div>}
        <section className={base.panel} aria-labelledby="room-elements-heading">
          <div className={base.header}>
            <h3 id="room-elements-heading">Acabados base <small>{projectTypeLabel(project.projectType)}</small></h3>
            <p><Icon name="ruler" size={18} />{fixed ? "Precio por metraje del apartamento" : "Precio por m² o por unidad"}</p>
          </div>
          <ul>
            {elements.map(element => {
              if (element.kind==="ceiling") {
                return <BaseFinishRow key={element.id} element={element} detail={!fixed &&
                  <span>Se cobra por m² de piso{areas.Piso>0 ? ` ·\u00a0${areas.Piso.toLocaleString("es-CO")}\u00a0m²` : ". Faltan las medidas del ambiente"}.</span>}>
                  {ceilingOptions.map(option => {
                    const selected = draft.finishes.ceiling === option.id;
                    return <button type="button" key={option.id} disabled={disabled} aria-pressed={selected}
                      onClick={() => changeFinishes({ ceiling: selected ? null : option.id })}>
                      {selected && <Icon name="check" size={16} />}{option.label}
                    </button>;
                  })}
                </BaseFinishRow>;
              }
              if (element.kind==="tileHeight") {
                return <BaseFinishRow key={element.id} element={element} field="tile-height" detail={!tileHeightValid
                  ? <span id="tile-height-error" className="form-error">Usa una altura mayor que cero con hasta 3 decimales.</span>
                  : <span id="tile-height-help">{tileArea ? `Cuatro muros hasta esa altura · ${Number(tileArea).toLocaleString("es-CO")} m² brutos, sin descontar vanos.` : "Con ancho y largo del ambiente se calcula el área bruta a enchapar."}</span>}>
                  <div className={`form-field ${base.field}`}><span className="form-affix"><DecimalInput id="tile-height" disabled={disabled}
                    aria-invalid={!tileHeightValid} aria-describedby={!tileHeightValid ? "tile-height-error" : "tile-height-help"} value={draft.finishes.tile_height ?? ""}
                    onChange={value=>changeFinishes({tile_height: value || null})}/><span aria-hidden>m</span></span></div>
                </BaseFinishRow>;
              }
              const isWall = element.kind === "wall";
              const lines = isWall ? (element.category ? tileLines : []) : elementLines(element);
              const available = !!element.category && items.some(p =>
                categoryOptions([p.category || ""]).includes(element.category!) && (!isWall || !/pintura/i.test(p.name)));
              // «Baldosa de enchape» se acorta en los botones: con el nombre entero apretaría el producto elegido.
              const name = isWall ? "enchape" : element.label.toLowerCase().replace(/ de .*/, "");
              const choose = available && <button type="button" disabled={disabled} onClick={() => openPicker(element)}
                className={lines.length ? undefined : "brand-primary"}
                aria-label={!lines.length ? undefined : isWall ? "Añadir otro enchape" : `Añadir otro elemento de ${name}`}>
                {lines.length ? <><Icon name="plus" size={18} />Añadir otro</> : <>Elegir {name}<Icon name="arrow" size={18} /></>}
              </button>;
              const changeButton = (index: number) => <button type="button" disabled={disabled}
                aria-label={lines.length > 1 ? `Cambiar ${name}: ${lineName(draft.selection[index])}` : undefined}
                onClick={() => editLine(index, false)}>
                <Icon name="swap" size={18} className={base.swap} />Cambiar{lines.length === 1 ? ` ${name}` : ""}
              </button>;
              const tileNames = isWall && lines.map(({ line }) => lineName(line)).join("; ");
              const detail = isWall ? <>
                {tileNames && <span>Enchape: {tileNames}</span>}
                {wallHelp && <span>{wallHelp}{fixed ? "" : stucco===null ? ` Su valor queda ${wallMissing}.` : stucco>0 ? " Se suma por m² al cotizar." : ""}</span>}
                {sharedNote("paredes")}
              </> : <>
                {lines.length ? lines.map(({line, index}) => <span key={index} className={base.reference}>
                  {lineName(line)}{lines.length > 1 && changeButton(index)}
                </span>) : !available && <span>{element.category && searching ? "Consultando catálogo…" : "Sin referencias para este ambiente"}</span>}
                {element.id === "piso" && sharedNote("piso")}
              </>;
              return <BaseFinishRow key={element.id} element={element} detail={detail}>
                {isWall && wallButtons()}
                {lines.length === 1 && changeButton(lines[0].index)}
                {choose}
              </BaseFinishRow>;
            })}
          </ul>
          {space && !["Sala","Zona de Labores"].includes(space) && !fixed &&
            <p className={base.note}>Los demás elementos de {space.toLowerCase()} se eligen por categoría del catálogo.</p>}
        </section>
        <div role="group" className="material-types" aria-label="Categoría de materiales">
          {categories.length>0 && <button type="button" aria-pressed={browse && !category} onClick={()=>{chooseCategory("");showPicker();}}>Todos</button>}
          {categories.map(name=><button type="button" key={name} aria-pressed={category===name}
            onClick={()=>{chooseCategory(name);showPicker();}}>{name}{name==="Piso" && areas.Piso>0 ? ` · ${areas.Piso.toLocaleString("es-CO")} m²` : ""}</button>)}
        </div>
        {draft.selection.length > 0 && <section className="selected-materials" aria-labelledby="selected-materials-title">
          <h3 id="selected-materials-title">Materiales elegidos <span>{draft.selection.length}</span></h3>
          {draft.selection.map((s, i) => {
            const product = productOf(s.product_id);
            const lookup = visible && (product
              ? hasReviewCatalog && !s.product_id.includes(":") && !product.images?.some(image => image.url)
              : !searching);
            const close = () => { finishZone(); setDetailIndex(null); };
            return <SelectedMaterialCard key={`${s.product_id}:${i}`} index={i}
              client={client} line={s} product={product} lookup={lookup} title={lineTitle(s)}
              quantity={covered(s) ? "Incluido por metraje" : quantityLabel(s)} cost={lineCost(s)}
              incomplete={isIncomplete(draft.selection, i)} open={visible && detailIndex === i}
              onOpen={() => setDetailIndex(i)} onClose={close}
              actions={<>
                <button type="button" disabled={disabled} className="material-remove" onClick={() => {
                  close();
                  setEditing(null);
                  change({ selection: draft.selection.filter((_, j) => j !== i) });
                  if (commonPart(s)) setNotice(isShared(s) ? `${lineName(s)}: quitado de todo el proyecto.`
                    : `${lineName(s)}: quitado de este ambiente. El resto del proyecto conserva ${partIn(s) === "piso" ? "su piso" : "sus paredes"}.`);
                  if (draft.selection.length > 1) focusLine(Math.min(i, draft.selection.length - 2));
                  else showPicker();
                }}>
                  <Icon name="trash" size={18} />Quitar
                </button>
                <Button type="button" aria-label="Cambiar referencia" disabled={disabled} onClick={() => editLine(i, false)}>
                  <Icon name="swap" size={18} /><span>Cambiar<span className="material-action-extra"> referencia</span></span>
                </Button>
                <Button type="button" variant="primary" onClick={close}>Listo</Button>
              </>}>
            <fieldset disabled={disabled} className="material-edit">
              <legend className="sr-only">{s.sku} · {lineName(s)}</legend>
              {!fixed && s.unit === "m2" && <div className="col-span-full text-sm">
                <p>{commonPart(s) ? "La referencia es la misma en todo el proyecto. El área es la de este ambiente: usa sus medidas o ajústala."
                  : "Usa las medidas del ambiente o ajusta la cantidad para un revestimiento parcial."}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(["Piso", "Paredes"] as const).map(surface => {
                    const amount = remainingArea(surface, i);
                    // Una zona particular de esa superficie sigue siendo de este ambiente: solo cambia su área.
                    const kind = surfaceIn(s);
                    const own = !!roles && !!s.target.trim() && !partIn(s) && !!kind && (kind === "piso") === (surface === "Piso");
                    return <button key={surface} type="button" disabled={!amount}
                      className="rounded border px-3 py-2 disabled:opacity-50"
                      onClick={() => {
                        change({ selection: draft.selection.map((line, j) => j === i ? { ...line, target: own ? line.target : surface, quantity: amount } : line) }, "writing");
                        finishZone();
                      }}>
                      {surface} · {amount ? Number(amount).toLocaleString("es-CO") + " m² disponibles" :
                        areas[surface] ? "sin área disponible" : "faltan medidas"}
                    </button>;
                  })}
                </div>
                <p className="mt-2 text-xs text-slate-600">Piso = ancho × largo. Paredes = perímetro × altura de los cuatro muros, antes de descontar puertas y ventanas.</p>
                {Number(s.quantity) > 0 && <Button type="button" className="mt-2" onClick={() => editLine(i, true)}>Dividir superficie</Button>}
              </div>}
              {!covered(s) && <label className="form-field">
                Cantidad
                <DecimalInput
                  aria-label="Cantidad"
                  aria-invalid={!validQuantity(s)}
                  aria-describedby={!validQuantity(s) ? `quantity-${i}` : undefined}
                  value={s.quantity}
                  onChange={quantity => setLine(i, { quantity })}
                />
                {!validQuantity(s) && (
                  <span id={`quantity-${i}`} className="form-error">
                    {s.unit === "unit"
                      ? "Usa unidades enteras mayores que cero."
                      : "Usa una cantidad mayor que cero con hasta 3 decimales."}
                  </span>
                )}
              </label>}
              {!covered(s) && <label className="form-field">
                Unidad
                <select
                  disabled={productOf(s.product_id)?.unit === s.unit}
                  value={s.unit}
                  onChange={(e) => setLine(i, { unit: e.target.value as Selection["unit"] })}
                >
                  <option value="unit">Unidad</option>
                  <option value="m2">m²</option>
                  <option value="ml">ml</option>
                </select>
              </label>}
              <label className="form-field material-zone">
                Zona de aplicación
                <input
                  aria-label="Zona de aplicación"
                  maxLength={80}
                  placeholder="Ej. piso, mesón"
                  value={s.target}
                  aria-invalid={!s.target.trim() || repeated(i)}
                  aria-describedby={!s.target.trim() || repeated(i) ? `zone-${i}` : undefined}
                  onChange={(e) => change({ selection: draft.selection.map((line, j) => j === i ? { ...line, target: e.target.value } : line) }, "writing")}
                  onBlur={finishZone}
                />
                {(!s.target.trim() || repeated(i)) && <span id={`zone-${i}`} className="form-error">
                  {repeated(i) ? "Este producto ya está en esa zona. Cambia la zona o suma la cantidad en una sola línea." : "Escribe dónde va, por ejemplo piso o mesón."}</span>}
              </label>
              <p role="status" className="material-edit-status">{status}</p>
            </fieldset>
            </SelectedMaterialCard>;
          })}
        </section>}
        <section id="material-picker" tabIndex={-1} className="material-picker" aria-label="Productos para elegir">
          {original && <div className="material-context"><strong>{operationType==="split"?"Repartir":"Sustituir"} · {lineName(original)}</strong>
            <button onClick={()=>{setEditing(null);setCompare([]);}}>Cancelar</button></div>}
          {category==="Pared" && !original && <div className="material-context">
            <div role="group" aria-label="Muros sin enchape">{wallButtons()}</div>
            <p className="text-sm">{wallHelp || "Para muros sin enchape. También puedes combinarlo con un enchape parcial."}</p>
          </div>}
          {surface && !original && <div className="material-context"><label className="form-field">Cobertura <select value={scope} onChange={e=>{setScope(e.target.value);setCustom("");}}>
            <option value="Completo">{surface==="Piso"?"Todo el piso":"Cuatro muros"} · {Number(capacity || 0).toLocaleString("es-CO")} m² disponibles</option>
            {surface==="Paredes" && <option>Una pared</option>}
            {surface==="Paredes" && tileArea && <option value="Enchape">Hasta la altura del enchape ({Number(draft.finishes.tile_height).toLocaleString("es-CO")} m) · {Number(tileArea).toLocaleString("es-CO")} m² brutos</option>}<option value="Parte">{surface==="Piso"?"Parte del piso":"Franja o área personalizada"}</option></select></label>
            {scope==="Una pared" && <div className="material-types">{[...new Set([width,length])].filter(n=>n>0 && height>0).map(n=><button key={n} onClick={()=>setCustom(String(Number((n*height).toFixed(3))))}>{n.toLocaleString("es-CO")} × {height.toLocaleString("es-CO")} m</button>)}</div>}
          </div>}
          {((surface && !original && scope!=="Completo") || (original && operationType==="split")) && <label className="form-field material-quantity">
            {original ? `Área para la segunda referencia (de ${Number(original.quantity).toLocaleString("es-CO")} m²)` : "Área a revestir (m²)"}
            <DecimalInput value={custom}
              aria-invalid={!!custom && !splitOK} aria-describedby={custom && !splitOK ? "area-error" : undefined} onChange={setCustom}/></label>}
          {category==="Piso" && <fieldset className="material-context">
            <legend className="form-caption">1. Tipo de piso · 2. Referencia</legend>
            <div role="group" aria-label="Tipo de piso" className="material-types">
              {floorTypes.map(type => {
                const count = floorItems.filter(p=>floorTypeOf(p.material)===type.id).length;
                return <button type="button" key={type.id} aria-pressed={floorFilter===type.id} disabled={!count}
                  onClick={()=>setFloorFilter(type.id)}>{type.label} · {count ? `${count} ${count===1?"referencia":"referencias"}` : "sin referencias"}</button>;
              })}
              {floorItems.some(p=>!floorTypeOf(p.material)) && <button type="button" aria-pressed={floorFilter==="otros"} onClick={()=>setFloorFilter("otros")}>
                Otros pisos del catálogo · {floorItems.filter(p=>!floorTypeOf(p.material)).length}</button>}
            </div>
            {floorStep ? <p className="text-sm">Elige primero el tipo de piso para ver sus referencias. {fixed ? "El precio depende del tipo y del metraje del apartamento." : "El precio sale de la referencia elegida."}</p> :
              <p className="text-sm">{fixed ? "El precio del piso se cierra por metraje del apartamento." : "El precio corresponde a la referencia elegida, según ciudad y fecha de ejecución."}</p>}
            {!floorItems.some(p=>floorTypeOf(p.material)==="gran_formato") && <p className="text-xs text-slate-600">Gran formato: el catálogo aún no clasifica referencias con ese tipo.</p>}
          </fieldset>}
          {surface && !original && !capacity && <p className="text-sm">{areas[surface] ? "El área medida ya está asignada. Puedes cambiar la referencia o dividir la superficie." : "Introduce las medidas del ambiente o elige un área personalizada."}</p>}
          {original && operationType==="split" && custom && !splitOK && <p role="alert" id="area-error" className="form-error">El área debe ser mayor que cero y menor que la cantidad de la referencia original.</p>}
          <form className="material-search" onSubmit={e=>{e.preventDefault();setBrowse(true);setTerm(query);}}>
            <SearchField label="Buscar productos" value={query} placeholder="Nombre, acabado o código"
              onChange={e => setQuery(e.target.value)} maxLength={120} />
            <Button type="submit" className="form-search-action">Buscar referencias</Button>
          </form>
          {searchMessage && <p role="alert">{searchMessage} <button className="quote-link" onClick={()=>void search()}>Reintentar</button></p>}
          {searching && <p role="status">Consultando catálogo…</p>}
          {browse && !floorStep && !searching && !searchMessage && !results.length && <p role="status">No hay referencias para esta selección.</p>}
          {compare.length>0 && <section className="material-compare"><h3>Comparación{fixed ? "" : ` · ${shownDecimal(comparedQuantity(compare[0])) || "—"} ${unitShort(unitFor(compare[0]))}`}</h3>
            <div>{compare.map(p=><article key={p.id}>{p.images?.[0]?.url && <img src={p.images[0].url} alt={p.name}/>}
            <strong>{p.name}</strong><p>{[p.dimensions,finishName(p)].filter(Boolean).join(" · ")}</p><b>{estimate(p)}</b>
            <button disabled={chosen(p) || !!blockedReason(p)} onClick={()=>addProduct(p)}>{chosen(p) ? "Ya está en el ambiente" : blockedReason(p) || "Elegir acabado"}</button>
            <button onClick={()=>setCompare(old=>old.filter(v=>v.id!==p.id))}>Quitar de comparación</button></article>)}</div></section>}
          {browse && !floorStep && <div className="catalog-grid">{models.map(options=><ModelCard key={options[0].id} options={options} catalogMode={catalogMode}
            action={productAction(options[0])}
            stateOf={cardActions}>
            {p=><button aria-pressed={compared(p)} disabled={!compared(p) && compareLabel(p)!=="Comparar"}
              onClick={()=>setCompare(old=>compared(p)?old.filter(v=>v.id!==p.id):[...old,p])}>{compareLabel(p)}</button>}
          </ModelCard>)}</div>}
        </section>
      </div>
      <section className="room-summary form-block" aria-labelledby="room-summary-heading">
        <h3 id="room-summary-heading" className="form-subtitle"><Icon name="file" /> Resumen de {roomTitle(visit)}</h3>
        <dl>
          {project.projectType && <div><dt>Tipo de proyecto</dt><dd>{projectTypeLabel(project.projectType)}</dd></div>}
          {wall && <div><dt>Paredes</dt><dd>{wallLabel(wall)} · {wallCost}</dd></div>}
          {elements.some(e=>e.kind==="ceiling") && <div><dt>Cielo raso</dt><dd>{ceilingLabel(draft.finishes.ceiling) || "Sin definir"}{draft.finishes.ceiling && draft.finishes.ceiling!=="sin_intervencion" ? ` · ${ceilingCost}` : ""}</dd></div>}
          {elements.some(e=>e.kind==="tileHeight") && <div><dt>Altura del enchape</dt><dd>{draft.finishes.tile_height ? `${shownDecimal(draft.finishes.tile_height)} m` : "Sin definir"}</dd></div>}
          {draft.finishes.floor_type && <div><dt>Tipo de piso</dt><dd>{floorTypes.find(t=>t.id===draft.finishes.floor_type)?.label}</dd></div>}
        </dl>
        {draft.selection.length ? <ul>{draft.selection.map((line,i) => <li key={i}>
          <strong>{line.target || "Zona pendiente"}</strong> · {lineName(line)}{!covered(line) && ` · ${quantityLabel(line)}`}
          <small> · {lineCost(line)}</small>
        </li>)}</ul> : <p className="text-sm">Todavía no hay materiales elegidos.</p>}
        {!fixed && pendingElements.length>0 && <p className="form-help">Sin elegir, son opcionales: {pendingElements.map(e=>e.label.toLowerCase()).join(", ")}.</p>}
      </section>
      <footer className="form-footer material-actions">
        <p role="status"><Icon name={progress.state==="ready" ? "check" : "clock"} size={18}/>{dirty && !valid ? "Completa el dato marcado para que se guarde." : progress.label}</p>
        <div>
          {next && <Button onClick={() => leave(onQuote)}>Ver la cotización</Button>}
          <Button variant="primary" onClick={() => leave(next?.go ?? onQuote)}>
            {next ? `Seguir con ${next.label}` : "Ver la cotización"} <Icon name="arrow" size={16}/>
          </Button>
        </div>
      </footer>
    </section>
  );
}
