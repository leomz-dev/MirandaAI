"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { chosenFinishes, selectionKey, shownWork } from "../../../backend/src/project-scope";
import { roomTitle, type Visit } from "../lib/types";
import { useCloudDraft } from "../lib/useCloudDraft";
import { AppliedProducts, type Applied } from "./AppliedProducts";
import { FormHeading, PhotoInput } from "./FormUI";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { errorCode, errorText, integrationMessages, integrationRequest } from "../lib/integration";
import type { RoomState } from "./RoomConfigurator";
import { bestView, viewName } from "../lib/plan-views";
import { usePlanViews } from "../lib/useProjectTypes";

type Reference = {
  name: string;
  sha256: string;
  mime_type: string;
  size_bytes: number;
  photo_key: string;
};
type Render = {
  id: string;
  status: "processing" | "succeeded" | "failed";
  error: string | null;
  created_at: string;
  url: string | null;
  photo_url: string | null;
  /** Parte de una vista del plano en obra gris, no de una foto. */
  from_plan?: boolean;
  products: string[];
  /** Lo que muestra, por referencia. Nulo en los primeros renders. */
  work?: string | null;
  wall?: string | null;
  ceiling: string | null;
  instructions: string;
};
type Renders = {
  enabled: boolean;
  budget_available: boolean;
  budget?: { spent_usd: number; limit_usd: number };
  items: Render[];
};
/** Los enlaces firmados duran una hora: se renuevan antes, y mientras tanto no cambian. */
const LINK_MS = 45 * 60 * 1000;
const usd = (value: number) => value.toLocaleString("es-CO", { style: "currency", currency: "USD" });
/** Los primeros renders no guardaban la referencia: se comparan por zona y nombre, igual que en el servidor. */
const sameNames = (a: string[], b: string[]) => {
  const list = (items: string[]) => items.map((t) => t.replace(/\s+/g, " ").replace(/ ?: ?/, ":").trim().toLocaleLowerCase("es")).sort().join("|");
  return list(a) === list(b);
};
const moment = (value: string) => new Date(value).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" });

