"use client";

import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FloppyDiskIcon } from "@phosphor-icons/react/dist/csr/FloppyDisk";
import { UsersThreeIcon } from "@phosphor-icons/react/dist/csr/UsersThree";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { roomHeadings } from "../../../backend/src/catalog-taxonomy";
import { Button } from "./Button";
import { detailFields, ErrorSummary, PriceFields, ReferencePhoto, useCatalogForm } from "./CatalogFormParts";
import { DeleteReference } from "./DeleteReference";
import { Dialog } from "./Dialog";
import { FormHeading, PhotoInput } from "./FormUI";
import { errorCode, errorText, integrationRequest, outcomeText } from "../lib/integration";
import { knownCategory, nextCode, referenceIssues, sameDetails, toggleSpace, type CatalogReference, type CodeEntry, type ReferenceDetails } from "../lib/catalog-reference";
import { priceIssues, samePrices, type Price } from "../lib/price-form";
import { cities } from "../lib/types";
import styles from "./CatalogEditor.module.css";

type Draft = { details: ReferenceDetails; prices: Price[] };
const blank: Draft = {
  details: { sku: "", name: "", category: "", material: "", finish: "", dimensions: "", spaces: ["Todos"] }, prices: [],
};
const path = "admin/catalog/references";
const same = (a: Draft, b: Draft) => sameDetails(a.details, b.details) && samePrices(a.prices, b.prices);

