"use client";

import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FloppyDiskIcon } from "@phosphor-icons/react/dist/csr/FloppyDisk";
import { UsersThreeIcon } from "@phosphor-icons/react/dist/csr/UsersThree";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { Button } from "./Button";
import { ErrorSummary, useCatalogForm } from "./CatalogFormParts";
import { DecimalInput } from "./DecimalInput";
import { Dialog } from "./Dialog";
import { FormHeading, PhotoInput } from "./FormUI";
import { draftOf, knownNames, sameDraft, sameName, unitIssues, type ManagedUnit, type UnitDraft } from "../lib/builder-units";
import { errorCode, errorText, integrationRequest, outcomeText, sendFile } from "../lib/integration";
import { openPlan, planTypes, type PlanSource } from "../lib/plan-file";
import { areaLabel, usePlanUrl } from "../lib/useProjectTypes";
import formStyles from "./CatalogEditor.module.css";
import styles from "./BuilderUnits.module.css";

export const unitsPath = "admin/catalog/builder-units";
type Plan = { source: PlanSource; page: number; file: File; url: string; key?: string };
/** Opción de la lista para escribir una que no está. */
const NEW_BUILDER = "+";
/** El servidor guarda el plano con el nombre de la subida. */
const keptAs = (key?: string) => key && `${key.split("/").at(-1)!.split(".")[0]}.webp`;

