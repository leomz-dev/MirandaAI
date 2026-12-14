"use client";
import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Project, Visit } from "../lib/types";
import { useCloudDraft } from "../lib/useCloudDraft";
import { FormHeading, PhotoInput } from "./FormUI";
import { Button } from "./Button";
import { Icon } from "./Icon";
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
}: {
  client: SupabaseClient;
  userId: string;
  project: Project;
  visit: Visit;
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
  useEffect(
    () => () => {
      urls.current.forEach((url) => URL.revokeObjectURL(url));
    },
    [],
  );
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
      className="form-panel"
      aria-label="Estudio de imágenes IA"
    >
      <FormHeading id="image-heading" context="Visita" detail="Visualización" title="Prepara las imágenes para IA">
        <span className="form-status"><Icon name="image" size={19} /> {references.length} de 6 referencias</span>
      </FormHeading>
      <div className="form-block">
        <p className="text-sm text-slate-600">
          Las fotos e instrucciones se guardan de forma privada. Aún no se envían al proveedor de IA.
        </p>
        {!visit.revision && (
          <p className="status-note mt-4">
            Esperando el guardado automático del ambiente para habilitar su
            preparación.
          </p>
        )}
        <div className="mt-5 grid gap-6 lg:grid-cols-2">
          <div className="min-w-0">
            <h3 className="form-caption mb-1.5">Referencias visuales privadas</h3>
            <PhotoInput label="Elegir referencias" hint="Hasta 6 imágenes JPG o PNG de 12 MB cada una"
              multiple disabled={busy || cloud.loading || !visit.revision}
              onChange={e => {
                void add(e.target.files);
                e.target.value = "";
              }} />
            <div className="mt-3 grid grid-cols-3 gap-3">
              {references.map((r, i) => (
                <figure className="min-w-0" key={r.photo_key}>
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
                    className="text-sm underline" aria-label={`Quitar referencia ${i + 1}`}
                  >
                    Quitar
                  </button>
                </figure>
              ))}
            </div>
          </div>
          <div>
            <label className="form-field">
              Instrucciones de intervención
              <textarea
                aria-label="Instrucciones de intervención"
                disabled={cloud.loading}
                value={instructions}
                maxLength={2000}
                onChange={(e) =>
                  cloud.setValue((v) => ({ ...v, instructions: e.target.value }))
                }
                placeholder="Ej. Conserva la distribución y cambia el piso por el acabado elegido."
                aria-describedby="image-limit"
              />
            </label>
            <p className="form-help text-right" id="image-limit">
              {instructions.length}/2000
            </p>
          </div>
        </div>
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
      </div>
      <footer className="form-footer">
        <p>La generación de imágenes aún no está habilitada.</p>
        <div>
          <Button onClick={download}>Exportar preparación</Button>
          <Button variant="primary" onClick={() => void cloud.save()}
            disabled={cloud.loading || cloud.saving || !cloud.dirty}>
            {cloud.saving ? "Guardando…" : "Guardar preparación ahora"}
          </Button>
        </div>
      </footer>
    </section>
  );
}
