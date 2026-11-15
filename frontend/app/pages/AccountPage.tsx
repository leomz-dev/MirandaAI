"use client";
import { useEffect, useState } from "react";
import type { Project } from "../lib/types";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { dateLabel } from "../lib/types";
import { integrationRequest } from "../lib/integration";
import { Button } from "../components/Button";
export function AccountPage({
  user,
  client,
  settings,
  onSignOut,
}: {
  user: User;
  client: SupabaseClient;
  settings: boolean;
  onSignOut: () => void;
}) {
  const [capabilities, setCapabilities] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (settings)
      void integrationRequest<Record<string, unknown>>(client, "capabilities")
        .then(setCapabilities)
        .catch(() =>
          setError(
            "No se pudo comprobar la disponibilidad. Vuelve a abrir Ajustes para reintentar.",
          ),
        );
  }, [client, settings]);
  return (
    <section className="p-5 lg:p-8">
      <h1 className="text-3xl font-bold">
        {settings ? "Ajustes del espacio" : "Mi cuenta"}
      </h1>
      <p className="mt-2 text-sm text-slate-600">
        {settings
          ? "Disponibilidad real del entorno de desarrollo."
          : "Tu sesión y el alcance de tus proyectos."}
      </p>
      <div className="surface mt-7 max-w-3xl">
        <h2 className="break-words text-lg font-semibold">
          {settings ? "Estado de las funciones" : user.email}
        </h2>
        {settings ? (
          <>
            <p role="status" className="mt-3 text-sm">
              {error ||
                (!capabilities
                  ? "Comprobando disponibilidad…"
                  : "Comprobación del servidor completada.")}
            </p>
            {capabilities && (
              <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
                {[
                  ["Proyectos y visitas", "drafts"],
                  ["Fotos privadas de ambientes", "room_photos"],
                  ["Revisión de catálogo", "catalog_review"],
                  ["Búsqueda visual con IA", "visual_search"],
                  ["Generación de renders", "render_jobs"],
                  ["Cotizaciones y PDF", "quotations"],
                ].map(([label, key]) => (
                  <div
                    key={key}
                    className="flex justify-between gap-4 border-b py-3"
                  >
                    <dt>{label}</dt>
                    <dd className="font-semibold">
                      {capabilities[key] ? "Habilitado" : "Pendiente"}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <p className="mt-6 text-sm leading-6 text-slate-600">
              La tarifa se seleccionará por ciudad y fecha prevista de
              ejecución. El catálogo comercial, los precios y las reglas de
              cotización necesitan aprobación antes de habilitar su uso.
            </p>
          </>
        ) : (
          <>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              Esta cuenta tiene acceso a sus propios proyectos. La
              administración del equipo y los proyectos compartidos todavía no
              están habilitados.
            </p>
            <dl className="my-6 grid gap-3 text-sm sm:grid-cols-2">
              <dt>Datos del proyecto</dt>
              <dd>Guardado automático en Supabase</dd>
              <dt>Foto y selección del ambiente</dt>
              <dd>Guardado automático de la configuración</dd>
              <dt>Fichas y tarifas del catálogo</dt>
              <dd>Borrador privado en Supabase</dd>
            </dl>
            <Button onClick={onSignOut}>Cerrar sesión</Button>
          </>
        )}
      </div>
    </section>
  );
}
export function QuotesPage({
  projects,
  onOpen,
  onCreate,
  onProjects,
}: {
  projects: Project[];
  onOpen: (id: string) => void;
  onCreate: () => void;
  onProjects: () => void;
}) {
  return (
    <section className="p-5 lg:p-8">
      <h1 className="text-3xl font-bold">Preparación de cotizaciones</h1>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">
        Revisa los proyectos y su fecha prevista de ejecución. La emisión de
        cotizaciones y PDF espera la aprobación de tarifas y reglas de cálculo.
      </p>
      <div className="mt-7 grid gap-4">
        {projects.length ? (
          projects.map((p) => (
            <article
              key={p.id}
              className="surface flex flex-wrap items-center justify-between gap-4"
            >
              <div>
                <h2 className="font-bold">{p.name}</h2>
                <p className="mt-2 text-sm">
                  {p.city} · Ejecución: {dateLabel(p.executionDate ?? "")}
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  {p.visits.length} ambientes
                </p>
              </div>
              <div>
                <p className="mb-2 text-sm text-amber-900">
                  {p.executionDate
                    ? "Tarifas y cálculo pendientes"
                    : "Falta la fecha de ejecución"}
                </p>
                <Button onClick={() => onOpen(p.id)}>Revisar proyecto</Button>
              </div>
            </article>
          ))
        ) : (
          <div className="surface py-10">
            <h2 className="text-lg font-bold">Prepara primero un proyecto</h2>
            <p className="my-3 text-sm text-slate-600">
              Registra al cliente y los ambientes para organizar la futura
              cotización.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={onCreate}>
                Nuevo proyecto
              </Button>
              <Button onClick={onProjects}>Ver proyectos</Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
