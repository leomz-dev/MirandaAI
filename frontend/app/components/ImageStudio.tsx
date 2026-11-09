"use client";
import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Project, Visit } from "../lib/types";
type Reference = {
  name: string;
  sha256: string;
  mime_type: string;
  size_bytes: number;
  preview: string;
};
export function ImageStudio({
  client,
  project,
  visit,
  photoPreview,
}: {
  client: SupabaseClient;
  project: Project;
  visit: Visit;
  photoPreview: string;
}) {
  const [instructions, setInstructions] = useState(
    "Conservar la cámara, la geometría y los elementos fuera de la zona intervenida.",
  );
  const [references, setReferences] = useState<Reference[]>([]);
  const urls = useRef<string[]>([]);
  const [message, setMessage] = useState(
    "Preparación local. Las referencias no se han cargado ni aprobado.",
  );
  const [busy, setBusy] = useState(false);
  useEffect(
    () => () => {
      urls.current.forEach((url) => URL.revokeObjectURL(url));
    },
    [],
  );
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(`miranda-image-plan:${visit.id}`);
      if (saved) setInstructions(saved);
    } catch {}
  }, [visit.id]);
  async function add(files: FileList | null) {
    if (!files || busy) return;
    setBusy(true);
    try {
      const selected = Array.from(files);
      if (references.length + selected.length > 6)
        throw new Error("Máximo 6 referencias por preparación.");
      const next: Reference[] = [];
      for (const f of selected) {
        if (
          !["image/jpeg", "image/png"].includes(f.type) ||
          f.size > 12 * 1024 * 1024
        )
          throw new Error("Usa JPG/PNG de hasta 12 MB.");
      }
      for (const f of selected) {
        const hash = [
          ...new Uint8Array(
            await crypto.subtle.digest("SHA-256", await f.arrayBuffer()),
          ),
        ]
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
        const preview = URL.createObjectURL(f);
        urls.current.push(preview);
        next.push({
          name: f.name,
          sha256: hash,
          mime_type: f.type,
          size_bytes: f.size,
          preview,
        });
      }
      setReferences((old) => [...old, ...next]);
      setMessage(
        "Referencias preparadas localmente. No se han enviado a ningún proveedor.",
      );
    } catch (e) {
      setMessage(
        e instanceof Error
          ? e.message
          : "No se pudieron preparar las imágenes.",
      );
    } finally {
      setBusy(false);
    }
  }
  function download() {
    const data = {
      status: "local_preparation_not_submitted",
      room_id: visit.id,
      source_revision: visit.revision ?? null,
      project_id: project.id,
      execution_date: project.executionDate ?? null,
      instructions,
      references: references.map(({ preview, ...metadata }) => metadata),
      missing: [
        "uploaded_room_photo_asset_id",
        "approved_catalog_selection",
        "verified_reference_asset_ids",
        "provider_and_budget_approval",
      ],
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "preparacion-visualizacion.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section
      className="mx-5 mb-8 rounded-2xl border bg-white p-5 md:mx-8"
      aria-label="Estudio de imágenes IA"
    >
      <h2 className="mt-2 text-xl font-bold">Prepara las imágenes para IA</h2>
      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="font-semibold">1. Fotografía del ambiente</h3>
          {photoPreview ? (
            <img
              src={photoPreview}
              alt="Ambiente original para preparar la visualización"
              className="mt-3 max-h-60 w-full rounded-xl object-contain bg-slate-50"
            />
          ) : (
            <p className="mt-3 text-sm text-slate-500">
              Adjunta una foto en la visita. El nombre guardado no sustituye al
              archivo.
            </p>
          )}
          <h3 className="mt-5 font-semibold">2. Referencias visuales</h3>
          <p className="mt-1 text-sm text-slate-500">
            Hasta 6 imágenes. Se calculará su huella para evitar duplicados al
            habilitar la carga privada.
          </p>
          <label className="mt-3 block rounded-lg border border-dashed p-3">
            Elegir referencias
            <input
              type="file"
              accept="image/jpeg,image/png"
              multiple
              disabled={busy}
              onChange={(e) => {
                void add(e.target.files);
                e.target.value = "";
              }}
              className="mt-2 block w-full text-sm"
            />
          </label>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {references.map((r, i) => (
              <figure key={`${r.sha256}-${i}`}>
                <img
                  src={r.preview}
                  alt={`Referencia local ${r.name}`}
                  className="h-24 w-full rounded object-cover"
                />
                <figcaption className="truncate text-xs">{r.name}</figcaption>
                <button
                  className="text-xs underline"
                  onClick={() => {
                    URL.revokeObjectURL(r.preview);
                    setReferences((old) =>
                      old.filter((_, index) => index !== i),
                    );
                  }}
                >
                  Quitar
                </button>
              </figure>
            ))}
          </div>
        </div>
        <div>
          <label className="font-semibold">
            3. Instrucciones de intervención
            <textarea
              maxLength={2000}
              value={instructions}
              onChange={(e) => {
                setInstructions(e.target.value);
                try {
                  sessionStorage.setItem(
                    `miranda-image-plan:${visit.id}`,
                    e.target.value,
                  );
                } catch {}
              }}
              className="mt-3 block min-h-36 w-full rounded-lg border p-3 text-sm font-normal"
            />
          </label>
          <p className="mt-2 text-xs text-slate-500">
            {instructions.length}/2000 · La revisión de origen impide sustituir
            una edición más reciente.
          </p>
          <p role="status" className="mt-5 rounded-xl bg-amber-50 p-4 text-sm">
            {message}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              onClick={download}
              className="rounded-lg border p-3 text-sm"
            >
              Exportar preparación
            </button>
            <button
              disabled
              className="rounded-lg bg-slate-100 p-3 text-sm text-slate-500"
            >
              Generación aún no habilitada
            </button>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            La foto y los productos se guardan en la configuración del ambiente.
            La carga de referencias adicionales y el proveedor de generación
            siguen pendientes.
          </p>
        </div>
      </div>
    </section>
  );
}