export function ImageStudio({
  client,
  userId,
  visit,
  room,
  visible,
  unitId,
  onMaterials,
}: {
  client: SupabaseClient;
  userId: string;
  visit: Visit;
  room: RoomState | null;
  visible: boolean;
  /** Metraje de Obra gris: ofrece las vistas de este ambiente sacadas de su plano. */
  unitId?: string | null;
  onMaterials: () => void;
}) {
  const cloud = useCloudDraft(
    client,
    "image_plan",
    visit.id,
    `miranda-image-plan-v3:${userId}:${visit.id}`,
    { instructions: "", references: [] as Reference[] },
    (v) => v.instructions.length <= 2000 && v.references.length <= 6,
    !!visit.revision,
  );
  const { instructions, references } = cloud.value;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const urls = useRef<string[]>([]);
  useEffect(
    () => () => {
      urls.current.forEach((url) => URL.revokeObjectURL(url));
    },
    [],
  );

  const [renders, setRenders] = useState<Renders | null>(null);
  const [listError, setListError] = useState("");
  const [starting, setStarting] = useState(false);
  const [picked, setPicked] = useState("");
  /** Vistas cuya imagen no cargó: se avisa en lugar de dejar un cuadro vacío. */
  const [broken, setBroken] = useState<string[]>([]);
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const links = useRef(new Map<string, { url: string | null; photo_url: string | null; at: number }>());
  const fetchedAt = useRef(0);
  const saved = !!visit.revision;
  const refresh = useCallback(async () => {
    try {
      const next = await integrationRequest<Renders>(client, `rooms/${visit.id}/renders`);
      // Cada consulta firma enlaces nuevos; conservar los vigentes evita descargar otra vez las imágenes.
      const items = next.items.map((r) => {
        const old = links.current.get(r.id);
        const fresh = old && Date.now() - old.at < LINK_MS ? old : null;
        const link = { url: fresh?.url ?? r.url, photo_url: fresh?.photo_url ?? r.photo_url, at: fresh?.at ?? Date.now() };
        links.current.set(r.id, link);
        return { ...r, url: link.url, photo_url: link.photo_url };
      });
      fetchedAt.current = Date.now();
      setRenders({ ...next, items });
      setListError("");
      return items;
    } catch (e) {
      setListError(errorText(e, "Sin conexión. Volvemos a intentarlo en unos segundos."));
      return null;
    }
  }, [client, visit.id]);
  const processing = !!renders?.items.some((r) => r.status === "processing");
  useEffect(() => {
    if (visible && saved) void refresh();
  }, [visible, saved, refresh]);
  const offline = !renders && !!listError;
  useEffect(() => {
    if (!visible || !saved || (!processing && !offline)) return;
    const timer = setInterval(() => void refresh(), processing ? 4000 : 8000);
    return () => clearInterval(timer);
  }, [visible, saved, processing, offline, refresh]);
  useEffect(() => {
    if (!visible || !saved) return;
    const renew = () => {
      if (fetchedAt.current && Date.now() - fetchedAt.current > LINK_MS) void refresh();
    };
    const timer = setInterval(renew, 60000);
    window.addEventListener("focus", renew);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", renew);
    };
  }, [visible, saved, refresh]);

  const photos = [
    ...(room?.photo_key ? [{ key: room.photo_key, name: "Foto del ambiente", url: room.photo_url }] : []),
    ...references
      .filter((r) => r.photo_key !== room?.photo_key)
      .map((r) => ({ key: r.photo_key, name: r.name, url: previews[r.photo_key] || cloud.assets[r.photo_key] || null })),
  ];
  const appliedId = useId();
  const applied: Applied[] = [
    ...(room?.selection.map((s) => ({ key: selectionKey(s), target: s.target, product: s, name: [(s.name || "Producto elegido").trim(), s.finish].filter(Boolean).join(", ") })) ?? []),
    ...chosenFinishes(room),
  ];
  const plan = usePlanViews(unitId, visit.name, visible);
  const views = (plan.views ?? []).map((v, i) => ({ ...v, key: `vista:${v.id}`, name: viewName(v, i) }));
  const suggested = bestView(views, applied);
  // Una foto real del espacio manda sobre la vista del plano mientras el asesor no elija otra cosa.
  const view = views.find((v) => v.key === picked) ?? (photos.length ? undefined : suggested);
  const photo = view ? undefined : photos.find((p) => p.key === picked) ?? photos[0];
  const names = [
    ...(room?.selection.map((s) => `${s.target}: ${s.name ?? ""}`) ?? []),
    ...chosenFinishes(room).map((f) => `${f.target}: ${f.name}`),
  ];
  const blocked = !saved ? "Esperando el guardado automático del ambiente."
    : !cloud.ready ? cloud.loading ? "Recuperando las fotos e indicaciones guardadas…" : "No se pudieron recuperar las fotos e indicaciones guardadas."
    : !renders ? listError || "Consultando los renders de este ambiente…"
    : !renders.enabled ? integrationMessages.RENDER_NOT_CONFIGURED
    : !renders.budget_available ? integrationMessages.RENDER_BUDGET_EXHAUSTED
    : processing ? "Generando el render. Suele tardar uno o dos minutos; puedes seguir trabajando en el proyecto."
    : !photo && !view ? !plan.views && !plan.failed ? "Buscando las vistas del plano…" : "Sube una foto del espacio para empezar."
    : !applied.length && !room?.pending ? "Elige con el cliente al menos un producto o acabado."
    : room?.pending !== false ? "Hay productos sin guardar. Se guardan solos en unos segundos; si no avanza, revísalos en la pestaña anterior."
    : "";

  async function add(files: File[]) {
    if (!files?.length || busy || !cloud.ready) return;
    setBusy(true);
    setMessage("Cargando la foto…");
    try {
      if (references.length + files.length > 6)
        throw new Error("Máximo 6 fotos por ambiente. Quita alguna para subir otra.");
      for (const file of files) {
        if (
          !["image/jpeg", "image/png"].includes(file.type) ||
          !file.size ||
          file.size > 12582912
        )
          throw new Error("Usa JPG o PNG de hasta 12 MB.");
        const hash = [
          ...new Uint8Array(
            await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
          ),
        ]
          .map((v) => v.toString(16).padStart(2, "0"))
          .join("");
        const known = references.find((r) => r.sha256 === hash);
        if (known) {
          setPicked(known.photo_key);
          continue;
        }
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
            "No se completó la carga. Vuelve a seleccionar el archivo para reintentar.",
          );
        const preview = URL.createObjectURL(file);
        urls.current.push(preview);
        setPreviews((p) => ({ ...p, [intent.photo_key]: preview }));
        setPicked(intent.photo_key);
        cloud.setValue((v) => ({
          ...v,
          references: [
            ...v.references,
            {
              name: file.name,
              sha256: hash,
              mime_type: file.type,
              size_bytes: file.size,
              photo_key: intent.photo_key,
            },
          ],
        }));
      }
      setMessage("");
    } catch (e) {
      setMessage(errorText(e, "No se pudo cargar la foto. Inténtalo de nuevo."));
    } finally {
      setBusy(false);
    }
  }

  async function generate() {
    if (blocked || starting || !(view || photo) || !room) return;
    setStarting(true);
    setMessage("");
    const input = { ...(view ? { view_id: view.id } : { photo_key: photo!.key }), configuration_revision: room.revision, instructions };
    const body = JSON.stringify(input);
    // Si la respuesta se pierde, repetir la misma solicitud no cobra dos veces.
    if (attempt.current?.body !== body) attempt.current = { body, key: crypto.randomUUID() };
    const before = new Set(renders?.items.map((r) => r.id));
    try {
      await integrationRequest(client, `rooms/${visit.id}/renders`, input, AbortSignal.timeout(30000), {
        "Idempotency-Key": attempt.current.key,
      });
      attempt.current = null;
      await refresh();
    } catch (e) {
      const text = errorCode(e) === "OFFLINE" ? "" : errorText(e, "");
      const created = (await refresh())?.some((r) => !before.has(r.id));
      // El intento ya se conoce (o ya no se puede repetir): el próximo clic es una solicitud nueva.
      if (created || errorCode(e) === "RENDER_REQUEST_CONFLICT") attempt.current = null;
      if (!created) setMessage(text || "Se perdió la conexión y el render no empezó. Vuelve a generarlo.");
    } finally {
      setStarting(false);
    }
  }

  return (
    <section className="form-panel" aria-label="Render con IA">
      <FormHeading id="image-heading" context="Visita" detail="Render con IA" title={`Render de ${roomTitle(visit)}`}>
        {renders?.budget && (
          <span className="form-status">Gasto en renders: {usd(renders.budget.spent_usd)} de {usd(renders.budget.limit_usd)}</span>
        )}
      </FormHeading>
      <div className="form-block">
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="min-w-0">
            {views.length > 0 && <>
              <h3 className="form-subtitle"><Icon name="room" /> Punto de vista</h3>
              <p className="form-help mb-3">Así es este ambiente en obra gris, según el plano. Elige desde dónde se verá el render.</p>
              <div role="radiogroup" aria-label="Punto de vista del plano" className="render-photos render-views">
                {views.map((v) => (
                  <figure key={v.key}>
                    <label>
                      <input type="radio" name={`photo-${visit.id}`} checked={view?.key === v.key}
                        onChange={() => setPicked(v.key)} aria-label={`Usar ${v.name}`} />
                      {v.url && !broken.includes(v.url) ? <img src={v.url} alt="" onError={() => setBroken((b) => [...b, v.url!])} /> : <span>Vista no disponible</span>}
                    </label>
                    <figcaption><span>{v.name}</span></figcaption>
                  </figure>
                ))}
              </div>
            </>}
            {plan.failed && (
              <div className="status-note mb-3 flex flex-wrap items-center justify-between gap-2">
                <p role="status">No se pudieron cargar las vistas del plano.</p>
                <Button onClick={plan.retry}>Reintentar</Button>
              </div>
            )}
            <h3 className="form-subtitle"><Icon name="camera" /> {views.length ? "O usa una foto real" : "Foto del espacio"}</h3>
            {photos.length > 0 && (
              <div role="radiogroup" aria-label="Foto que se va a transformar" className="render-photos">
                {photos.map((p) => (
                  <figure key={p.key}>
                    <label>
                      <input type="radio" name={`photo-${visit.id}`} checked={photo?.key === p.key}
                        onChange={() => setPicked(p.key)} aria-label={`Usar ${p.name}`} />
                      {p.url ? <img src={p.url} alt="" /> : <span>Foto guardada</span>}
                    </label>
                    <figcaption>
                      <span>{p.name}</span>
                      {p.key !== room?.photo_key && (
                        <button type="button" aria-label={`Quitar ${p.name}`} disabled={busy}
                          onClick={() => cloud.setValue((v) => ({ ...v, references: v.references.filter((r) => r.photo_key !== p.key) }))}>
                          Quitar
                        </button>
                      )}
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
            <PhotoInput label={photos.length ? "Subir otra foto" : "Subir foto del espacio"}
              hint={views.length ? "Opcional. JPG o PNG de hasta 12 MB." : "JPG o PNG de hasta 12 MB. Mejor de frente, con luz y sin personas."}
              disabled={busy || !cloud.ready || !saved}
              onChange={(e) => {
                // Copia los archivos antes de vaciar el campo, que también vacía su lista.
                void add(Array.from(e.target.files ?? []));
                e.target.value = "";
              }} />
          </div>
          <div className="form-stack content-start">
            <div>
              <h3 id={appliedId} className="form-subtitle"><Icon name="box" /> Lo que se aplicará</h3>
              {applied.length ? (
                <AppliedProducts client={client} items={applied} visible={visible} labelledBy={appliedId} />
              ) : (
                <p className="form-help">Aún no hay productos ni acabados elegidos para este ambiente.</p>
              )}
              <Button className="mt-3" onClick={onMaterials}>{applied.length ? "Cambiar productos" : "Elegir productos"}</Button>
            </div>
            <label className="form-field">
              Indicaciones para la IA (opcional)
              <textarea
                aria-label="Indicaciones para la IA"
                disabled={!cloud.ready}
                value={instructions}
                maxLength={2000}
                onChange={(e) =>
                  cloud.setValue((v) => ({ ...v, instructions: e.target.value }))
                }
                placeholder="Ej. Deja también las paredes terminadas en blanco."
              />
            </label>
          </div>
        </div>
        {!cloud.conflicted && (cloud.failed || (saved && !cloud.ready && !cloud.loading)) && (
          <div className="status-note mt-4 flex flex-wrap items-center justify-between gap-2">
            <p role="status">{cloud.message}</p>
            <Button disabled={cloud.saving} onClick={() => cloud.ready ? void cloud.save() : cloud.reload()}>Reintentar</Button>
          </div>
        )}
        {message && <p role="alert" className="status-note mt-3">{message}</p>}
        {cloud.conflicted && (
          <div role="alert" className="mt-3 space-y-2 text-sm">
            <p>Las fotos o las indicaciones se cambiaron desde otro dispositivo.</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void cloud.resolve(true)}>Dejar lo de esta pantalla</Button>
              <Button onClick={() => void cloud.resolve(false)}>Usar lo guardado</Button>
            </div>
          </div>
        )}
      </div>
      <footer className="form-footer">
        <p role="status">{blocked || `${view ? "La vista del plano" : "La foto"} y las imágenes de los productos se envían a OpenAI para crear el render.`}</p>
        <div>
          <Button variant="primary" onClick={() => void generate()} disabled={!!blocked || starting || busy}>
            <Icon name="image" size={18} /> {starting ? "Enviando…" : processing ? "Generando…" : "Generar render"}
          </Button>
        </div>
      </footer>
      {!!renders?.items.length && (
        <div className="form-block">
          <h3 className="form-subtitle"><Icon name="image" /> Renders de este ambiente</h3>
          {listError && <p role="alert" className="status-note mb-3">{listError}</p>}
          <ul className="render-list">
            {renders.items.map((r) => {
              const work = [...r.products, ...chosenFinishes(r).map((f) => `${f.target}: ${f.name}`)];
              const chosen = room?.render_id === r.id;
              const current = !!room && (r.work != null ? r.work === shownWork(room.selection, room) : sameNames(work, names));
              return <li key={r.id} aria-busy={r.status === "processing"}>
                <p className="render-meta">
                  <strong>{r.status === "processing" ? "Generando…" : r.status === "failed" ? "No se generó" : "Render"}</strong>
                  <span>{moment(r.created_at)}</span>
                </p>
                {r.status === "failed" ? (
                  <p className="form-error">{integrationMessages[r.error ?? ""] ?? integrationMessages.RENDER_FAILED}</p>
                ) : (
                  <div className="render-pair">
                    <figure>
                      {r.photo_url ? <img src={r.photo_url} alt={r.from_plan ? "Vista del plano en obra gris" : "Foto original del espacio"} loading="lazy" />
                        : <span>{r.from_plan ? "Vista del plano no disponible" : "Foto original no disponible"}</span>}
                      <figcaption>{r.from_plan ? "Obra gris, según el plano" : "Antes"}</figcaption>
                    </figure>
                    <figure>
                      {r.url ? <img src={r.url} alt={`Render con ${r.products.join(", ") || "los acabados elegidos"}`} loading="lazy" />
                        : <span>{r.status === "processing" ? "La imagen aparecerá aquí" : "Imagen no disponible"}</span>}
                      <figcaption>Con los productos elegidos</figcaption>
                    </figure>
                  </div>
                )}
                <p className="form-help">
                  {work.join(" · ")}
                </p>
                {r.url && <div className="render-actions">
                  {room && (current ? (
                    <Button aria-pressed={chosen} disabled={room.pending} onClick={() => room.chooseRender(chosen ? null : r.id)}>
                      <Icon name={chosen ? "check" : "image"} size={16} /> {chosen ? "Se muestra en la presentación" : "Usar en la presentación"}
                    </Button>
                  ) : <>
                    <span className="form-help">Los acabados cambiaron después de este render{chosen ? ": ya no se le muestra al cliente" : ""}.</span>
                    {chosen && <Button disabled={room.pending} onClick={() => room.chooseRender(null)}>Quitar de la presentación</Button>}
                  </>)}
                  <a className="render-download" href={`${r.url}&download=render.jpg`}>Descargar render</a>
                </div>}
              </li>;
            })}
          </ul>
          <p className="form-help mt-3">Imagen de referencia creada con IA: los colores, medidas y detalles finales pueden variar.</p>
        </div>
      )}
    </section>
  );
}
