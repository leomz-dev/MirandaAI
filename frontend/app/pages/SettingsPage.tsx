"use client";

import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PulseIcon } from "@phosphor-icons/react/dist/csr/Pulse";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import { ShieldCheckIcon } from "@phosphor-icons/react/dist/csr/ShieldCheck";
import { UserPlusIcon } from "@phosphor-icons/react/dist/csr/UserPlus";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { Avatar, InviteDialog, TeamSettings, type Member } from "../components/TeamSettings";
import { integrationRequest } from "../lib/integration";
import styles from "./settings.module.css";

type Props = {
  client: SupabaseClient;
  userId: string;
  teamOpen: boolean;
  onTeam: (open: boolean) => void;
  onRoleChange: () => void;
  onNavigate: (view: "Catálogo" | "Cotizaciones" | "Usuarios") => void;
};

// Each panel can retry independently. Cancel its request on navigation or refresh.
function useSettingsData<T>(client: SupabaseClient, path: "admin/users" | "capabilities", timeout: number) {
  const [data, setData] = useState<T | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const request = new AbortController();
    void integrationRequest<T>(client, path, undefined,
      AbortSignal.any([request.signal, AbortSignal.timeout(timeout)]))
      .then(value => { if (!request.signal.aborted) setData(value); })
      .catch(e => {
        if (request.signal.aborted) return;
        setError(e instanceof Error && e.name === "Error" ? e.message : "No se pudo completar la consulta.");
      })
      .finally(() => { if (!request.signal.aborted) setBusy(false); });
    return () => request.abort();
  }, [client, path, timeout, attempt]);

  function refresh() {
    setBusy(true);
    setError("");
    setAttempt(n => n + 1);
  }

  return { data, busy, error, refresh, attempt };
}

export default function SettingsPage({ client, userId, teamOpen, onTeam, onRoleChange, onNavigate }: Props) {
  const { data: members, busy: loading, error, refresh: refreshTeam } =
    useSettingsData<Member[]>(client, "admin/users", 50000);
  const [invite, setInvite] = useState<Member | "new" | null>(null);
  const [notice, setNotice] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const manage = useRef<HTMLButtonElement>(null);
  const previous = useRef(teamOpen);

  useEffect(() => {
    if (teamOpen === previous.current) return;
    previous.current = teamOpen;
    setNotice("");
    setInvite(null);
    const destination = teamOpen ? heading : manage;
    window.scrollTo({ top: 0 });
    destination.current?.focus();
  }, [teamOpen]);

  function updated(message: string) {
    setNotice(message);
    refreshTeam();
  }
  function openInvite(member: Member | "new") {
    setNotice("");
    setInvite(member);
  }
  const pending = members?.filter(m => m.pending).length ?? 0;

  return (
    <section className={styles.page} aria-labelledby="settings-heading">
      {teamOpen && <button type="button" className={styles.back} onClick={() => onTeam(false)}>
        <Icon name="back" size={18} /> Volver a ajustes
      </button>}
      <header className={styles.heading}>
        <div>
          <h1 ref={heading} tabIndex={-1} id="settings-heading">
            {teamOpen ? "Equipo y accesos" : "Ajustes del espacio"}
          </h1>
          <p>{teamOpen
            ? "Asigna roles y revisa las invitaciones de tu equipo."
            : "Administra los accesos y las herramientas del cotizador."}</p>
        </div>
        <Button variant="primary" onClick={() => openInvite("new")}>
          <UserPlusIcon size={20} aria-hidden="true" /> Crear usuario
        </Button>
      </header>

      {notice && <div role="status" className={styles.notice}>
        <Icon name="check" size={18} /><span>{notice}</span>
        <button type="button" aria-label="Descartar aviso" onClick={() => setNotice("")}><Icon name="close" size={16}/></button>
      </div>}
      {error && <div role="alert" className={styles.error}>
        <span>{error} {members && "La lista puede estar desactualizada."}</span>
        <Button onClick={refreshTeam} disabled={loading}>Reintentar</Button>
      </div>}

      {teamOpen ? (
        <TeamSettings client={client} members={members} userId={userId} loading={loading}
          onRefresh={refreshTeam} onInvite={openInvite} onChange={message => {
            onRoleChange();
            updated(message);
          }} />
      ) : (
        <div className={styles.overview}>
          <div className={styles.column}>
            <section className={styles.teamCover} aria-labelledby="settings-team">
              <h2 id="settings-team">Equipo y accesos</h2>
              <div className={styles.teamPreview}>
                {members ? <>
                  <div className={styles.faces} aria-hidden="true">
                    {members.slice(0, 3).map(m => <Avatar key={m.id} member={m} />)}
                  </div>
                  <div>
                    <strong>{members.length} {members.length === 1 ? "cuenta" : "cuentas"}</strong>
                    <p>{pending ? pending === 1 ? "1 invitación pendiente" : pending + " invitaciones pendientes"
                      : "Sin invitaciones pendientes"}</p>
                  </div>
                </> : <p role="status">{loading ? "Consultando equipo…" : "Lista no disponible"}</p>}
              </div>
              <button ref={manage} className={styles.manage} onClick={() => onTeam(true)}>
                Gestionar equipo <Icon name="arrow" size={18} />
              </button>
            </section>

            <nav className={styles.shortcuts} aria-label="Herramientas del espacio">
              <button onClick={() => onNavigate("Catálogo")}>
                <span className={styles.tile}><Icon name="box" size={24} weight="duotone" /></span>
                <span><strong>Catálogo y tarifas</strong><small>Revisa fichas, precios y publicaciones.</small></span>
                <CaretRightIcon size={18} aria-hidden="true" />
              </button>
              <button onClick={() => onNavigate("Cotizaciones")}>
                <span className={styles.tile}><Icon name="file" size={24} weight="duotone" /></span>
                <span><strong>Condiciones de cotización</strong><small>Consulta impuestos, descuentos y transporte en cada propuesta.</small></span>
                <CaretRightIcon size={18} aria-hidden="true" />
              </button>
              <button onClick={() => onNavigate("Usuarios")}>
                <span className={styles.tile}><ShieldCheckIcon size={24} weight="duotone" aria-hidden="true" /></span>
                <span><strong>Mi cuenta y permisos</strong><small>Consulta tu rol y tus permisos o cierra sesión.</small></span>
                <CaretRightIcon size={18} aria-hidden="true" />
              </button>
            </nav>
          </div>
          <Services client={client} />
        </div>
      )}
      {invite && <InviteDialog client={client} member={invite === "new" ? null : invite}
        onClose={() => setInvite(null)} onCreated={updated} />}
    </section>
  );
}

