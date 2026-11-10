"use client";
import type { Project } from "../lib/types";
import { dateLabel } from "../lib/types";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
export function DashboardPage({
  projects,
  onCreate,
  onOpen,
  onProjects,
}: {
  projects: Project[];
  onCreate: () => void;
  onOpen: (id: string) => void;
  onProjects: () => void;
}) {
  const pending = projects.filter(
    (p) =>
      p.dirty || !p.revision || p.visits.some((v) => v.dirty || !v.revision),
  ).length;
  return (
    <div className="p-5 lg:p-8">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            Tu espacio de trabajo
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Retoma una visita o empieza el siguiente proyecto.
          </p>
        </div>
        <Button variant="primary" onClick={onCreate}>
          <Icon name="plus" size={18} />
          Nuevo proyecto
        </Button>
      </div>
      <div className="my-7 flex flex-wrap gap-x-10 gap-y-3 border-y border-slate-200 py-5 text-sm">
        <span>
          <strong className="mr-2 text-xl">{projects.length}</strong>proyectos
          cargados
        </span>
        <span>
          <strong className="mr-2 text-xl">
            {projects.reduce((n, p) => n + p.visits.length, 0)}
          </strong>
          ambientes registrados
        </span>
        <span className={pending ? "text-amber-900" : "text-slate-600"}>
          {pending
            ? `${pending} proyectos con datos pendientes de guardar`
            : "Datos de proyectos sin cambios pendientes"}
        </span>
      </div>
      <section className="surface">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold">Continúa tus proyectos</h2>
            <p className="mt-1 text-sm text-slate-600">
              Cliente, ciudad y fecha prevista de ejecución.
            </p>
          </div>
          {projects.length > 0 && (
            <Button variant="quiet" onClick={onProjects}>
              Ver todos
            </Button>
          )}
        </div>
        {projects.length ? (
          <div className="mt-5 divide-y divide-slate-200">
            {projects.slice(0, 5).map((p) => (
              <button
                key={p.id}
                onClick={() => onOpen(p.id)}
                className="flex w-full items-center gap-4 py-5 text-left hover:bg-amber-50"
              >
                <Icon name="grid" />
                <span className="min-w-0 flex-1">
                  <strong className="block truncate">{p.name}</strong>
                  <span className="mt-1 block text-sm text-slate-600">
                    {p.client} · {p.city}
                  </span>
                </span>
                <span className="hidden text-sm text-slate-600 sm:block">
                  {dateLabel(p.executionDate ?? "")}
                </span>
                <Icon name="arrow" size={18} />
              </button>
            ))}
          </div>
        ) : (
          <div className="py-12">
            <h3 className="text-lg font-semibold">
              Todo listo para tu primera visita
            </h3>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-600">
              Usa «Nuevo proyecto» para registrar al cliente y los ambientes que
              vas a intervenir. Tus proyectos guardados aparecerán aquí al
              iniciar sesión.
            </p>
          </div>
        )}
      </section>
      <section className="mt-8">
        <h2 className="text-lg font-bold">Qué puedes hacer hoy</h2>
        <div className="mt-4 grid gap-5 border-t border-slate-200 pt-5 md:grid-cols-3">
          <div>
            <h3 className="font-semibold">Registrar y guardar visitas</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Datos del cliente, medidas, condiciones y fotografía privada de
              cada ambiente.
            </p>
          </div>
          <div>
            <h3 className="font-semibold">Preparar materiales</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Consulta referencias y configura cantidades. El catálogo y sus
              tarifas siguen en revisión.
            </p>
          </div>
          <div>
            <h3 className="font-semibold">Definir la propuesta visual</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Prepara instrucciones y referencias. Renders, cálculo de precios y
              PDF aún no están habilitados.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