/** Ficha de un metraje de constructora: nombres, metraje y plano. Sin `unit` crea uno en revisión. */
export function BuilderUnitEditor({ client, units, unit, onClose, onSaved }: {
  client: SupabaseClient;
  units: ManagedUnit[];
  unit?: ManagedUnit;
  onClose: () => void;
  onSaved: (unit: ManagedUnit) => void;
}) {
  /** Lo guardado: aquí empiezan los cambios. */
  const [saved, setSaved] = useState(unit);
  const [draft, setDraft] = useState<UnitDraft>(() => draftOf(unit));
  const [plan, setPlan] = useState<Plan | null>(null);
  const [reading, setReading] = useState(false);
  const [planIssue, setPlanIssue] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [other, setOther] = useState<ManagedUnit | null>(null);
  const request = useRef(crypto.randomUUID());
  /** Solo cuenta la última lectura pedida: un PDF grande tarda y se puede elegir otro archivo mientras tanto. */
  const reads = useRef(0);
  const current = useRef<Plan | null>(null);
  const { url: savedPlan, failed: planFailed } = usePlanUrl(saved?.plan_path);

  const issues = unitIssues(draft, units, saved);
  const errors = Object.keys(issues);
  const form = useCatalogForm(issues);
  const changed = !!plan || !sameDraft(draft, draftOf(saved));
  const known = knownNames(draft, units);
  const siblings = (same: (other: ManagedUnit) => boolean) => units.filter(same).length;
  const ofBuilder = saved ? siblings((u) => sameName(u.builder, saved.builder)) : 0;
  const ofProject = saved ? siblings((u) => u.project_id === saved.project_id) : 0;
  const locked = !!saved?.projects;
  /** Los proyectos de clientes guardan su constructora: el proyecto ya no puede pasar a otra. */
  const builderLocked = !!saved && units.some((u) => u.project_id === saved.project_id && u.projects > 0);
  const moving = !!saved && draft.builder_as !== "renamed" && !!draft.builder.trim() && !sameName(draft.builder, saved.builder);

  useEffect(() => {
    current.current = plan;
  }, [plan]);
  useEffect(() => () => {
    reads.current += 1;
    current.current?.source.close();
    if (current.current) URL.revokeObjectURL(current.current.url);
  }, []);
  useEffect(() => {
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  function patch(change: Partial<UnitDraft>) {
    setLeaving(false);
    setDraft((d) => ({ ...d, ...change }));
  }

  function replacePlan(next: Plan | null) {
    if (plan) {
      URL.revokeObjectURL(plan.url);
      if (plan.source !== next?.source) plan.source.close();
    }
    setPlan(next);
  }

  /** Abre un archivo, o pasa a otra página del que ya está abierto. */
  async function read(open: () => Promise<PlanSource>, page: number) {
    const turn = ++reads.current;
    setReading(true);
    setPlanIssue("");
    setLeaving(false);
    let source: PlanSource | undefined;
    try {
      source = await open();
      const file = await source.image(page);
      if (turn !== reads.current) {
        if (source !== current.current?.source) source.close();
        return;
      }
      replacePlan({ source, page, file, url: URL.createObjectURL(file) });
    } catch (e) {
      if (source && source !== current.current?.source) source.close();
      if (turn === reads.current) setPlanIssue(errorText(e, "No se pudo abrir ese archivo. Prueba con una captura del plano."));
    }
    if (turn === reads.current) setReading(false);
  }

  function close() {
    if (saving) return;
    if (!changed && !reading) return onClose();
    setLeaving(true);
    form.focus("stay");
  }

  async function submit() {
    if (saving || reading || other || (saved && !changed)) return;
    form.setSubmitted(true);
    setLeaving(false);
    if (errors.length) return form.focus(errors.length > 1 ? "errors" : errors[0]);
    setSaving(true);
    setError("");
    const mine = { builder: draft.builder, project: draft.project, area_m2: Number(draft.area), plan_label: draft.plan_label };
    let key = plan?.key;
    /** Quedó guardado lo que hay en pantalla. Al crear, o al elegir otra constructora, un nombre que ya existía se conserva como estaba escrito. */
    const isMine = (latest: ManagedUnit) => sameDraft(draftOf(latest), {
      ...draft,
      builder: draft.builder_as !== "renamed" && sameName(latest.builder, draft.builder) ? latest.builder : draft.builder,
      project: !saved && sameName(latest.project, draft.project) ? latest.project : draft.project,
    }) && (!key || latest.plan_path === keptAs(key));
    const save = async (target: object) => (await integrationRequest<{ unit: ManagedUnit }>(client, unitsPath,
      { ...target, ...mine, ...(key ? { plan_key: key } : {}) }, AbortSignal.timeout(60000))).unit;
    try {
      if (plan && !key) {
        key = await sendFile(client, `${unitsPath}/plan`, plan.file, "El plano no se pudo subir. Vuelve a pulsar «Guardar».");
        setPlan((p) => (p?.file === plan.file ? { ...p, key } : p));
      }
      let result = await save(saved ? { id: saved.id, expected_version: saved.version, change_builder: draft.builder_as !== "renamed" } : { request_id: request.current });
      // Un intento anterior sí se guardó, sin que llegara la respuesta, y después se corrigió algo aquí. Se crea de nuevo:
      // corregir ese borrador cambiaría el nombre de la constructora o del proyecto en sus otros metrajes.
      if (!saved && !isMine(result)) {
        await integrationRequest(client, `${unitsPath}/state`, { id: result.id, action: "discard" }, AbortSignal.timeout(20000));
        request.current = crypto.randomUUID();
        result = await save({ request_id: request.current });
      }
      onSaved(result);
    } catch (e) {
      const code = errorCode(e);
      // Pudo guardarse sin que llegara la respuesta, o pudo cambiarla otra persona: se mira qué hay ahora.
      const latest = saved && ["OFFLINE", "BUILDER_UNIT_CONFLICT", "BACKEND_UNAVAILABLE", "ADMIN_BACKEND_UNAVAILABLE"].includes(code)
        ? await integrationRequest<{ units: ManagedUnit[] }>(client, unitsPath).then((r) => r.units.find((u) => u.id === saved.id), () => undefined) : undefined;
      if (latest && latest.version !== saved!.version) {
        if (isMine(latest)) return onSaved(latest);
        setOther(latest);
        form.focus("other");
      } else {
        // Ese archivo no sirvió: al reintentar se sube otra vez.
        if (code === "INVALID_PLAN_IMAGE") setPlan((p) => p && { ...p, key: undefined });
        setError(outcomeText(e, "No hubo respuesta y no sabemos si quedó guardado. Vuelve a pulsar «Guardar»: no se repite."));
        form.focus("save-error");
      }
      setSaving(false);
    }
  }

  const status = saving ? "Guardando…"
    : reading ? "Leyendo el plano…"
    : form.submitted && errors.length ? "Revisa los campos marcados para guardar."
    : saved && !changed ? "Sin cambios por guardar."
    : saved && saved.state !== "review" ? "Al guardar, el cambio lo ve todo el equipo."
    : "Queda en revisión: el equipo no lo ve hasta que lo publiques.";
  const preview = plan?.url ?? savedPlan;
  const builder = form.field("builder", draft.builder_as === "renamed" ? "Nombre de la constructora" : "Constructora");
  const newBuilder = form.field("newBuilder", "Nombre de la nueva constructora");
  const project = form.field("project", "Proyecto");
  const area = form.field("area", "Metraje");
  const label = form.field("label", "Referencia del plano", false);
  const names = (list: string[]) => [...new Set(list)];
  const movesTo = saved && `Al guardar, ${saved.project} pasa a ${known.builder ?? draft.builder.trim()}${ofProject > 1 ? ` con sus ${ofProject} metrajes` : ""}.`;

  return (
    <Dialog className="form-dialog form-dialog-catalog" titleId="unit-title" onClose={close}>
      <form ref={form.formRef} className="form-editor" noValidate aria-busy={saving || reading}
        onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <FormHeading id="unit-title" title={saved ? "Editar datos y plano" : "Nuevo proyecto de obra gris"} context="Obra gris"
          detail={saved ? `${saved.project} · ${areaLabel(saved.area_m2)}` : "En revisión"} closeLabel="Cerrar ficha" busy={saving} onClose={close} />
        <div className="form-body">
          <ErrorSummary form={form} issues={issues} />
          <fieldset className={styles.sheet} disabled={saving || !!other}>
            <legend className="sr-only">Datos del apartamento</legend>
            <div className={styles.data}>
              <div className="form-field">
                {builder.label}
                {draft.builder_as === "renamed"
                  ? <input {...builder.attrs} maxLength={160} autoComplete="off" value={draft.builder} onChange={(e) => patch({ builder: e.target.value })} />
                  : <select {...builder.attrs} disabled={builderLocked} value={draft.builder_as === "new" ? NEW_BUILDER : draft.builder}
                    onChange={({ target: { value } }) => patch(value === NEW_BUILDER ? { builder: "", builder_as: "new" } : { builder: value, builder_as: "listed" })}>
                    <option value="" disabled>Elige la constructora</option>
                    {names([...units.map((u) => u.builder), ...(saved ? [saved.builder] : [])]).map((name) => <option key={name}>{name}</option>)}
                    <option value={NEW_BUILDER}>Nueva constructora…</option>
                  </select>}
                {builder.hint || <span className="form-help">{draft.builder_as === "renamed"
                  ? ofBuilder > 1 && `Se corrige en los ${ofBuilder} metrajes de esta constructora.`
                  : builderLocked ? "No puede pasar a otra constructora: este proyecto ya lo usan clientes."
                  : moving && draft.builder_as === "listed" && movesTo}</span>}
                {saved && !moving && draft.builder_as !== "new" && <button type="button" className={formStyles.link} onClick={() => {
                  patch({ builder: saved.builder, builder_as: draft.builder_as === "renamed" ? "listed" : "renamed" });
                  form.focus("builder");
                }}>{draft.builder_as === "renamed" ? "Dejar el nombre como estaba" : "Corregir el nombre"}</button>}
              </div>
              {draft.builder_as === "new" && <div className="form-field">
                {newBuilder.label}
                <input {...newBuilder.attrs} maxLength={160} autoComplete="off" value={draft.builder} onChange={(e) => patch({ builder: e.target.value })} />
                {newBuilder.hint || <span className="form-help">{saved ? moving && movesTo
                  : known.builder && `Se agrega a ${known.builder}, que ya existe.`}</span>}
              </div>}
              <div className="form-field">
                {project.label}
                <input {...project.attrs} maxLength={160} autoComplete="off" list="unit-projects" placeholder="Nombre del conjunto o la torre"
                  value={draft.project} onChange={(e) => patch({ project: e.target.value })} />
                {project.hint || <span className="form-help">{saved
                  ? ofProject > 1 && draft.project !== saved.project && `El nombre cambia en los ${ofProject} metrajes de este proyecto.`
                  : known.project && `Se agrega otro metraje a ${known.project}.`}</span>}
              </div>
              <div className="form-field">
                {area.label}
                <span className="form-affix">
                  <DecimalInput {...area.attrs} disabled={locked} placeholder="Ej. 56" value={draft.area} onChange={(value) => patch({ area: value })} />
                  <span aria-hidden>m²</span>
                </span>
                {area.hint || <span className="form-help">{locked
                  ? "No se puede cambiar: ya lo usan proyectos de clientes. Para otro metraje, crea uno nuevo."
                  : "El área con la que se cierra el precio del apartamento."}</span>}
              </div>
              <div className="form-field">
                <label htmlFor={label.attrs.id}>Referencia del plano <span className="form-optional">(opcional)</span></label>
                <input {...label.attrs} maxLength={160} autoComplete="off" placeholder="Ej. Apartamento tipo A"
                  value={draft.plan_label} onChange={(e) => patch({ plan_label: e.target.value })} />
              </div>
              <datalist id="unit-projects">{names(units.filter((u) => sameName(u.builder, draft.builder)).map((u) => u.project)).map((name) => <option key={name} value={name} />)}</datalist>
            </div>
            <div className={styles.planField}>
              <h3 className="form-subtitle">Plano del apartamento</h3>
              {preview
                // eslint-disable-next-line @next/next/no-img-element -- es una imagen local o un enlace firmado y temporal
                ? <img className={styles.preview} src={preview} alt={plan ? "Plano que vas a subir" : "Plano actual"} />
                : <p className="builder-plan-empty">{reading ? "Leyendo el plano…" : planFailed ? "No se pudo cargar el plano actual."
                  : saved?.plan_path ? "Cargando plano…" : "Sin plano todavía. Puedes subirlo ahora o después."}</p>}
              {plan && plan.source.pages > 1 && <label className="form-field">Página del PDF
                <select value={plan.page} disabled={reading} onChange={(e) => { const page = Number(e.target.value); void read(async () => plan.source, page); }}>
                  {Array.from({ length: plan.source.pages }, (_, i) => <option key={i} value={i + 1}>{i + 1} de {plan.source.pages}</option>)}
                </select>
              </label>}
              <PhotoInput label={preview ? "Cambiar plano" : "Subir plano"} hint="Foto, captura o PDF" accept={planTypes}
                aria-describedby={planIssue ? "unit-plan-error" : undefined}
                onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void read(() => openPlan(file), 1); }} />
              {planIssue && <span id="unit-plan-error" role="alert" className="form-error">{planIssue}</span>}
              {plan && !!saved?.zones && <p className="form-help">Con otro plano, las zonas ya marcadas dejan de valer: tendrás que marcarlas de nuevo.</p>}
              {plan && <button type="button" className={formStyles.link} onClick={() => replacePlan(null)}>{saved?.plan_path ? "Dejar el plano actual" : "Quitar este plano"}</button>}
            </div>
          </fieldset>

          {error && <div id="catalog-save-error" tabIndex={-1} role="alert" className={formStyles.alert}><p>{error}</p></div>}
          {other && <div id="catalog-other" tabIndex={-1} role="alert" className={formStyles.alert}>
            <strong>Hay dos versiones de estos datos</strong>
            <p>Otra persona los cambió mientras los editabas: {other.builder} · {other.project} · {areaLabel(other.area_m2)}. Elige con cuáles seguir.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" onClick={() => {
                // Si aquí no se tocó la constructora, vale la que puso la otra persona: la de antes ya no existe con ese nombre.
                if (draft.builder === saved?.builder) patch({ builder: other.builder });
                setSaved(other); setOther(null); form.focus("builder");
              }}>Dejar lo de esta pantalla</Button>
              <Button type="button" onClick={() => { setSaved(other); setDraft(draftOf(other)); replacePlan(null); setOther(null); form.focus("builder"); }}>Usar lo guardado</Button>
            </div>
          </div>}
          {leaving && <div role="alert" className={formStyles.alert}>
            <strong>¿Cerrar sin guardar?</strong>
            <p>{saved ? "Se pierden los cambios que hiciste." : "El proyecto no se crea y se pierde lo que escribiste."}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button id="catalog-stay" type="button" onClick={() => setLeaving(false)}>Seguir editando</Button>
              <Button type="button" onClick={onClose}>Cerrar sin guardar</Button>
            </div>
          </div>}
        </div>
        <footer className="form-footer">
          <p role="status" aria-atomic="true">
            {error || other || (form.submitted && errors.length) ? <WarningCircleIcon aria-hidden size={20} /> : <UsersThreeIcon aria-hidden size={20} />}
            {status}
          </p>
          <div>
            <Button type="button" disabled={saving} onClick={close}>Cerrar</Button>
            <Button type="submit" variant="primary" disabled={saving || reading || !!other || (!!saved && !changed)}>
              <FloppyDiskIcon aria-hidden size={18} /> {saving ? "Guardando…" : saved ? "Guardar" : "Guardar y seguir"}
            </Button>
          </div>
        </footer>
      </form>
    </Dialog>
  );
}
