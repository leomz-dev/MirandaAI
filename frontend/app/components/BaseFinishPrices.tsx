"use client";

import { useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FloppyDiskIcon } from "@phosphor-icons/react/dist/csr/FloppyDisk";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { UsersThreeIcon } from "@phosphor-icons/react/dist/csr/UsersThree";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { baseFinishes } from "../../../backend/src/general-prices";
import { projectTypes, type ProjectType } from "../../../backend/src/project-scope";
import { Button } from "./Button";
import { MoneyInput, useCatalogForm } from "./CatalogFormParts";
import { Dialog } from "./Dialog";
import { FormHeading } from "./FormUI";
import { Icon } from "./Icon";
import { currentPeriod, finishKey, periodIssues, sameBasePrices, toPeriods, toPrices, type Amount, type BasePrice, type Period } from "../lib/base-finishes";
import { errorCode, errorText, integrationRequest, outcomeText } from "../lib/integration";
import { shiftDate } from "../lib/price-form";
import { cities, dateLabel } from "../lib/types";
import { areaLabel, useBuilders } from "../lib/useProjectTypes";
import styles from "./CatalogEditor.module.css";

type Saved = { version: string; prices: BasePrice[] };
const path = "admin/catalog/base-finishes";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
const periodLabel = ({ valid_from, valid_until }: Period) =>
  valid_from && valid_until ? `${dateLabel(valid_from)} al ${dateLabel(shiftDate(valid_until, -1))}` : "Nueva, sin fechas";

