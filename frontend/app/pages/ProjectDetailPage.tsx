"use client";

import type { Project, Visit } from "../lib/types";
import { dateLabel, spaces } from "../lib/types";
import { Button } from "../components/Button";
import { Icon, type IconName } from "../components/Icon";

export function ProjectDetailPage({
  project,
  visit,
  photoPreview,
  onBack,
  onAddVisit,
  onSelectVisit,
  onUpdateVisit,
  onNotice,
}: {
  project: Project;
  visit: Visit | null;
  photoPreview: string;
  onBack: () => void;
  onAddVisit: () => void;
  onSelectVisit: (id: string) => void;
  onUpdateVisit: (patch: Partial<Visit>) => void;
  onNotice: (message: string) => void;
}) {
  const done = Boolean(
    visit?.space &&
      visit.width &&
      visit.length &&
      visit.wallHeight &&
      visit.plumbing &&
      visit.floor &&
      visit.lighting &&
      photoPreview,
  );
  const card = "rounded-2xl border border-slate-200 bg-white p-4 md:p-5";
  const input =
    "mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-100";
  return (
    <div className="p-4 md:p-8">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <button
            onClick={onBack}
            className="mb-4 text-sm font-semibold text-slate-800 hover:underline"
          >
            ← Volver a proyectos
          </button>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">
            {project.name}
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            {project.client} · {project.city || "Ciudad pendiente"} · Fecha de
            cotización {dateLabel(project.date)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-3 py-1.5 text-xs font-semibold ${done ? "bg-amber-50 text-slate-800" : "bg-amber-50 text-slate-800"}`}
          >
            {done ? "Visita completa" : "Borrador"}
          </span>
          <Button
            variant="quiet"
            onClick={() =>
              document
                .querySelector('[aria-label="Estudio de imágenes IA"]')
                ?.scrollIntoView({ behavior: "smooth" })
            }
          >
            <Icon name="image" size={17} />
            Preparar visualización
          </Button>
        </div>
      </div>
      <div className="mt-6 flex items-center justify-between gap-2 overflow-x-auto rounded-xl border border-slate-200 bg-white p-3 text-xs font-semibold">
        <span className="whitespace-nowrap text-slate-800">✓ Proyecto</span>
        <span className="h-px min-w-4 flex-1 bg-amber-200" />
        <span className="whitespace-nowrap rounded-full bg-amber-400 px-3 py-1.5 text-slate-950">
          2 · Visita y ambientes
        </span>
        <span className="h-px min-w-4 flex-1 bg-slate-200" />
        <span className="whitespace-nowrap text-slate-400">
          3 · Foto y productos
        </span>
        <span className="h-px min-w-4 flex-1 bg-slate-200" />
        <span className="whitespace-nowrap text-slate-400">
          4 · Propuesta pendiente
        </span>
      </div>
      <div className="mt-6 grid items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(280px,.8fr)]">
        <section>
          <div className="mb-4 flex items-end justify-between gap-3">
            <div>
              <h2 className="mt-1 text-xl font-bold">Datos de la visita</h2>
              <p className="mt-1 text-sm text-slate-500">
                Registra las medidas y condiciones del ambiente con tu cliente.
              </p>
            </div>
            <Button className="shrink-0 px-3" onClick={onAddVisit}>
              <Icon name="plus" size={16} />
              Añadir ambiente
            </Button>
          </div>
          <div
            role="group"
            aria-label="Ambientes del proyecto"
            className="mb-3 flex gap-2 overflow-x-auto"
          >
            {project.visits.map((item, index) => (
              <button
                key={item.id}
                aria-pressed={visit?.id === item.id}
                onClick={() => onSelectVisit(item.id)}
                className={`flex shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-sm ${visit?.id === item.id ? "border-amber-300 bg-amber-50 font-semibold text-slate-900" : "border-slate-200 bg-white text-slate-600"}`}
              >
                {item.space || item.name}
                <span className="text-xs text-slate-400">
                  {String(index + 1).padStart(2, "0")}
                </span>
              </button>
            ))}
          </div>
          {visit ? (
            <>
              <div className={card}>
                <div className="mb-5">
                  <h3 className="font-bold">Información del ambiente</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Usamos estos datos para filtrar productos y preparar la
                    visualización.
                  </p>
                </div>
                <label className="block text-sm font-semibold">
                  Espacio a intervenir{" "}
                  <span className="ml-1 text-xs font-normal text-amber-700">
                    Obligatorio
                  </span>
                  <select
                    className={input}
                    value={visit.space}
                    onChange={(e) => onUpdateVisit({ space: e.target.value })}
                  >
                    <option value="">Selecciona un espacio</option>
                    {spaces.map((space) => (
                      <option key={space}>{space}</option>
                    ))}
                  </select>
                </label>
                <div className="mt-5">
                  <p className="text-sm font-semibold">
                    Dimensiones aproximadas{" "}
                    <span className="ml-1 text-xs font-normal text-slate-400">
                      Metros
                    </span>
                  </p>
                  <div className="mt-2 grid gap-3 sm:grid-cols-3">
                    {(
                      [
                        ["Ancho", "width"],
                        ["Largo", "length"],
                        ["Altura del muro", "wallHeight"],
                      ] as const
                    ).map(([label, key]) => (
                      <label key={key} className="text-xs text-slate-500">
                        {label}
                        <span className="relative block">
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            aria-invalid={Boolean(
                              visit[key] && Number(visit[key]) <= 0,
                            )}
                            aria-describedby={
                              visit[key] && Number(visit[key]) <= 0
                                ? `measure-${key}`
                                : undefined
                            }
                            placeholder="0,00"
                            value={visit[key]}
                            onChange={(e) =>
                              onUpdateVisit({ [key]: e.target.value })
                            }
                            aria-label={`${label} del espacio en metros`}
                            className={`${input} pr-9`}
                          />
                          {visit[key] && Number(visit[key]) <= 0 && (
                            <span
                              id={`measure-${key}`}
                              className="block text-sm text-red-800"
                            >
                              La medida debe ser mayor que cero.
                            </span>
                          )}
                          <span className="absolute right-3 top-3.5">m</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="my-5 border-t border-slate-100" />
                {(
                  [
                    [
                      "Puntos hidráulicos existentes",
                      "plumbing",
                      ["Sí", "No", "Modificar"],
                    ],
                    [
                      "Estado del piso actual",
                      "floor",
                      ["Bueno", "Demoler", "Sobreponer"],
                    ],
                    [
                      "Iluminación dominante",
                      "lighting",
                      ["Natural", "Cálida", "Fría"],
                    ],
                  ] as const
                ).map(([label, key, options]) => (
                  <fieldset key={key} className="mb-4 last:mb-0">
                    <legend className="mb-2 text-sm font-semibold">
                      {label}{" "}
                      <span className="ml-1 text-xs font-normal text-amber-700">
                        Obligatorio
                      </span>
                    </legend>
                    <div className="flex flex-wrap gap-2">
                      {options.map((option) => (
                        <button
                          type="button"
                          key={option}
                          aria-pressed={visit[key] === option}
                          onClick={() => onUpdateVisit({ [key]: option })}
                          className={`rounded-lg border px-3 py-2 text-sm ${visit[key] === option ? "border-amber-500 bg-amber-50 font-semibold text-slate-900" : "border-slate-200 text-slate-600 hover:border-amber-300"}`}
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </div>
              <div className={`${card} mt-3`}>
                <h3 className="font-bold">Fotografía del ambiente</h3>
                <p className="mt-2 text-sm text-slate-600">
                  La foto privada se carga y guarda en la configuración de este
                  ambiente.
                </p>
                {photoPreview && (
                  <img
                    src={photoPreview}
                    alt="Fotografía del ambiente actual"
                    className="mt-4 max-h-56 w-full rounded-lg bg-slate-50 object-contain"
                  />
                )}
                <Button
                  className="mt-4"
                  onClick={() =>
                    document
                      .querySelector(
                        '[aria-label="Configuración persistente del ambiente"]',
                      )
                      ?.scrollIntoView({ behavior: "smooth", block: "start" })
                  }
                >
                  {photoPreview
                    ? "Ver foto y productos"
                    : "Cargar fotografía privada"}
                </Button>
              </div>
            </>
          ) : (
            <div className={card}>
              No hay ambientes para mostrar. Añade un ambiente para continuar.
            </div>
          )}
        </section>
        <aside className="xl:sticky xl:top-5">
          <div className={card}>
            <div className="mt-2 flex items-start justify-between">
              <h3 className="text-lg font-bold">
                {visit?.space || "Tu ambiente"}
              </h3>
              <span className="text-xl font-bold text-slate-300">
                {String(
                  (visit
                    ? project.visits.findIndex((item) => item.id === visit.id)
                    : 0) + 1,
                ).padStart(2, "0")}
              </span>
            </div>
            <div className="my-4 border-t border-slate-100" />
            <div className="grid grid-cols-2 gap-2 text-sm">
              <span className="flex items-center gap-2 text-slate-500">
                <Icon name="ruler" size={16} />
                Medidas
              </span>
              <strong className="text-right">
                {visit?.width && visit?.length
                  ? `${visit.width} × ${visit.length} m`
                  : "Pendientes"}
              </strong>
              <span className="col-span-2 text-right text-xs text-slate-400">
                Altura de muro:{" "}
                {visit?.wallHeight ? `${visit.wallHeight} m` : "pendiente"}
              </span>
            </div>
            <div className="my-4 border-t border-slate-100" />
            <div className="grid gap-3 text-sm">
              {(
                [
                  ["Espacio definido", Boolean(visit?.space), "grid"],
                  [
                    "Medidas registradas",
                    Boolean(visit?.width && visit?.length && visit?.wallHeight),
                    "ruler",
                  ],
                  ["Fotografía adjunta", Boolean(photoPreview), "camera"],
                ] as [string, boolean, IconName][]
              ).map(([label, checked, icon]) => (
                <div
                  key={label}
                  className={`flex items-center gap-2 ${checked ? "text-slate-800" : "text-slate-400"}`}
                >
                  <span
                    className={`grid size-6 place-items-center rounded-full ${checked ? "bg-amber-50" : "bg-slate-100"}`}
                  >
                    <Icon name={checked ? "check" : icon} size={14} />
                  </span>
                  {label}
                </div>
              ))}
            </div>
            <div className="mt-4 rounded-xl bg-amber-50 p-3">
              <strong className="text-sm text-slate-900">
                Referencias en revisión
              </strong>
              <p className="mt-1 text-xs leading-5 text-slate-800/80">
                Los precios y referencias deben validarse antes de cotizar. No
                se mostrarán importes estimados.
              </p>
            </div>
            <Button
              variant="primary"
              className="mt-4 w-full justify-between"
              onClick={() =>
                document
                  .querySelector(
                    '[aria-label="Configuración persistente del ambiente"]',
                  )
                  ?.scrollIntoView({ behavior: "smooth", block: "start" })
              }
            >
              Configurar foto y productos
              <Icon name="arrow" size={17} />
            </Button>
            <p className="mt-3 text-center text-xs text-slate-400">
              Guarda los datos antes de configurar este ambiente.
            </p>
          </div>
          <div className="mt-3 rounded-xl bg-amber-50 p-4">
            <strong className="text-sm text-slate-950">
              Un buen levantamiento hace la diferencia
            </strong>
            <p className="mt-1 text-xs leading-5 text-slate-900/70">
              Confirma las medidas con tu cliente antes de continuar.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