/** Ficha de una referencia creada en la aplicación. Todo lo que se guarda aquí es de todo el equipo. */
export function ReferenceEditor({ id, client, onClose, onSaved, onDeleted }: {
  /** Sin él se crea una nueva. */
  id?: string;
  client: SupabaseClient;
  onClose: () => void;
  onSaved: (reference: CatalogReference) => void;
  onDeleted: () => void;
}) {
  const [codes, setCodes] = useState<CodeEntry[] | null>(null);
  /** Lo guardado: aquí empiezan los cambios. */
  const [saved, setSaved] = useState<CatalogReference | null>(null);
  const [draft, setDraft] = useState<Draft>(blank);
  /** Código escrito a mano. Mientras no lo haya, sigue a la categoría. */
  const [ownCode, setOwnCode] = useState<string | null>(null);
  const [photo, setPhoto] = useState<{ file: File; url: string; key?: string } | null>(null);
  const [photoIssue, setPhotoIssue] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [other, setOther] = useState<CatalogReference | null>(null);
  const request = useRef(crypto.randomUUID());

  const loading = !codes || (!!id && !saved);
  const details = { ...draft.details, sku: id ? saved?.details.sku ?? "" : ownCode ?? nextCode(draft.details.category, codes ?? []) };
  const issues = { ...referenceIssues(details, id ? null : codes ?? []), ...priceIssues(draft.prices, cities) };
  const errors = Object.keys(issues);
  const form = useCatalogForm(issues);
  const changed = !!photo || ownCode !== null || !same(draft, saved ?? blank);
  const categories = [...new Set((codes ?? []).map((entry) => entry.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));

  useEffect(() => {
    let active = true;
    setLoadError("");
    Promise.all([
      integrationRequest<{ codes: CodeEntry[] }>(client, path),
      id ? integrationRequest<CatalogReference>(client, `${path}?id=${encodeURIComponent(id)}`) : null,
    ]).then(([list, reference]) => {
      if (!active) return;
      setCodes(list.codes);
      if (reference) {
        setSaved(reference);
        setDraft(reference);
      }
    }, (e) => { if (active) setLoadError(errorText(e, "No se pudo abrir la ficha.")); });
    return () => { active = false; };
  }, [client, id, attempt]);

  useEffect(() => {
    // Con los campos ya activos: uno desactivado no recibe el cursor.
    if (!loading) form.focus("name");
    // El formulario cambia en cada dibujo; solo importa cuándo termina de cargar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  const preview = photo?.url;
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  useEffect(() => {
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  function patch(change: Partial<ReferenceDetails>) {
    setLeaving(false);
    setDraft((d) => ({ ...d, details: { ...d.details, ...change } }));
  }

  function choose(file?: File) {
    if (!file) return;
    if (!["image/jpeg", "image/png"].includes(file.type) || !file.size || file.size > 12582912)
      return setPhotoIssue("Usa una foto JPG o PNG de hasta 12 MB.");
    setPhotoIssue("");
    setLeaving(false);
    setPhoto({ file, url: URL.createObjectURL(file) });
  }

  function close() {
    if (saving) return;
    if (!changed) return onClose();
    setLeaving(true);
    form.focus("stay");
  }

  async function send(current: NonNullable<typeof photo>) {
    if (current.key) return current.key;
    const intent = await integrationRequest<{ photo_key: string; upload_url: string }>(client, `${path}/photo`,
      { mime_type: current.file.type, size_bytes: current.file.size });
    const sent = await fetch(intent.upload_url, {
      method: "PUT", headers: { "Content-Type": current.file.type }, body: current.file, signal: AbortSignal.timeout(60000),
    }).catch(() => null);
    if (!sent?.ok) throw new Error("La foto no se pudo subir. Vuelve a pulsar «Guardar».");
    setPhoto((p) => (p === current ? { ...p, key: intent.photo_key } : p));
    return intent.photo_key;
  }

  async function submit() {
    if (loading || saving || other || (id && !changed)) return;
    form.setSubmitted(true);
    setLeaving(false);
    if (errors.length) return form.focus(errors.length > 1 ? "errors" : errors[0]);
    setSaving(true);
    setError("");
    const mine = { details: { ...details, category: knownCategory(details.category, codes!) }, prices: draft.prices };
    try {
      const photo_key = photo ? await send(photo) : undefined;
      onSaved(await integrationRequest<CatalogReference>(client, path, {
        ...(id ? { id, expected_version: saved!.version } : { request_id: request.current }),
        ...mine, ...(photo_key ? { photo_key } : {}),
      }, AbortSignal.timeout(60000)));
    } catch (e) {
      const code = errorCode(e);
      // Pudo guardarse sin que llegara la respuesta, o pudo cambiarla otra persona: se mira qué hay ahora.
      const latest = id && ["OFFLINE", "REFERENCE_CONFLICT", "BACKEND_UNAVAILABLE"].includes(code)
        ? await integrationRequest<CatalogReference>(client, `${path}?id=${encodeURIComponent(id)}`).catch(() => null) : null;
      if (latest && latest.version !== saved!.version) {
        if (same(latest, mine)) return onSaved(latest);
        setOther(latest);
        form.focus("other");
      } else {
        setError(outcomeText(e, "No hubo respuesta y no sabemos si quedó guardada. Vuelve a pulsar «Guardar»: no se repite."));
        if (code === "REFERENCE_CODE_CONFLICT")
          void integrationRequest<{ codes: CodeEntry[] }>(client, path).then((list) => setCodes(list.codes), () => {});
        form.focus("save-error");
      }
      setSaving(false);
    }
  }

  const status = loading ? (loadError ? "No se pudo abrir la ficha." : "Abriendo la ficha…")
    : saving ? "Guardando para todo el equipo…"
    : form.submitted && errors.length ? "Revisa los campos marcados para guardar."
    : id && !changed ? "Sin cambios por guardar."
    : !draft.prices.length ? "Sin precio aparece en el catálogo, pero no se puede cotizar."
    : "Al guardar, la ve y la cotiza todo el equipo.";
  const code = form.field("sku", "Código");

  return (
    <Dialog className="form-dialog form-dialog-catalog" titleId="reference-title" onClose={close}>
      <form ref={form.formRef} className="form-editor" noValidate aria-busy={loading || saving}
        onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <FormHeading id="reference-title" title={id ? "Editar ficha y precios" : "Nueva referencia"} context="Catálogo"
          detail={details.sku || "Sin código"} closeLabel="Cerrar editor" busy={saving} onClose={close} />
        <div className="form-body">
          <ErrorSummary form={form} issues={issues} />
          {loadError && <div role="alert" className={styles.alert}>
            <p>{loadError}</p>
            <Button type="button" className="mt-3" onClick={() => setAttempt((n) => n + 1)}>Reintentar</Button>
          </div>}
          <fieldset className={styles.details} disabled={loading || saving}>
            <legend className="sr-only">Datos del producto</legend>
            <div className={styles.photoColumn}>
              <ReferencePhoto key={preview} product={{ ...details, images: preview ? [{ url: preview }] : saved?.images }} />
              <PhotoInput label={preview || saved?.images.length ? "Cambiar foto" : "Subir foto"} hint="Opcional. JPG o PNG, hasta 12 MB"
                aria-describedby={photoIssue ? "catalog-photo-error" : undefined}
                onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
              {photoIssue && <span id="catalog-photo-error" role="alert" className="form-error">{photoIssue}</span>}
              {photo && <button type="button" className={styles.link} onClick={() => setPhoto(null)}>Quitar esta foto</button>}
            </div>
            <div className={styles.fields}>
              {detailFields.map(([key, label, placeholder]) => {
                const input = form.field(key, label, key === "name" || key === "category");
                return <div className="form-field" key={key}>
                  {input.label}
                  <input {...input.attrs} maxLength={500} placeholder={placeholder} value={draft.details[key]}
                    list={key === "category" ? "catalog-categories" : undefined} autoComplete="off"
                    onChange={(e) => patch({ [key]: e.target.value })}
                    onBlur={() => { input.attrs.onBlur(); if (key === "category") patch({ category: knownCategory(draft.details.category, codes ?? []) }); }} />
                  {input.hint}
                </div>;
              })}
              <datalist id="catalog-categories">{categories.map((name) => <option key={name} value={name} />)}</datalist>
              {!id && <div className="form-field">
                {code.label}
                <input {...code.attrs} maxLength={40} autoComplete="off" placeholder="Elige antes la categoría" value={details.sku}
                  onChange={(e) => { setLeaving(false); setOwnCode(e.target.value.toUpperCase()); }} />
                {code.hint || <span className="form-help">{ownCode === null && "Es una sugerencia. "}Después de crear la referencia no se puede cambiar.</span>}
              </div>}
              <fieldset className={styles.spaces}>
                <legend>Ambientes donde se ofrece</legend>
                {["Todos", ...roomHeadings].map((space) => <label key={space}>
                  <input type="checkbox" checked={draft.details.spaces.includes(space)}
                    onChange={() => patch({ spaces: toggleSpace(draft.details.spaces, space) })} />
                  {space}
                </label>)}
              </fieldset>
              <p className={`form-help ${styles.note}`}>La ficha, la foto y los precios son para todo el equipo.</p>
            </div>
          </fieldset>

          <PriceFields prices={draft.prices} form={form} disabled={loading || saving}
            edit={(change) => { setLeaving(false); setDraft((d) => ({ ...d, prices: change(d.prices) })); }}
            help="Por ciudad y fecha de ejecución. Puedes añadirlos ahora o después.">
            {!loading && !draft.prices.length && <p className={styles.empty}>Sin precio, esta referencia no se puede cotizar. Añade una vigencia cuando lo tengas.</p>}
          </PriceFields>

          {id && saved && <DeleteReference id={id} name={saved.details.name} client={client} disabled={saving} onDeleted={onDeleted} />}

          {error && <div id="catalog-save-error" tabIndex={-1} role="alert" className={styles.alert}><p>{error}</p></div>}
          {other && <div id="catalog-other" tabIndex={-1} role="alert" className={styles.alert}>
            <strong>Hay dos versiones de esta ficha</strong>
            <p>Otra persona la cambió mientras la editabas. Elige con cuál seguir.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" onClick={() => { setSaved(other); setOther(null); form.focus("name"); }}>Dejar lo de esta pantalla</Button>
              <Button type="button" onClick={() => { setSaved(other); setDraft(other); setPhoto(null); setOther(null); form.focus("name"); }}>Usar lo guardado</Button>
            </div>
          </div>}
          {leaving && <div role="alert" className={styles.alert}>
            <strong>¿Cerrar sin guardar?</strong>
            <p>{id ? "Se pierden los cambios que hiciste." : "La referencia no se crea y se pierde lo que escribiste."}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button id="catalog-stay" type="button" onClick={() => setLeaving(false)}>Seguir editando</Button>
              <Button type="button" onClick={onClose}>Cerrar sin guardar</Button>
            </div>
          </div>}
        </div>
        <footer className="form-footer">
          <p role="status" aria-atomic="true">
            {error || loadError || other || (form.submitted && errors.length) ? <WarningCircleIcon aria-hidden size={20} /> : <UsersThreeIcon aria-hidden size={20} />}
            {status}
          </p>
          <div>
            <Button type="button" disabled={saving} onClick={close}>Cerrar</Button>
            <Button type="submit" variant="primary" disabled={loading || saving || !!other || (!!id && !changed)}>
              <FloppyDiskIcon aria-hidden size={18} /> {saving ? "Guardando…" : id ? "Guardar" : "Crear referencia"}
            </Button>
          </div>
        </footer>
      </form>
    </Dialog>
  );
}
