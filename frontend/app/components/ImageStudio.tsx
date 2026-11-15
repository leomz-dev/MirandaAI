"use client";
import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Project, Visit } from "../lib/types";
import { useCloudDraft } from "../lib/useCloudDraft";
import { integrationRequest } from "../lib/integration";
type Reference = {
  name: string;
  sha256: string;
  mime_type: string;
  size_bytes: number;
  photo_key: string;
};
export function ImageStudio({
  client,
  userId,
  project,
  visit,
  photoPreview,
}: {
  client: SupabaseClient;
  userId: string;
  project: Project;
  visit: Visit;
  photoPreview: string;
}) {
  const cloud = useCloudDraft(
    client,
    "image_plan",
    visit.id,
    `miranda-image-plan-v3:${userId}:${visit.id}`,
    {
      instructions:
        "Conservar la cámara, la geometría y los elementos fuera de la zona intervenida.",
      references: [] as Reference[],
    },
    (v) => v.instructions.length <= 2000 && v.references.length <= 6,
    !!visit.revision,
  );
  const { instructions, references } = cloud.value;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const urls = useRef<string[]>([]);
  const imported = useRef(false);
  useEffect(
    () => () => {
      urls.current.forEach((url) => URL.revokeObjectURL(url));
    },
    [],
  );
  useEffect(() => {
    if (cloud.loading || imported.current) return;
    imported.current = true;
    if (cloud.revision || cloud.dirty) return;
    try {
      const old = sessionStorage.getItem(`miranda-image-plan:${visit.id}`);
      if (old) cloud.setValue((v) => ({ ...v, instructions: old }));
    } catch {}
  }, [cloud.loading]);
  async function add(files: FileList | null) {
    if (!files || busy || cloud.loading) return;
    setBusy(true);
    setMessage("Cargando referencias privadas…");
    try {
      if (references.length + files.length > 6)
        throw new Error("Máximo 6 referencias.");
      for (const file of Array.from(files)) {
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
        if (references.some((r) => r.sha256 === hash)) continue;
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
      setMessage(
        "Referencias cargadas de forma privada. Su asociación se guarda automáticamente.",
      );
    } catch (e) {
      setMessage(
        e instanceof Error
          ? e.message
          : "No se pudo cargar. Las referencias ya completadas se conservan.",
      );
    } finally {
      setBusy(false);
    }
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            {
              room_id: visit.id,
              project_id: project.id,
              status: "private_draft_not_generated",
              ...cloud.value,
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "preparacion-visualizacion.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section
      className="mx-5 mb-8 rounded-2xl border bg-white p-5 lg:mx-8"
      aria-label="Estudio de imágenes IA"
    >
      <h2 className="text-xl font-bold">Prepara las imágenes para IA</h2>
      <p className="mt-2 text-sm text-slate-600">
        Instrucciones y referencias privadas con guardado automático en
        Supabase. No se envían al proveedor de IA.
      </p>
      {!visit.revision && (
        <p className="status-note mt-4">
          Esperando el guardado automático del ambiente para habilitar su
          preparación.
        </p>
      )}
      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="font-semibold">Fotografía del ambiente</h3>
          {photoPreview ? (
            <img
              src={photoPreview}
              alt="Ambiente original"
              className="mt-3 max-h-60 w-full rounded-xl object-contain"
            />
          ) : (
            <p className="mt-3 text-sm text-slate-600">
              Carga la fotografía en la configuración de este ambiente.
            </p>
          )}
          <h3 className="mt-5 font-semibold">Referencias visuales privadas</h3>
          <p className="mt-2 text-sm text-slate-600">
            Hasta 6 imágenes JPG/PNG de 12 MB. Espera a que termine la carga
            antes de salir.
          </p>
          <label className="mt-3 block rounded-lg border border-dashed p-3">
            Elegir referencias
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png"
              disabled={busy || cloud.loading || !visit.revision}
              onChange={(e) => {
                void add(e.target.files);
                e.target.value = "";
              }}
              className="mt-2 block w-full text-sm"
            />
          </label>
          <div className="mt-3 grid grid-cols-3 gap-3">
            {references.map((r, i) => (
              <figure key={r.photo_key}>
                {previews[r.photo_key] || cloud.assets[r.photo_key] ? (
                  <img
                    src={previews[r.photo_key] || cloud.assets[r.photo_key]}
                    alt={r.name}
                    className="h-24 w-full rounded object-contain"
                  />
                ) : (
                  <p className="text-sm">Referencia privada guardada</p>
                )}
                <figcaption className="truncate text-xs">{r.name}</figcaption>
                <button
                  onClick={() =>
                    cloud.setValue((v) => ({
                      ...v,
                      references: v.references.filter((_, j) => j !== i),
                    }))
                  }
                  className="text-sm underline"
                >
                  Quitar
                </button>
              </figure>
            ))}
          </div>
        </div>
        <div>
          <label className="font-semibold">
            Instrucciones de intervención
            <textarea
              aria-label="Instrucciones de intervención"
              disabled={cloud.loading}
              value={instructions}
              maxLength={2000}
              onChange={(e) =>
                cloud.setValue((v) => ({ ...v, instructions: e.target.value }))
              }
              className="mt-3 block min-h-36 w-full rounded-lg border p-3 text-sm font-normal"
            />
          </label>
          <p className="mt-2 text-xs text-slate-600">
            {instructions.length}/2000
          </p>
          <p role="status" className="status-note mt-4">
            {cloud.message}
          </p>
          {message && (
            <p role="status" className="status-note mt-3">
              {message}
            </p>
          )}
          {cloud.conflicted && (
            <div role="alert" className="mt-3 space-y-2 text-sm">
              <p>
                Hay otra revisión en Supabase. El borrador local está
                conservado.
              </p>
              <button
                className="rounded border p-2"
                onClick={() => void cloud.resolve(true)}
              >
                Conservar mi edición sobre la última revisión
              </button>
              <button
                className="rounded border p-2"
                onClick={() => void cloud.resolve(false)}
              >
                Usar última versión de Supabase
              </button>
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              className="rounded-lg border p-3 text-sm"
              onClick={() => void cloud.save()}
              disabled={cloud.loading || cloud.saving || !cloud.dirty}
            >
              Guardar preparación ahora
            </button>
            <button
              className="rounded-lg border p-3 text-sm"
              onClick={download}
            >
              Exportar preparación
            </button>
          </div>
          <p className="mt-4 text-sm text-slate-600">
            Generación aún no habilitada: falta proveedor y aprobación de
            referencias y presupuesto.
          </p>
        </div>
      </div>
    </section>
  );
}