/** Precios de los acabados que no son una referencia: por m² en Remodelación y por metraje en Obra gris. Son de todo el equipo. */
export function BaseFinishPrices({ client, area: startArea, onClose }: {
  client: SupabaseClient;
  /** Abre en Obra gris con este metraje. */
  area?: number;
  onClose: () => void;
}) {
  const { catalog, failed } = useBuilders(true);
  const areas = useMemo(() => [...new Set([...(startArea ? [startArea] : []), ...(catalog?.units ?? []).map((unit) => unit.area_m2)])].sort((a, b) => a - b), [catalog, startArea]);
  const [type, setType] = useState<ProjectType>(startArea ? "obra_gris" : "remodelacion");
  const [city, setCity] = useState(cities[0]);
  const [chosenArea, setChosenArea] = useState<number | null>(startArea ?? null);
  const byArea = type === "obra_gris";
  const area = byArea ? chosenArea ?? areas[0] ?? null : null;
  const ready = !byArea || area !== null;

  /** Lo que usan hoy las cotizaciones: aquí empiezan los cambios. */
  const [saved, setSaved] = useState<Saved | null>(null);
  const [periods, setPeriods] = useState<Period[]>([]);
  const [selected, setSelected] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [other, setOther] = useState<Saved | null>(null);
  /** Lo que se quería hacer y descartaría los cambios. */
  const [leaving, setLeaving] = useState<{ go: () => void } | null>(null);

  const prices = toPrices(periods);
  const changed = !!saved && !sameBasePrices(prices, saved.prices);
  const issues = periodIssues(periods);
  const form = useCatalogForm(issues);
  const period = periods[selected];
  const finishes = baseFinishes(type);
  const headings = [...new Set(finishes.map((finish) => finish.heading))];
  const projects = catalog?.units.filter((unit) => unit.area_m2 === area)
    .map((unit) => catalog.projects.find((project) => project.id === unit.builder_project_id)?.name).filter(Boolean).join(", ");
  const url = `${path}?city=${encodeURIComponent(city)}${area === null ? "" : `&area=${area}`}`;

  function show(value: Saved, keep?: Period) {
    const next = toPeriods(value.prices);
    const same = next.findIndex((p) => p.valid_from === keep?.valid_from && p.valid_until === keep.valid_until);
    setSaved(value);
    setPeriods(next);
    setSelected(same === -1 ? currentPeriod(next, today()) : same);
    setOther(null);
    form.setSubmitted(false);
    form.untouch();
  }

  useEffect(() => {
    setSaved(null);
    setPeriods([]);
    setLoadError("");
    setError("");
    setOther(null);
    setDone(false);
    if (!ready) return;
    let active = true;
    integrationRequest<Saved>(client, url).then(
      (value) => { if (active) show(value); },
      (e) => { if (active) setLoadError(errorText(e, "No se pudieron consultar estos precios.")); },
    );
    return () => { active = false; };
    // `show` cambia en cada dibujo; solo importa de qué ciudad y metraje son los precios.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, url, ready, attempt]);

  useEffect(() => {
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  /** El control usado desaparece o se bloquea. Se mueve el foco en el acto: un cuadro después ya podría estar en otro precio. */
  const focusNow = (id: string) => form.formRef.current?.querySelector<HTMLElement>(`#catalog-${id}`)?.focus({ preventScroll: true });

  /** Cambiar de lista o cerrar descarta lo que no se ha guardado: antes se pregunta. */
  function leave(go: () => void) {
    if (saving) return;
    if (!changed) return go();
    setLeaving({ go });
    form.focus("stay");
  }

  function edit(change: (periods: Period[]) => Period[]) {
    setLeaving(null);
    setDone(false);
    setPeriods(change);
  }
  const patchPeriod = (patch: Partial<Period>) => edit((list) => list.map((p, i) => (i === selected ? { ...p, ...patch } : p)));
  const patchAmount = (key: string, amount: Amount) => patchPeriod({ amounts: { ...period.amounts, [key]: amount } });

  function addPeriod() {
    edit((list) => [...list, { valid_from: list.at(-1)?.valid_until ?? "", valid_until: "", amounts: {} }]);
    setSelected(periods.length);
    form.untouch();
    form.focus(`${periods.length}-from`);
  }

  function removePeriod() {
    edit((list) => list.filter((_, i) => i !== selected));
    setSelected(Math.max(0, selected - 1));
    form.untouch();
    focusNow("base-prices");
  }

  async function submit() {
    if (!saved || !changed || saving || other) return;
    form.setSubmitted(true);
    setLeaving(null);
    const [first] = Object.keys(issues);
    if (first) {
      setSelected(Number(first.split("-")[0]));
      return form.focus(first);
    }
    setSaving(true);
    setError("");
    const finish = (value: Saved) => {
      show(value, period);
      setDone(true);
      focusNow("base-prices");
    };
    try {
      finish(await integrationRequest<Saved>(client, path, { city, area_m2: area, expected_version: saved.version, prices }, AbortSignal.timeout(20000)));
    } catch (e) {
      // Pudo guardarse sin que llegara la respuesta, o pudo cambiarlos otra persona: se mira qué hay ahora.
      const latest = ["OFFLINE", "CATALOG_PRICES_CONFLICT", "BACKEND_UNAVAILABLE", "ADMIN_BACKEND_UNAVAILABLE"].includes(errorCode(e))
        ? await integrationRequest<Saved>(client, url).catch(() => null) : null;
      if (latest && sameBasePrices(latest.prices, prices)) finish(latest);
      else if (latest && latest.version !== saved.version) {
        setOther(latest);
        form.focus("other");
      } else {
        setError(outcomeText(e, "No hubo respuesta y no sabemos si los precios quedaron guardados. Vuelve a pulsar «Guardar»."));
        form.focus("save-error");
      }
    }
    setSaving(false);
  }

  const lost = (saved?.prices.length ?? 0) - prices.length;
  const status = !ready ? (failed ? "No se pudieron consultar los metrajes." : "Consultando los metrajes…")
    : !saved ? (loadError ? "No se pudieron consultar los precios." : "Consultando los precios…")
    : saving ? "Guardando precios…"
    : form.submitted && Object.keys(issues).length ? "Revisa los campos marcados para guardar."
    : changed && lost > 0 ? `Al guardar ${lost === 1 ? "se quita 1 precio" : `se quitan ${lost} precios`}. Sin precio, un acabado no se puede cotizar.`
    : changed ? "Estos precios todavía no se usan en las cotizaciones. Pulsa «Guardar»."
    : done ? "Precios guardados: las cotizaciones ya los usan."
    : "Sin cambios por guardar.";
  const from = form.field(`${selected}-from`, "Desde");
  const until = form.field(`${selected}-until`, "Hasta (incluido)");

  return (
    <Dialog className="form-dialog form-dialog-catalog" titleId="base-finishes-title" onClose={() => leave(onClose)}>
      <form ref={form.formRef} className="form-editor" noValidate aria-busy={(ready && !saved && !loadError) || saving}
        onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <FormHeading id="base-finishes-title" title="Precios de acabados base" context="Catálogo" detail="Precios"
          closeLabel="Cerrar precios" busy={saving} onClose={() => leave(onClose)} />
        <div className="form-body">
          <fieldset className={styles.sheet} disabled={saving || !!other}>
            <legend className="sr-only">Qué precios quieres ver</legend>
            <div role="group" aria-label="Tipo de proyecto" className={styles.types}>
              {projectTypes.map(({ id, label }) => <button key={id} type="button" aria-pressed={type === id}
                onClick={() => { if (type !== id) leave(() => setType(id)); }}>{label}</button>)}
            </div>
            <label className="form-field">Ciudad
              <select value={city} onChange={(e) => { const next = e.target.value; leave(() => setCity(next)); }}>
                {cities.map((name) => <option key={name}>{name}</option>)}
              </select>
            </label>
            {byArea && <label className="form-field">Metraje
              <select value={area ?? ""} disabled={!areas.length} onChange={(e) => { const next = Number(e.target.value); leave(() => setChosenArea(next)); }}>
                {!areas.length && <option value="">Sin metrajes</option>}
                {areas.map((size) => <option key={size} value={size}>{areaLabel(size)}</option>)}
              </select>
            </label>}
            <p className="form-help">{!byArea ? "El piso y el enchape no están aquí: se cobran con el precio de su referencia en el catálogo."
              : projects ? `Un solo precio para todo el apartamento, con cualquier referencia. Se usa en ${projects}.`
                : "Un solo precio para todo el apartamento, con cualquier referencia."}</p>
          </fieldset>

          {byArea && failed && <div role="alert" className={styles.alert}><p>No se pudieron consultar los metrajes. Cierra esta ventana y vuelve a abrirla.</p></div>}
          {loadError && <div role="alert" className={styles.alert}>
            <p>{loadError}</p>
            <Button type="button" className="mt-3" onClick={() => setAttempt((n) => n + 1)}>Reintentar</Button>
          </div>}

          <fieldset className={styles.prices} disabled={!saved || saving || !!other} aria-labelledby="catalog-base-prices">
            <div className={styles.priceHeading}>
              <div>
                <h3 id="catalog-base-prices" tabIndex={-1}><TagIcon aria-hidden size={21} /> Precios a todo costo</h3>
                <p>{byArea ? "Por todo el apartamento" : "Por metro cuadrado (m²)"}, según la fecha de ejecución.</p>
              </div>
              <button type="button" onClick={addPeriod}><Icon name="plus" size={18} /> Añadir vigencia</button>
            </div>
            {ready && !saved && !loadError && <p role="status" className={styles.empty}>Consultando los precios…</p>}
            {saved && !period && <p className={styles.empty}>Aún no hay precios{byArea ? " para este metraje" : ""} en {city}: estos acabados no se pueden cotizar. Añade una vigencia.</p>}
            {period && <>
              <div className={styles.period}>
                {periods.length > 1 && <label className="form-field">Vigencia
                  <select value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
                    {periods.map((p, i) => <option key={i} value={i}>{periodLabel(p)}</option>)}
                  </select>
                </label>}
                <div className="form-field">
                  {from.label}
                  <input {...from.attrs} type="date" value={period.valid_from} onChange={(e) => patchPeriod({ valid_from: e.target.value })} />
                  {from.hint}
                </div>
                <div className="form-field">
                  {until.label}
                  <input {...until.attrs} type="date" min={period.valid_from} value={shiftDate(period.valid_until, -1)}
                    onChange={(e) => patchPeriod({ valid_until: shiftDate(e.target.value, 1) })} />
                  {until.hint}
                </div>
                <button type="button" className={styles.link} onClick={removePeriod}>Quitar esta vigencia</button>
              </div>
              <div className={styles.finishes}>
                {headings.map((heading) => <fieldset key={heading}>
                  <legend>{heading}</legend>
                  {finishes.filter((finish) => finish.heading === heading).map((finish) => {
                    const key = finishKey(finish);
                    const amount = period.amounts[key];
                    const input = form.field(`${selected}-${key}`, finish.label, false);
                    return <div className={`form-field ${styles.finish}`} key={`${selected}-${key}`}>
                      {input.label}
                      <MoneyInput attrs={input.attrs} placeholder="Sin precio" value={amount?.amount_cop ?? ""}
                        onChange={(amount_cop) => patchAmount(key, { amount_cop })} />
                      {input.hint}
                      {amount?.test && !!amount.amount_cop && <p className={styles.test}>Precio de prueba
                        <button type="button" aria-label={`Es el precio real: ${heading}, ${finish.label}`} onClick={() => {
                          patchAmount(key, { amount_cop: amount.amount_cop });
                          focusNow(`${selected}-${key}`);
                        }}>Es el precio real</button>
                      </p>}
                    </div>;
                  })}
                  {byArea && heading === "Paredes" && <p className="form-help">La pintura se suma siempre que el apartamento lleve estucado.</p>}
                </fieldset>)}
              </div>
            </>}
          </fieldset>

          {error && <div id="catalog-save-error" tabIndex={-1} role="alert" className={styles.alert}><p>{error}</p></div>}
          {other && <div id="catalog-other" tabIndex={-1} role="alert" className={styles.alert}>
            <strong>Hay dos versiones de estos precios</strong>
            <p>Otra persona los cambió mientras los editabas. Elige con cuáles seguir.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" onClick={() => { setSaved(other); setOther(null); focusNow("base-prices"); }}>Dejar lo de esta pantalla</Button>
              <Button type="button" onClick={() => { show(other, period); focusNow("base-prices"); }}>Usar lo guardado</Button>
            </div>
          </div>}
          {leaving && <div role="alert" className={styles.alert}>
            <strong>¿Seguir sin guardar?</strong>
            <p>Se pierden los precios que cambiaste en esta lista.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button id="catalog-stay" type="button" onClick={() => { setLeaving(null); focusNow("base-prices"); }}>Seguir editando</Button>
              <Button type="button" onClick={() => { setLeaving(null); leaving.go(); }}>Descartar mis cambios</Button>
            </div>
          </div>}
        </div>
        <footer className="form-footer">
          <p role="status" aria-atomic="true">
            {error || loadError || other || (byArea && failed) || (form.submitted && Object.keys(issues).length)
              ? <WarningCircleIcon aria-hidden size={20} /> : <UsersThreeIcon aria-hidden size={20} />}
            {status}
          </p>
          <div>
            <Button type="button" disabled={saving} onClick={() => leave(onClose)}>Cerrar</Button>
            <Button type="submit" variant="primary" disabled={!changed || saving || !!other}>
              <FloppyDiskIcon aria-hidden size={18} /> {saving ? "Guardando…" : "Guardar"}
            </Button>
          </div>
        </footer>
      </form>
    </Dialog>
  );
}
