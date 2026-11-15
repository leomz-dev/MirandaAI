"use client";
import { useEffect, useState, useRef } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Project, Visit } from "../lib/types";
import { integrationRequest } from "../lib/integration";
type Selection = {
  product_id: string;
  quantity: string;
  unit: "unit" | "m2";
  target: string;
  sku?: string;
  name?: string;
};
type Draft = {
  expected_revision: number;
  source_revision: number;
  selection: Selection[];
  photo_key: string | null;
};
type Product = {
  id: string;
  sku: string;
  name: string;
  review_required?: boolean;
  images?: { url: string | null }[];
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
    snapshot: { selection: Selection[]; photo_key: string | null };
  };
  photo_url: string | null;
};
export function RoomConfigurator({
  client,
  userId,
  project,
  visit,
  onPhotoChange,
}: {
  client: SupabaseClient;
  userId: string;
  project: Project;
  visit: Visit;
  onPhotoChange?: (url: string | null) => void;
}) {
  const photoCallback = useRef(onPhotoChange);
  photoCallback.current = onPhotoChange;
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
      a.photo_key === b.photo_key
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
  });
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Cargando configuración…");
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => {
    photoCallback.current?.(photo);
  }, [photo]);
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
  const valid = draft.selection.every(
    (s) => validQuantity(s) && !!s.target.trim(),
  );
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
  const [items, setItems] = useState<Product[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const disabled =
    !visit.revision || !!visit.dirty || !!project.dirty || loading;
  function change(patch: Partial<Draft>) {
    setDirty(true);
    setDraft((d) => ({ ...d, ...patch }));
  }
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
            saved = parsed;
        } catch {}
      }
      setDraft(
        saved ?? {
          expected_revision: result.record?.revision ?? 0,
          source_revision:
            result.record?.source_revision ?? visit.revision ?? 0,
          selection: result.record?.snapshot.selection ?? [],
          photo_key: result.record?.snapshot.photo_key ?? null,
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
          setDraft(saved);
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
  async function search(offset = 0) {
    if (busy) return;
    setBusy(true);
    try {
      const r = await integrationRequest<{
        items: Product[];
        next_offset: number | null;
      }>(
        client,
        `catalog/products?q=${encodeURIComponent(query)}&offset=${offset}`,
      );
      setItems((old) => (offset ? [...old, ...r.items] : r.items));
      setNext(r.next_offset);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "No se pudo buscar.");
    } finally {
      setBusy(false);
    }
  }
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
      className="mx-5 mb-6 rounded-2xl border bg-white p-5 md:mx-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Foto y productos del ambiente</h2>
        <span className="rounded-lg bg-slate-100 px-3 py-2 text-sm">
          {busy
            ? "Operación en curso…"
            : dirty
              ? "Configuración sin guardar"
              : draft.expected_revision
                ? "Configuración guardada"
                : "Sin configuración guardada"}
        </span>
      </div>
      <p className="mt-2 text-sm text-slate-600">
        Prepara referencias y cantidades. Las referencias de staging esperan
        revisión y todavía no generan renders ni cotizaciones.
      </p>
      <p role="status" className="my-4 rounded-lg bg-amber-50 p-3 text-sm">
        {message}
      </p>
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
      {photo && (
        <img
          src={photo}
          alt="Fotografía privada del ambiente"
          className="my-3 max-h-64 w-full rounded-lg object-contain"
        />
      )}
      <label className="my-4 block text-sm font-semibold">
        Subir foto privada del ambiente
        <input
          type="file"
          accept="image/jpeg,image/png"
          disabled={disabled}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void upload(f);
          }}
          className="mt-2 block"
        />
      </label>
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
      <div className="mt-4 flex flex-wrap items-end gap-2">
        <label className="flex-1 text-sm">
          Buscar productos
          <input
            value={query}
            maxLength={120}
            onChange={(e) => setQuery(e.target.value)}
            className="mt-1 block w-full rounded border p-2"
          />
        </label>
        <button
          disabled={disabled}
          onClick={() => void search()}
          className="self-end rounded border p-2"
        >
          Buscar referencias
        </button>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((p) => (
          <article key={p.id} className="rounded-lg border p-3">
            {p.images?.[0]?.url && (
              <img
                src={p.images[0].url}
                loading="lazy"
                alt={p.name}
                className="h-24 w-full object-contain"
              />
            )}
            <small>{p.sku}</small>
            <p className="text-sm font-semibold">{p.name}</p>
            <p className="text-xs text-amber-800">
              Pendiente de aprobación comercial
            </p>
            <button
              disabled={
                disabled ||
                draft.selection.length >= 20 ||
                draft.selection.some((s) => s.product_id === p.id)
              }
              onClick={() =>
                change({
                  selection: [
                    ...draft.selection,
                    {
                      product_id: p.id,
                      quantity: "1",
                      unit: "unit",
                      target: "",
                      sku: p.sku,
                      name: p.name,
                    },
                  ],
                })
              }
              className="mt-2 rounded border p-2 text-sm"
            >
              Añadir al ambiente
            </button>
          </article>
        ))}
      </div>
      {next !== null && (
        <button
          disabled={disabled}
          onClick={() => void search(next)}
          className="mt-2 rounded border p-2"
        >
          Más referencias
        </button>
      )}
      <div className="mt-4 space-y-3">
        {draft.selection.map((s, i) => (
          <fieldset
            disabled={disabled}
            key={s.product_id}
            className="grid gap-2 rounded-lg border p-3 md:grid-cols-4"
          >
            <legend className="px-1 text-sm font-semibold">
              {s.sku} · {s.name}
            </legend>
            <label className="text-sm">
              Cantidad
              <input
                inputMode="decimal"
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
                className="mt-1 block w-full rounded border p-2"
              />
              {!validQuantity(s) && (
                <span
                  id={`quantity-${i}`}
                  className="block text-sm text-red-800"
                >
                  {s.unit === "unit"
                    ? "Usa unidades enteras mayores que cero."
                    : "Usa una cantidad positiva con hasta 3 decimales."}
                </span>
              )}
            </label>
            <label className="text-sm">
              Unidad
              <select
                value={s.unit}
                onChange={(e) =>
                  change({
                    selection: draft.selection.map((v, j) =>
                      i === j
                        ? { ...v, unit: e.target.value as "unit" | "m2" }
                        : v,
                    ),
                  })
                }
                className="mt-1 block w-full rounded border p-2"
              >
                <option value="unit">Unidad</option>
                <option value="m2">m²</option>
              </select>
            </label>
            <label className="text-sm">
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
                className="mt-1 block w-full rounded border p-2"
              />
            </label>
            <button
              className="text-sm underline"
              onClick={() =>
                change({ selection: draft.selection.filter((_, j) => j !== i) })
              }
            >
              Quitar
            </button>
          </fieldset>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          disabled={disabled || busy || !dirty || !valid}
          onClick={() => {
            paused.current = false;
            void saveConfiguration();
          }}
          className="rounded-lg bg-amber-300 p-3"
        >
          Guardar configuración
        </button>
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
        </button>
      </div>
    </section>
  );
}
