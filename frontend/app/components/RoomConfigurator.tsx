"use client";
import { useEffect, useState, useRef } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { categoryOptions, roomSelection } from "../../../backend/src/catalog-taxonomy";
import { ceilingLabel, ceilingOptions, emptyFinishes, floorTypeOf, floorTypes, normalizeFinishes, projectTypeLabel, roomElements, wallLabel, wallOptions, type RoomElement, type RoomFinishes } from "../../../backend/src/project-scope";
import { isFloorTarget, isWallTarget, lineAmount, stuccoArea, surfaceOf } from "../../../backend/src/general-prices";
import { roomAreas } from "../lib/room-areas";
import { cop, rateFor, ratePrice, ratesOf, unitShort } from "../lib/rates";
import { FormHeading, PhotoInput, SearchField } from "./FormUI";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { roomTitle, type Project, type Visit } from "../lib/types";
import { ProductCard, type ProductCardData } from "./ProductCard";
import { integrationRequest } from "../lib/integration";
type Selection = {
  product_id: string;
  quantity: string;
  unit: "unit" | "m2" | "ml";
  target: string;
  sku?: string;
  name?: string;
};
type Draft = {
  expected_revision: number;
  source_revision: number;
  selection: Selection[];
  photo_key: string | null;
  finishes: RoomFinishes;
};
type Product = ProductCardData & {
  id: string;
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
    snapshot: { selection: Selection[]; photo_key: string | null; finishes?: Partial<RoomFinishes> };
  };
  photo_url: string | null;
};
/** Lo guardado en el servidor, que es lo único que puede usar el render. */
export type RoomState = {
  /** 0 si aún no hay configuración guardada. */
  revision: number;
  selection: { product_id: string; name?: string; target: string }[];
  wall: RoomFinishes["wall"];
  ceiling: RoomFinishes["ceiling"];
  photo_key: string | null;
  photo_url: string | null;
  /** Hay cambios sin guardar o la configuración se está cargando. */
  pending: boolean;
};
export function RoomConfigurator({
  client,
  userId,
  project,
  visit,
  visible,
  onQuote,
  onState,
  onSaved,
}: {
  client: SupabaseClient;
  userId: string;
  project: Project;
  visit: Visit;
  visible: boolean;
  onQuote?: () => void;
  onState?: (state: RoomState) => void;
  /** El servidor confirmó un guardado, incluso si el ambiente ya se cerró. */
  onSaved?: () => void;
}) {
  const previewUrl = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    },
    [],
  );
  const key = `miranda-room:${userId}:${visit.id}`;
  const backupKey = useRef(key);
  function readBackup() {
    const keys = Object.keys(localStorage).filter(
      (k) => k === key || k.startsWith(key + ":tab:"),
    );
    const candidates = keys.flatMap((k) => {
      try {
        return [JSON.parse(localStorage.getItem(k)!)];
      } catch {
        return [];
      }
    });
    return (
      candidates.sort((a, b) => (b._savedAt ?? 0) - (a._savedAt ?? 0))[0] ??
      null
    );
  }
  function sameConfiguration(a: Draft, b: Draft) {
    return (
      JSON.stringify(a.selection) === JSON.stringify(b.selection) &&
      a.photo_key === b.photo_key &&
      JSON.stringify(normalizeFinishes(a.finishes)) === JSON.stringify(normalizeFinishes(b.finishes))
    );
  }
  function clearBackup(sent: Draft) {
    for (const k of Object.keys(localStorage).filter(
      (k) => k === key || k.startsWith(key + ":tab:"),
    )) {
      try {
        if (sameConfiguration(JSON.parse(localStorage.getItem(k)!), sent))
          localStorage.removeItem(k);
      } catch {}
    }
  }
  const [draft, setDraft] = useState<Draft>({
    expected_revision: 0,
    source_revision: visit.revision ?? 0,
    selection: [],
    photo_key: null,
    finishes: emptyFinishes(),
  });
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Cargando configuración…");
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty || busy) e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty, busy]);
  const currentDraft = useRef(draft);
  currentDraft.current = draft;
  const paused = useRef(false);
  const attempts = useRef(0);
  const operation = useRef(false);
  const tileHeightValid = !draft.finishes.tile_height || (/^\d{1,2}(\.\d{1,3})?$/.test(draft.finishes.tile_height) && Number(draft.finishes.tile_height) > 0);
  const valid = tileHeightValid && draft.selection.every(
    (s) => validQuantity(s) && !!s.target.trim(),
  );
  // Obra gris: el precio se cierra por metraje del apartamento, así que solo se eligen
  // referencias y acabados, sin medidas ni cantidades por espacio.
  const fixed = project.projectType === "obra_gris";
  const width = Number(visit.width), length = Number(visit.length), height = Number(visit.wallHeight);
  const areas = roomAreas(visit);
  type Surface = keyof typeof areas;
  function remainingArea(surface: Surface, exceptId: string) {
    const used = draft.selection.filter(line => line.product_id !== exceptId && line.unit === "m2" &&
      (surface === "Piso" ? isFloorTarget : isWallTarget)(line.target))
      .reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);
    const remaining = Number((areas[surface] - used).toFixed(3));
    return remaining > 0 && remaining < 1000000 ? String(remaining) : "";
  }
  const [category,setCategory] = useState("");
  const [browse,setBrowse] = useState(false);
  const [scope,setScope] = useState("Completo");
  const [custom,setCustom] = useState("");
  const [expanded,setExpanded] = useState("");
  const [editing,setEditing] = useState("");
  const [operationType,setOperationType] = useState<"replace"|"split">("replace");
  const [compare,setCompare] = useState<Product[]>([]);
  const original = draft.selection.find(line=>line.product_id===editing);
  const surface = fixed ? null : category==="Pared" ? "Paredes" : category==="Piso" ? "Piso" : null;
  const capacity = surface ? remainingArea(surface,"") : "";
  const tileHeight = Number(draft.finishes.tile_height);
  // Misma superficie bruta de los cuatro muros, limitada a la altura del enchape.
  const tileArea = width>0 && length>0 && tileHeight>0 ? String(Number((2*(width+length)*Math.min(tileHeight, height>0 ? height : tileHeight)).toFixed(3))) : "";
  const measuredQuantity = scope==="Completo" ? capacity : scope==="Enchape" ? tileArea : custom;
  const proposedQuantity = original && operationType==="replace" ? original.quantity : original || surface ? measuredQuantity : "1";
  const splitOK = !original || operationType!=="split" || (Number(custom)>0 && Number(custom)<Number(original.quantity));
  const [floorFilter,setFloorFilter] = useState("");
  function chooseCategory(name:string, search = "") {
    setCategory(name);setBrowse(true);setScope("Completo");setCustom("");setCompare([]);setQuery(search);setTerm(search);setEditing("");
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
    chooseCategory(element.category!, element.match ? "pintura" : "");
    showPicker();
  }
  function editLine(line:Selection, split:boolean) {
    const name = isWallTarget(line.target) ? "Pared" : isFloorTarget(line.target) ? "Piso" :
      categoryOptions([productOf(line.product_id)?.category || ""])[0] || "";
    chooseCategory(name);setEditing(line.product_id);setOperationType(split?"split":"replace");
    // Al sustituir o repartir un piso se parte del mismo tipo que la referencia original.
    if(name==="Piso") setFloorFilter(floorTypeOf(productOf(line.product_id)?.material) || draft.finishes.floor_type || "otros");
    if(split) setScope("Parte");
    showPicker();
  }
  function unitFor(product:Product):Selection["unit"] {
    return product.unit ?? (/piso|pared|enchape/i.test(product.category ?? "") ? "m2" : "unit");
  }
  function allowed(product:Product) {
    if(disabled || !splitOK || (draft.selection.length>=20 && (!original || operationType==="split"))) return false;
    if(fixed) return true;
    // Repartir exige la misma unidad; al sustituir por otra, la cantidad se vuelve a calcular o a pedir.
    if(original && operationType==="split") return original.unit===unitFor(product) && validQuantity({...original,quantity:custom});
    return !(surface && unitFor(product)==="m2" && !original) || (validQuantity({unit:"m2",quantity:measuredQuantity} as Selection) &&
      (!areas[surface!] || Number(measuredQuantity)<=Number(capacity)));
  }
  function addProduct(product:Product) {
    if(!allowed(product) || draft.selection.some(line=>line.product_id===product.id)) return;
    const headings = categoryOptions([product.category || ""]);
    const target = original?.target || surface || category || (headings.length===1 ? (headings[0]==="Pared"?"Paredes":headings[0]) : "");
    // En Obra gris, un piso, enchape o pintura solo registra la referencia (1 ud.): su importe sale del metraje.
    const included = fixed && !!surfaceOf(product.category ?? "",{name:product.name,target});
    const unit = included ? "unit" : unitFor(product);
    const quantity = included ? "1" : original && original.unit===unit ? (operationType==="split"?custom:original.quantity) : surface && unit==="m2" ? measuredQuantity :
      unit==="m2" ? (target==="Piso" || target==="Paredes" ? remainingArea(target,product.id) : "") : "1";
    const line = {product_id:product.id,sku:product.sku,name:product.name,target,unit,quantity};
    let selection = [...draft.selection,line];
    if(original) {
      selection = draft.selection.map(row=>row.product_id!==editing ? row : fixed || operationType==="replace" ? line :
        {...row,quantity:String(Number((Number(original.quantity)-Number(custom)).toFixed(3)))});
      if(!fixed && operationType==="split") selection.push(line);
    }
    // Una referencia de piso y pared usada en muros no cambia el tipo de piso.
    const floor = target==="Piso";
    change({selection, ...(floor ? {finishes:{...draft.finishes, floor_type: floorTypeOf(product.material) || null}} : {})});
    setEditing("");setCompare([]);setExpanded(product.id);
    requestAnimationFrame(()=>document.getElementById(`selection-${product.id}`)?.focus());
  }
  const inArea = "Incluido en el precio por metraje";
  /** Precio de una referencia en la ciudad y fecha del proyecto: por unidad o, con cantidad, el importe. */
  function priceText(product:Product, quantity?:string) {
    if(!project.city || !project.executionDate) return `Precio pendiente · falta la ${project.city ? "fecha de ejecución" : "ciudad"}`;
    const rate=rateFor(ratesOf(product),project.city,project.executionDate);
    if(!rate || rate.unit!==unitFor(product)) return `Sin tarifa para ${project.city} en la fecha de ejecución`;
    if(quantity!==undefined && !validQuantity({unit:rate.unit,quantity} as Selection)) return "Importe pendiente · falta cantidad";
    return (quantity===undefined ? ratePrice(rate) : cop(/^\d+$/.test(rate.amount_cop) ? String(lineAmount(BigInt(rate.amount_cop),quantity)) : Number(rate.amount_cop)*Number(quantity))) + (rate.test ? " · precio de prueba" : "");
  }
  function surfaceIn(line:Pick<Selection,"product_id"|"target"|"name">) {
    const known=productOf(line.product_id)?.category;
    return surfaceOf(known ?? (isWallTarget(line.target) ? "Pared" : isFloorTarget(line.target) ? "Piso" : line.target),line);
  }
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
  const quantityText = (line:Selection) => covered(line) ? "" : ` · ${line.quantity || "—"} ${unitShort(line.unit)}`;
  function lineCost(line:Selection) {
    const product=productOf(line.product_id);
    if(!product) return "Su precio se consulta al cotizar";
    if(covered(line)) return inArea;
    return product.unit && line.unit!==product.unit ? "Revisa la unidad: no coincide con la de su tarifa" : priceText(product,line.quantity);
  }
  async function saveConfiguration() {
    if (disabled || busy || operation.current || !dirty || !valid) return;
    operation.current = true;
    setBusy(true);
    const sent = structuredClone(draft);
    try {
      localStorage.setItem(
        backupKey.current,
        JSON.stringify({ ...sent, _savedAt: Date.now() }),
      );
      const r = await integrationRequest<{
        record: NonNullable<Remote["record"]>;
        photo_url: string | null;
      }>(client, `rooms/${visit.id}/configuration`, {
        ...sent,
        source_revision: visit.revision,
        expected_project_revision: project.revision,
      });
      const unchanged =
        JSON.stringify(currentDraft.current) === JSON.stringify(sent);
      setDraft(
        unchanged
          ? {
              expected_revision: r.record.revision,
              source_revision: r.record.source_revision,
              ...r.record.snapshot,
              finishes: normalizeFinishes(r.record.snapshot.finishes),
            }
          : {
              ...currentDraft.current,
              expected_revision: r.record.revision,
              source_revision: r.record.source_revision,
            },
      );
      setDirty(!unchanged);
      if (unchanged) {
        clearBackup(sent);
        setPhoto(r.photo_url);
      }
      onSaved?.();
      attempts.current = 0;
      paused.current = false;
      setMessage(
        unchanged
          ? "Configuración confirmada en servidor mediante guardado automático."
          : "Cambios recientes pendientes de sincronizar.",
      );
    } catch (e) {
      const text = e instanceof Error ? e.message : "No se pudo guardar.";
      paused.current =
        /configuración cambió|Revisa productos|sesión|espera habilitación/i.test(
          text,
        );
      attempts.current = Math.min(attempts.current + 1, 4);
      setMessage(text + " El borrador local se conserva.");
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }
  const saveRef = useRef(saveConfiguration);
  saveRef.current = saveConfiguration;
  useEffect(() => {
    if (disabled || busy || !dirty || !valid || paused.current) return;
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
    busy,
    loading,
    visit.revision,
    project.revision,
    visit.dirty,
    project.dirty,
  ]);
  useEffect(() => {
    const online = () => {
      if (!paused.current) void saveRef.current();
    };
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("online", online);
      if (!paused.current) void saveRef.current();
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
  function lineHeadings(line: Selection) {
    const product = productOf(line.product_id);
    if (product) return categoryOptions([product.category || ""]);
    return isFloorTarget(line.target) ? ["Piso"] : isWallTarget(line.target) ? ["Pared"] : [line.target.trim()];
  }
  function elementLines(element: RoomElement) {
    if (!element.category) return [];
    return draft.selection.filter(line => {
      const inCategory = lineHeadings(line).includes(element.category!) || normalize(line.target)===normalize(element.label);
      if (!inCategory) return false;
      const painted = /pintura/i.test(line.name ?? "");
      return element.match ? painted : !(elements.some(e => e.match && e.category===element.category) && painted);
    });
  }
  const wall = draft.finishes.wall;
  // La pintura va sobre el estuco; solo el enchape le quita superficie.
  const tileLines = draft.selection.filter(line => surfaceIn(line)==="enchape");
  // Misma cuenta que hace la cotización.
  const stucco = fixed ? null : stuccoArea(areas.Paredes, tileLines);
  const wallHelp = !wall ? "" : stucco===null ? (tileLines.length ? "Se aplica a los muros sin enchape." : "Se aplica a todos los muros.") :
    stucco>0 ? `Se aplica a ${tileLines.length ? "los muros sin enchape" : "los cuatro muros"} · ${stucco.toLocaleString("es-CO")} m² brutos, sin descontar vanos.` :
    "El enchape elegido ya cubre los cuatro muros. Reduce su área o quítalo para dejar muros estucados.";
  const missing = "por confirmar, faltan medidas del ambiente";
  // Con el ambiente medido, lo que falta es que el enchape indique cuántos m² cubre.
  const wallMissing = areas.Paredes>0 ? "por confirmar, el enchape no indica sus m²" : missing;
  const wallCost = fixed ? "precio cerrado por metraje" : stucco===null ? wallMissing : stucco>0 ? "se suma por m² al cotizar" : "sin área por estucar";
  const ceilingCost = fixed ? "precio cerrado por metraje" : areas.Piso>0 ? "se suma por m² al cotizar" : missing;
  const offers = (element: RoomElement) => !!element.category && items.some(p=>
    categoryOptions([p.category || ""]).includes(element.category!) && (!element.match || element.match.test(p.name)));
  const pendingElements = elements.filter(element =>
    // El catálogo aún no trae pinturas: no puede quedar pendiente algo que no se puede elegir.
    element.match && items.length && !offers(element) ? false :
    element.kind==="ceiling" ? !draft.finishes.ceiling :
    element.kind==="tileHeight" ? !draft.finishes.tile_height && !(wall && !tileLines.length) :
    // En Remodelación intervenir las paredes es opcional.
    element.kind==="wall" ? fixed && !wall && !tileLines.length :
    element.category ? !elementLines(element).length && !(wall && !draft.finishes.tile_height && element.category==="Pared" && !element.match) : false);

  const disabled =
    !visit.revision || !!visit.dirty || !!project.dirty || loading;
  // Cualquier cambio deja la selección pendiente de volver a confirmar en el resumen.
  function change(patch: Partial<Draft>) {
    setDirty(true);
    setDraft((d) => ({ ...d, ...patch, finishes: { ...d.finishes, ...patch.finishes, confirmed: false } }));
  }
  function changeFinishes(patch: Partial<RoomFinishes>) {
    change({ finishes: { ...draft.finishes, ...patch } });
  }
  const wallButtons = () => wallOptions.map(option => <button type="button" key={option.id} aria-pressed={wall===option.id} disabled={disabled}
    onClick={()=>changeFinishes({wall: wall===option.id ? null : option.id})}>
    {wall===option.id && <Icon name="check" size={16}/>}{option.label}</button>);
  function confirmSelection() {
    if (disabled || busy || !valid) return;
    paused.current = false;
    setDirty(true);
    setDraft((d) => ({ ...d, finishes: { ...d.finishes, confirmed: true } }));
    setMessage("Selección confirmada. Se guarda automáticamente en el servidor.");
  }
  useEffect(() => {
    onState?.({
      revision: draft.expected_revision,
      selection: draft.selection.map(({ product_id, name, target }) => ({ product_id, name, target })),
      wall: draft.finishes.wall,
      ceiling: draft.finishes.ceiling,
      photo_key: draft.photo_key,
      photo_url: photo,
      pending: dirty || busy || disabled,
    });
  }, [draft, photo, dirty, busy, disabled, onState]);
  async function load(replace = false) {
    setLoading(true);
    backupKey.current =
      key + ":tab:" + (sessionStorage.getItem("miranda-tab") ?? "default");
    try {
      const result = await integrationRequest<Remote>(
        client,
        `rooms/${visit.id}/configuration`,
      );
      let saved: Draft | null = null;
      if (!replace) {
        try {
          const parsed = readBackup();
          if (
            parsed &&
            Array.isArray(parsed.selection) &&
            typeof parsed.expected_revision === "number"
          )
            saved = { ...parsed, finishes: normalizeFinishes(parsed.finishes) };
        } catch {}
      }
      setDraft(
        saved ?? {
          expected_revision: result.record?.revision ?? 0,
          source_revision:
            result.record?.source_revision ?? visit.revision ?? 0,
          selection: result.record?.snapshot.selection ?? [],
          photo_key: result.record?.snapshot.photo_key ?? null,
          finishes: normalizeFinishes(result.record?.snapshot.finishes),
        },
      );
      setDirty(!!saved);
      setPhoto(
        saved && saved.photo_key !== result.record?.snapshot.photo_key
          ? null
          : result.photo_url,
      );
      if (replace) {
        for (const k of Object.keys(localStorage).filter(
          (k) => k === key || k.startsWith(key + ":tab:"),
        )) {
          const old = localStorage.getItem(k);
          if (old)
            localStorage.setItem(
              key + ":archive:" + Date.now() + ":" + crypto.randomUUID(),
              old,
            );
          localStorage.removeItem(k);
        }
      }
      setMessage(
        saved
          ? "Preparación recuperada de este navegador. Comprueba la versión guardada antes de reintentar."
          : result.record
            ? "Configuración recuperada del servidor."
            : "Puedes preparar productos y foto para este ambiente.",
      );
    } catch (e) {
      try {
        const saved = readBackup();
        if (
          saved &&
          Array.isArray(saved.selection) &&
          typeof saved.expected_revision === "number"
        ) {
          setDraft({ ...saved, finishes: normalizeFinishes(saved.finishes) });
          setDirty(true);
        }
      } catch {}
      setMessage(e instanceof Error ? e.message : "No se pudo cargar.");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (visit.revision) void load();
    else {
      setLoading(false);
      setMessage("Guarda primero el proyecto y el ambiente en el servidor.");
    }
  }, [visit.id, Boolean(visit.revision)]);
  useEffect(() => {
    if (!dirty || loading) return;
    try {
      localStorage.setItem(
        backupKey.current,
        JSON.stringify({ ...draft, _savedAt: Date.now() }),
      );
    } catch {
      setMessage(
        "No se pudo crear respaldo en este navegador. Exporta tu preparación antes de salir.",
      );
    }
  }, [draft, dirty, loading, key]);
  async function catalogPage(published:boolean, offset:number) {
    const page = await integrationRequest<{mode?:"published"|"staging_review"; items:Product[];next_offset:number|null}>(
      client, "catalog/products?" + new URLSearchParams({
        view: "room",
        ...(published ? { source: "published" } : { space: visit.space }),
        offset: String(offset),
      }));
    if (published && page.mode !== "published") throw new Error("No se pudieron comprobar las tarifas publicadas.");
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
        setItems(old => [...old, ...page.options]);
        offset=page.next;
      } while(offset!==null);
    } catch(e) {
      if(sequence===requestNumber.current) setSearchMessage(e instanceof Error?e.message:"No se pudo cargar el catálogo.");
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
  async function upload(file: File) {
    if (disabled || busy) return;
    setBusy(true);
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
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
      previewUrl.current = URL.createObjectURL(file);
      setPhoto(previewUrl.current);
      change({ photo_key: intent.photo_key });
      setMessage(
        "Foto cargada de forma privada. Guarda la configuración para asociarla al ambiente.",
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "No se pudo subir.");
    } finally {
      setBusy(false);
    }
  }
  function exportDraft() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ room_id: visit.id, ...draft }, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `ambiente-${visit.id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section
      aria-label="Configuración persistente del ambiente"
      className="form-panel"
    >
      <FormHeading id="room-materials-heading" context="Visita" detail="Materiales" title={`¿Qué vamos a elegir para ${roomTitle(visit)}?`}>
        <span className="form-status">
          <Icon name={dirty || busy || !draft.expected_revision ? "clock" : "check"} size={18} />
          {busy
            ? "Operación en curso…"
            : dirty
              ? "Configuración sin guardar"
              : draft.expected_revision
                ? "Configuración guardada"
                : "Sin configuración guardada"}
        </span>
      </FormHeading>
      <div className="form-block">
        {message && message !== "Puedes preparar productos y foto para este ambiente." && <p role="status" className="my-2 text-sm">{message}</p>}
        {(project.dirty || visit.dirty) && (
          <p className="text-sm text-amber-800">
            Guarda los datos de la visita antes de guardar esta configuración.
          </p>
        )}
        {draft.source_revision !== visit.revision &&
          draft.expected_revision > 0 && (
            <p className="text-sm text-amber-800">
              La visita cambió desde esta configuración. Revisa foto y productos
              antes de guardar la nueva revisión.
            </p>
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
            alt="Fotografía privada del ambiente"
            className="my-3 max-h-64 w-full rounded-lg object-contain"
          />
        )}
        <PhotoInput label="Subir foto privada del ambiente" hint="JPG o PNG de hasta 12 MB"
          disabled={disabled} onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void upload(file);
          }} />
        {draft.photo_key && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm">
              {dirty
                ? "La foto y los productos se guardarán automáticamente."
                : "Foto asociada a la configuración."}
              {!photo
                ? " La vista previa estará disponible al confirmar el guardado."
                : ""}
            </p>
            <button
              disabled={disabled}
              className="rounded-lg border px-3 text-sm"
              onClick={() => {
                setPhoto(null);
                change({ photo_key: null });
              }}
            >
              Quitar foto de esta configuración
            </button>
          </div>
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
        <section className="room-elements" aria-labelledby="room-elements-heading">
          <h3 id="room-elements-heading" className="font-bold">
            {project.projectType==="obra_gris" ? "Acabados base" : `Elementos de ${space || "este espacio"}`}
            {project.projectType && <small> · {projectTypeLabel(project.projectType)}</small>}
          </h3>
          <ul>
            {elements.map(element => {
              if (element.kind==="ceiling") return <li key={element.id}>
                <fieldset disabled={disabled} className="measure-options">
                  <legend className="form-caption">{element.label}</legend>
                  <div>{ceilingOptions.map(option => <button type="button" key={option.id} aria-pressed={draft.finishes.ceiling===option.id}
                    onClick={()=>changeFinishes({ceiling: draft.finishes.ceiling===option.id ? null : option.id})}>
                    {draft.finishes.ceiling===option.id && <Icon name="check" size={16}/>}{option.label}</button>)}</div>
                  <small className="form-help">{fixed ? "El precio del cielo raso se cierra por metraje del apartamento." : `El cielo raso se cobra por m² de piso${areas.Piso>0 ? ` · ${areas.Piso.toLocaleString("es-CO")} m²` : ". Faltan las medidas del ambiente"}.`}</small>
                </fieldset></li>;
              if (element.kind==="tileHeight") {
                const value = draft.finishes.tile_height ?? "";
                return <li key={element.id}><label className="form-field">{element.label}
                  <span className="form-affix"><input type="number" inputMode="decimal" min="0.01" step="0.01" disabled={disabled}
                    aria-invalid={!tileHeightValid} aria-describedby={!tileHeightValid ? "tile-height-error" : "tile-height-help"} value={value}
                    onChange={e=>changeFinishes({tile_height: e.target.value.trim() || null})}/><span aria-hidden>m</span></span>
                  {!tileHeightValid ? <span id="tile-height-error" className="form-error">Usa una altura mayor que cero con hasta 3 decimales.</span> :
                    <small id="tile-height-help" className="form-help">{tileArea ? `Cuatro muros hasta esa altura · ${Number(tileArea).toLocaleString("es-CO")} m² brutos, sin descontar vanos.` : "Con ancho y largo del ambiente se calcula el área bruta a enchapar."}</small>}
                </label></li>;
              }
              const lines = elementLines(element);
              const available = offers(element);
              if (element.kind==="wall") {
                const tiles = element.category ? tileLines : [];
                const offered = !!element.category && items.some(p=>categoryOptions([p.category || ""]).includes(element.category!) && !/pintura/i.test(p.name));
                return <li key={element.id}>
                <fieldset disabled={disabled} className="measure-options">
                  <legend className="form-caption">{element.label}</legend>
                  <div>{wallButtons()}
                    {(offered || tiles.length===1) && <button type="button" onClick={()=>tiles.length===1 ? editLine(tiles[0],false) : openPicker(element)}>
                      {!tiles.length ? "Elegir enchape" : tiles.length===1 ? "Cambiar enchape" : "Añadir enchape"}</button>}</div>
                  <small className="form-help">{tiles.length>0 && <>Enchape: {tiles.map(line=>line.name || line.sku).join(", ")}. </>}{wallHelp}{wall &&
                    (fixed ? " El precio de los muros se cierra por metraje del apartamento." : stucco===null ? ` Su valor queda ${wallMissing}.` : stucco>0 ? " Se suma por m² al cotizar." : "")}</small>
                </fieldset></li>;
              }
              return <li key={element.id} className="room-element">
                <span><strong>{element.label}</strong>
                  <small>{lines.length ? lines.map(line=>line.name || line.sku).join(", ") :
                    !element.category ? "Sin referencias en el catálogo actual" :
                    available ? "Sin elegir" : searching ? "Consultando catálogo…" : "Sin referencias en el catálogo para este ambiente"}</small></span>
                {element.category && <button type="button" disabled={!available}
                  onClick={()=>openPicker(element)}>
                  {lines.length ? "Cambiar" : "Elegir"} {element.label.toLowerCase()}</button>}
              </li>;
            })}
          </ul>
          {space && !["Sala","Zona de Labores"].includes(space) && project.projectType!=="obra_gris" &&
            <p className="text-sm text-slate-600">Los demás elementos de {space.toLowerCase()} se eligen por categoría del catálogo.</p>}
        </section>
        <div role="group" className="material-types" aria-label="Categoría de materiales">
          {categories.length>0 && <button type="button" aria-pressed={browse && !category} onClick={()=>chooseCategory("")}>Todos</button>}
          {categories.map(name=><button type="button" key={name} aria-pressed={category===name}
            onClick={()=>chooseCategory(name)}>{name}{name==="Piso" && areas.Piso>0 ? ` · ${areas.Piso.toLocaleString("es-CO")} m²` : ""}</button>)}
        </div>
        {draft.selection.length>0 && <h3 className="mt-5 font-bold">Materiales elegidos</h3>}
        <div className="mt-4 space-y-3">
          {draft.selection.map((s, i) => (
            <div key={s.product_id} className="material-line"><div className="material-line-head">
              <button type="button" id={`selection-${s.product_id}`} aria-expanded={expanded===s.product_id} onClick={()=>setExpanded(expanded===s.product_id?"":s.product_id)}><strong>{s.target || "Zona pendiente"}</strong> · {s.name || s.sku}{quantityText(s)} <span>Editar</span></button>
              <div className="material-types"><button disabled={disabled} onClick={()=>editLine(s,false)}>Cambiar referencia</button>
              {!fixed && s.unit==="m2" && Number(s.quantity)>0 && <button disabled={disabled} onClick={()=>editLine(s,true)}>Dividir superficie</button>}</div></div>
            <fieldset hidden={expanded!==s.product_id} style={expanded!==s.product_id?{display:"none"}:undefined}
              disabled={disabled}
              key={s.product_id}
              className="material-edit"
            >
              <legend className="sr-only">
                {s.sku} · {s.name}
              </legend>
              {!fixed && s.unit === "m2" && <div className="col-span-full text-sm">
                <p>Usa las medidas del ambiente o ajusta la cantidad para un revestimiento parcial.</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(["Piso", "Paredes"] as const).map(surface => {
                    const amount = remainingArea(surface, s.product_id);
                    return <button key={surface} type="button" disabled={!amount}
                      className="rounded border px-3 py-2 disabled:opacity-50"
                      onClick={() => change({ selection: draft.selection.map((line, j) => j === i ?
                        { ...line, target: surface, quantity: amount } : line) })}>
                      {surface} · {amount ? Number(amount).toLocaleString("es-CO") + " m² disponibles" :
                        areas[surface] ? "sin área disponible" : "faltan medidas"}
                    </button>;
                  })}
                </div>
                <p className="mt-2 text-xs text-slate-600">Piso = ancho × largo. Paredes = perímetro × altura de los cuatro muros, antes de descontar puertas y ventanas.</p>
              </div>}
              {!covered(s) && <label className="form-field">
                Cantidad
                <input
                  inputMode="decimal"
                  aria-label="Cantidad"
                  aria-invalid={!validQuantity(s)}
                  aria-describedby={
                    !validQuantity(s) ? `quantity-${i}` : undefined
                  }
                  value={s.quantity}
                  onChange={(e) =>
                    change({
                      selection: draft.selection.map((v, j) =>
                        i === j ? { ...v, quantity: e.target.value } : v,
                      ),
                    })
                  }
                />
                {!validQuantity(s) && (
                  <span
                    id={`quantity-${i}`}
                    className="form-error"
                  >
                    {s.unit === "unit"
                      ? "Usa unidades enteras mayores que cero."
                      : "Usa una cantidad positiva con hasta 3 decimales."}
                  </span>
                )}
              </label>}
              {!covered(s) && <label className="form-field">
                Unidad
                <select
                  disabled={productOf(s.product_id)?.unit === s.unit}
                  value={s.unit}
                  onChange={(e) =>
                    change({
                      selection: draft.selection.map((v, j) =>
                        i === j
                          ? { ...v, unit: e.target.value as "unit" | "m2" | "ml" }
                          : v,
                      ),
                    })
                  }
                >
                  <option value="unit">Unidad</option>
                  <option value="m2">m²</option>
                  <option value="ml">ml</option>
                </select>
              </label>}
              <label className="form-field material-zone">
                Zona de aplicación
                <input
                  maxLength={80}
                  placeholder="Ej. piso, mesón"
                  value={s.target}
                  onChange={(e) =>
                    change({
                      selection: draft.selection.map((v, j) =>
                        i === j ? { ...v, target: e.target.value } : v,
                      ),
                    })
                  }
                />
              </label>
              <button
                className="material-remove"
                onClick={() =>
                  change({ selection: draft.selection.filter((_, j) => j !== i) })
                }
              >
                Quitar
              </button>
            </fieldset></div>
          ))}
        </div>
        <section id="material-picker" tabIndex={-1} className="material-picker">
          {original && <div className="material-context"><strong>{operationType==="split"?"Repartir":"Sustituir"} · {original.name}</strong>
            <button onClick={()=>{setEditing("");setCompare([]);}}>Cancelar</button></div>}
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
            <input type="number" inputMode="decimal" min="0.001" step="0.001" value={custom}
              aria-invalid={!!custom && !splitOK} aria-describedby={custom && !splitOK ? "area-error" : undefined} onChange={e=>setCustom(e.target.value)}/></label>}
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
          {searchMessage && <p role="alert">{searchMessage} <button onClick={()=>void search()}>Reintentar</button></p>}
          {searching && <p role="status">Consultando catálogo…</p>}
          {browse && !floorStep && !searching && !searchMessage && !results.length && <p role="status">No hay referencias para esta selección.</p>}
          {compare.length>0 && <section className="material-compare"><h3>Comparación{fixed ? "" : ` · ${comparedQuantity(compare[0]) || "—"} ${unitShort(unitFor(compare[0]))}`}</h3>
            <div>{compare.map(p=><article key={p.id}>{p.images?.[0]?.url && <img src={p.images[0].url} alt={p.name}/>}
            <strong>{p.name}</strong><p>{[p.dimensions,p.finish].filter(Boolean).join(" · ")}</p><b>{estimate(p)}</b>
            <button disabled={!allowed(p) || draft.selection.some(s=>s.product_id===p.id)} onClick={()=>addProduct(p)}>Elegir acabado</button>
            <button onClick={()=>setCompare(old=>old.filter(v=>v.id!==p.id))}>Quitar de comparación</button></article>)}</div></section>}
          {browse && !floorStep && <div className="catalog-grid">{results.map(p=><div className="material-choice" key={p.id}>
            <ProductCard variant="room" product={p} price={cardPrice(p)} catalogMode={catalogMode} action={original?"Elegir esta referencia":category==="Piso"?"Usar este piso":category==="Pared"?"Usar este enchape":category?"Elegir referencia":"Añadir al ambiente"}
              selected={draft.selection.some(s=>s.product_id===p.id)} disabled={!allowed(p)} onAction={()=>addProduct(p)}/>
            <button aria-pressed={compare.some(v=>v.id===p.id)} disabled={!compare.some(v=>v.id===p.id) && (compare.length>=2 || (compare.length>0 && unitFor(compare[0])!==unitFor(p)))}
              onClick={()=>setCompare(old=>old.some(v=>v.id===p.id)?old.filter(v=>v.id!==p.id):[...old,p])}>Comparar</button>
          </div>)}</div>}
        </section>
      </div>
      <section className="room-summary form-block" aria-labelledby="room-summary-heading">
        <h3 id="room-summary-heading" className="form-subtitle"><Icon name="check" /> Resumen para confirmar</h3>
        <dl>
          {project.projectType && <div><dt>Tipo de proyecto</dt><dd>{projectTypeLabel(project.projectType)}</dd></div>}
          {wall && <div><dt>Paredes</dt><dd>{wallLabel(wall)} · {wallCost}</dd></div>}
          {elements.some(e=>e.kind==="ceiling") && <div><dt>Cielo raso</dt><dd>{ceilingLabel(draft.finishes.ceiling) || "Sin definir"}{draft.finishes.ceiling && draft.finishes.ceiling!=="sin_intervencion" ? ` · ${ceilingCost}` : ""}</dd></div>}
          {elements.some(e=>e.kind==="tileHeight") && <div><dt>Altura del enchape</dt><dd>{draft.finishes.tile_height ? `${draft.finishes.tile_height} m` : "Sin definir"}</dd></div>}
          {draft.finishes.floor_type && <div><dt>Tipo de piso</dt><dd>{floorTypes.find(t=>t.id===draft.finishes.floor_type)?.label}</dd></div>}
        </dl>
        {draft.selection.length ? <ul>{draft.selection.map(line => <li key={line.product_id}>
          <strong>{line.target || "Zona pendiente"}</strong> · {line.name || line.sku}{quantityText(line)}
          <small> · {lineCost(line)}</small>
        </li>)}</ul> : <p className="text-sm">Todavía no hay materiales elegidos.</p>}
        {pendingElements.length>0 && <p className="text-sm text-amber-800">Pendiente: {pendingElements.map(e=>e.label).join(", ")}.</p>}
        <div className="material-types">
          {draft.finishes.confirmed ? <span role="status" className="form-status"><Icon name={dirty || busy ? "clock" : "check"} size={18}/>
            {dirty || busy ? "Selección confirmada, guardando…" : "Selección confirmada"}</span> :
            <Button disabled={disabled || busy || !valid} onClick={confirmSelection}>Confirmar selección</Button>}
          {draft.finishes.confirmed && !dirty && !busy && onQuote && <Button variant="primary" onClick={onQuote}>Continuar a cotización <Icon name="arrow" size={16}/></Button>}
        </div>
        {!draft.finishes.confirmed && <p className="form-help">Revisa los cambios antes de continuar o cotizar. Cualquier cambio posterior pide confirmar de nuevo.</p>}
      </section>
      <footer className="form-footer material-actions">
        <Button variant="primary"
          disabled={disabled || busy || !dirty || !valid}
          onClick={() => {
            paused.current = false;
            void saveConfiguration();
          }}
        >
          Guardar configuración
        </Button>
        <details className="material-photo"><summary>Respaldo de la selección</summary>
        <button
          disabled={busy || loading || !visit.revision}
          onClick={() => {
            if (
              !dirty ||
              window.confirm(
                "¿Descartar la preparación local y cargar la configuración guardada?",
              )
            )
              void load(true);
          }}
          className="rounded-lg border p-3"
        >
          Recargar configuración guardada
        </button>
        <button onClick={exportDraft} className="rounded-lg border p-3">
          Exportar preparación
        </button></details>
      </footer>
    </section>
  );
}