type Capabilities = Partial<Record<"drafts" | "room_photos" | "catalog_review" | "catalog" |
  "quotations" | "visual_search" | "render_jobs", boolean>>;

function ServiceRow({ name, enabled }: { name: string; enabled?: boolean }) {
  return <div>
    <dt>{name}</dt>
    <dd>
      {enabled == null ? <span className={styles.unknown}>Sin datos</span> :
        <span className={enabled ? styles.enabled : styles.pending}>
          <Icon name={enabled ? "check" : "clock"} size={15} />
          {enabled ? "Disponible" : "Pendiente"}
        </span>}
    </dd>
  </div>;
}

function Services({ client }: {client: SupabaseClient}) {
  const { data, busy, error, refresh, attempt } = useSettingsData<Capabilities>(client, "capabilities", 12000);
  const capabilities = error ? null : data;
  const aiPending = capabilities?.visual_search === false || capabilities?.render_jobs === false;
  return (
    <div className={styles.services}>
      <section aria-labelledby="settings-services">
        <div className={styles.sectionTitle}>
          <PulseIcon size={24} aria-hidden="true" />
          <h2 id="settings-services">Estado del sistema</h2>
          <button type="button" aria-label="Actualizar estado del sistema" title="Actualizar estado"
            className={styles.refresh} disabled={busy} onClick={refresh}>
            <ArrowClockwiseIcon aria-hidden="true" size={20} />
          </button>
        </div>
        <span className="sr-only" role="status">{busy ? "Comprobando funciones…" :
          !error && attempt > 0 ? "Estado del sistema actualizado." : ""}</span>
        {error ? (
          <div role="alert" className={styles.error}>
            <span>No se pudo comprobar la disponibilidad de las funciones.</span>
            <Button onClick={refresh}>Reintentar</Button>
          </div>
        ) : busy && !capabilities ? (
          <div className={styles.loading} aria-hidden="true"><i/><i/><i/><i/></div>
        ) : (
          <dl className={styles.states}>
            <ServiceRow name="Proyectos y visitas" enabled={capabilities?.drafts} />
            <ServiceRow name="Fotos privadas" enabled={capabilities?.room_photos} />
            <ServiceRow name={capabilities?.catalog ? "Catálogo publicado" : "Revisión de catálogo"}
              enabled={capabilities?.catalog || capabilities?.catalog_review} />
            <ServiceRow name="Cotizaciones y PDF" enabled={capabilities?.quotations} />
          </dl>
        )}
      </section>
      <section aria-labelledby="settings-ai">
        <div className={styles.sectionTitle}>
          <SparkleIcon size={24} weight="duotone" aria-hidden="true" />
          <h2 id="settings-ai">Inteligencia artificial</h2>
        </div>
        {busy && !capabilities ? <div className={styles.loading} aria-hidden="true"><i/><i/></div> :
          <dl className={styles.states}>
            <ServiceRow name="Búsqueda visual" enabled={capabilities?.visual_search} />
            <ServiceRow name="Generación de renders" enabled={capabilities?.render_jobs} />
          </dl>}
        {aiPending && <details className={styles.requirements}>
          <summary>Requisitos de activación <CaretDownIcon aria-hidden="true" size={16} /></summary>
          {capabilities?.visual_search === false && <p>La búsqueda visual requiere un índice de imágenes verificadas del catálogo.</p>}
          {capabilities?.render_jobs === false && <p>Para generar renders se necesita configurar el proveedor y la cola de procesamiento.</p>}
        </details>}
      </section>
    </div>
  );
}
