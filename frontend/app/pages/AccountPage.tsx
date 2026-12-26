"use client";
import type { User } from "@supabase/supabase-js";
import { Button } from "../components/Button";
import type { WorkspaceAccess } from "../lib/useWorkspaceAccess";

export function AccountPage({user, access, onSignOut}: {
  user: User;
  access: WorkspaceAccess;
  onSignOut: () => void;
}) {
  const { role } = access;
  return (
    <section className="p-5 lg:p-8">
      <h1 className="text-3xl font-bold">Mi cuenta</h1>
      <p className="mt-2 text-sm text-slate-600">Tu sesión y el alcance de tus proyectos.</p>
      <div className="surface mt-7 max-w-3xl">
        <h2 className="break-words text-lg font-semibold">{user.email}</h2>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          {access.canReadTeam
            ? "Puedes administrar el equipo y el catálogo, y consultar los proyectos y cotizaciones de todos los asesores."
            : "Puedes crear y cotizar tus proyectos y consultar las fichas del catálogo."}
        </p>
        <dl className="my-6 grid gap-3 text-sm sm:grid-cols-2">
          <dt>Rol en el espacio de trabajo</dt>
          <dd>{role === "administrador" ? "Administrador" : role === "asesor" ? "Asesor" :
            access.checking ? "Comprobando…" : <button className="underline" onClick={access.refresh}>Reintentar verificación</button>}</dd>
          <dt>Datos del proyecto</dt>
          <dd>Se guardan solos mientras trabajas</dd>
          <dt>Fichas y tarifas del catálogo</dt>
          <dd>{access.canEditCatalog ? "Edición y publicación" : "Solo lectura"}</dd>
        </dl>
        <Button onClick={onSignOut}>Cerrar sesión</Button>
      </div>
    </section>
  );
}
