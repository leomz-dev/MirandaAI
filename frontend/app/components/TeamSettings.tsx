"use client";

import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { EnvelopeSimpleIcon } from "@phosphor-icons/react/dist/csr/EnvelopeSimple";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowClockwise";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { integrationRequest } from "../lib/integration";
import type { WorkspaceRole as Role } from "../../../backend/src/access";
import { Dialog } from "./Dialog";
import { EmailField, FormHeading, SearchField } from "./FormUI";
import { Icon } from "./Icon";
import { Button } from "./Button";
import styles from "../pages/settings.module.css";

export type Member = { id: string; email: string | null; role: Role; pending: boolean };
type RoleChange = { member: Member; next: Role };
type Props = {
  client: SupabaseClient;
  userId: string;
  members: Member[] | null;
  loading: boolean;
  onRefresh: () => void;
  onChange: (message: string) => void;
  onInvite: (member: Member) => void;
};

const roleNames = { administrador: "Administrador", asesor: "Asesor" };
const permissions = {
  administrador: "Puede consultar los proyectos del equipo, gestionar usuarios y publicar fichas y tarifas.",
  asesor: "Puede crear y cotizar sus propios proyectos y consultar el catálogo.",
};

export function Avatar({ member }: { member: Member }) {
  const [first, last] = (member.email || "").split("@")[0].split(/[._-]+/);
  const initials = last ? first.slice(0,1) + last.slice(0,1) : first.slice(0,2);
  return <span className={styles.avatar} data-role={member.role} aria-hidden="true">
    {initials ? initials.toLocaleUpperCase("es") : <Icon name="users"/>}
  </span>;
}

export function TeamSettings({ client, userId, members, loading, onRefresh, onChange, onInvite }: Props) {
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [change, setChange] = useState<RoleChange | null>(null);
  const rows = members?.filter(m =>
    (!filter || (filter === "pending" ? m.pending : m.role === filter)) &&
    (m.email || "Cuenta sin correo").toLowerCase().includes(search.trim().toLowerCase())
  ) ?? [];

  return (
    <section className={styles.directory} aria-label="Personas del equipo">
      <div className={styles.tools}>
        <SearchField label="Buscar por correo" placeholder="nombre@empresa.com" value={search}
          onChange={e => setSearch(e.target.value)} />
        <label className="form-field">Filtrar equipo
          <select aria-label="Filtrar equipo" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="">Todo el equipo{members && " (" + members.length + ")"}</option>
            <option value="administrador">Administradores</option>
            <option value="asesor">Asesores</option>
            <option value="pending">Invitaciones pendientes</option>
          </select>
        </label>
        <button type="button" className={styles.refresh} aria-label="Actualizar equipo" title="Actualizar equipo"
          disabled={loading} onClick={onRefresh}>
          <ArrowClockwiseIcon aria-hidden="true" size={20} />
        </button>
      </div>
      <p role="status" className={loading ? styles.empty : "sr-only"}>
        {loading ? "Actualizando equipo…" : rows.length === 1 ? "1 cuenta" : rows.length + " cuentas"}
      </p>
      {!!rows.length && <>
        <div aria-hidden="true" className={styles.columnHead}>
          <span>Cuenta</span><span>Estado</span><span>Rol</span>
        </div>
        <ul>
          {rows.map(member => (
            <li key={member.id} className={styles.person}>
              <div className={styles.identity}>
                <Avatar member={member}/>
                <div>
                  <strong>{member.email || "Cuenta sin correo"}</strong>
                  {member.id === userId && <small>Tu cuenta</small>}
                </div>
              </div>
              <div className={styles.activation}>
                <span className={member.pending ? styles.pending : styles.enabled}>
                  <Icon name={member.pending ? "clock" : "check"} size={15} />
                  {member.pending ? "Invitación pendiente" : "Activa"}
                </span>
                {member.pending && member.email && (
                  <button type="button" disabled={loading} onClick={() => onInvite(member)}
                    aria-label={"Reenviar invitación a " + member.email}>
                    <EnvelopeSimpleIcon aria-hidden="true" size={17} /> Reenviar invitación
                  </button>
                )}
              </div>
              <label className={styles.role}>
                <span>Rol</span>
                <select className="form-control" aria-label={"Rol de " + (member.email || member.id)} value={member.role} disabled={loading}
                  onChange={e => {
                    const next = e.target.value as Role;
                    if (next === member.role) return;
                    e.currentTarget.focus({ preventScroll: true });
                    setChange({ member, next });
                  }}>
                  <option value="asesor">Asesor</option>
                  <option value="administrador">Administrador</option>
                </select>
              </label>
            </li>
          ))}
        </ul>
      </>}
      {members && !loading && !rows.length && <div className={styles.empty}>
        <p>{members.length ? "No hay cuentas que coincidan con la búsqueda." : "Todavía no hay cuentas registradas."}</p>
        {(filter || search) && <Button onClick={() => { setSearch(""); setFilter(""); }}>Limpiar filtros</Button>}
      </div>}
      {change && <RoleDialog client={client} change={change} self={change.member.id === userId}
        onClose={() => setChange(null)}
        onSaved={() => {
          setChange(null);
          onChange("Rol actualizado. " + (change.member.email || "Cuenta") + " · " + roleNames[change.next]);
        }} />}
    </section>
  );
}

function RoleDialog({ client, change: { member, next }, self, onClose, onSaved }: {
  client: SupabaseClient;
  change: RoleChange;
  self: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await integrationRequest(client, "admin/users/role", { user_id: member.id, role: next }, AbortSignal.timeout(50000));
      onSaved();
    } catch (e) {
      setError(e instanceof Error && e.name === "Error" ? e.message : "No se pudo confirmar el cambio. Actualiza el equipo.");
      setBusy(false);
    }
  }
  return (
    <Dialog className="form-dialog" titleId="role-heading" onClose={() => { if (!busy) onClose(); }}>
      <div className="form-editor">
        <FormHeading context="Equipo" detail="Permisos" id="role-heading" title="Cambiar rol" onClose={onClose} busy={busy} />
        <div className="form-body form-block form-stack text-sm">
          <p>Vas a cambiar el rol de <strong>{member.email || "esta cuenta"}</strong> de {roleNames[member.role]} a <strong>{roleNames[next]}</strong>.</p>
          <p className={styles.hint}>{self ? "Perderás el acceso a Ajustes y a los proyectos del resto del equipo." : permissions[next]}</p>
          {error && <p className={styles.error} role="alert">{error}</p>}
        </div>
        <footer className="form-footer">
          <div>
            <Button disabled={busy} onClick={onClose}>Cancelar</Button>
            <Button variant="primary" disabled={busy} onClick={confirm}>{busy ? "Guardando…" : "Confirmar cambio"}</Button>
          </div>
        </footer>
      </div>
    </Dialog>
  );
}

export function InviteDialog({ client, member, onClose, onCreated }: {
  client: SupabaseClient;
  member: Member | null;
  onClose: () => void;
  onCreated: (message: string) => void;
}) {
  const [email, setEmail] = useState(member?.email ?? "");
  const [role, setRole] = useState<Role>(member?.role ?? "asesor");
  const [delivery, setDelivery] = useState("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const linkInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (link) linkInput.current?.focus();
  }, [link]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await integrationRequest<{role: Role; token?: string}>(client, "admin/users/invite",
        { email: email.trim(), role, delivery, resend: member?.id }, AbortSignal.timeout(105000));
      if (result.token) {
        const url = new URL("/", window.location.origin);
        url.hash = new URLSearchParams({ invite: result.token }).toString();
        setLink(url.href);
      } else {
        onClose();
      }
      onCreated((result.token ? "Enlace generado para " : "Invitación enviada a ") + email.trim() + " · " + roleNames[result.role]);
    } catch (err) {
      setError(err instanceof Error && err.name === "Error" ? err.message :
        "No pudimos confirmar el alta. Actualiza el equipo antes de volver a intentarlo.");
    } finally { setBusy(false); }
  }

  const title = link ? "Enlace de activación" : member ? "Reenviar invitación" : "Crear usuario";
  return (
    <Dialog className="form-dialog" titleId="invite-heading" onClose={() => { if (!busy) onClose(); }}>
      <form className="form-editor" onSubmit={link ? e => e.preventDefault() : submit}>
        <FormHeading context="Equipo" detail={link ? "Enlace" : "Invitación"} id="invite-heading"
          title={title} onClose={onClose} closeLabel="Cerrar invitación" busy={busy} />
        <div className="form-body form-block form-stack text-sm">
          {link ? <>
            <p>Comparte este enlace de un solo uso únicamente con <strong>{email}</strong>.</p>
            <label className="form-field">
              Enlace de activación
              <input readOnly value={link} ref={linkInput} onFocus={e => e.target.select()} />
            </label>
            {["localhost", "127.0.0.1"].includes(window.location.hostname) &&
              <p className={styles.hint}>Esta dirección local solo funciona en este equipo.</p>}
          </> : <>
            <EmailField label="Correo electrónico" maxLength={254} autoComplete="off" value={email}
              disabled={busy || !!member} onChange={e => setEmail(e.target.value)} />
            <div>
              <label className="form-field">Rol del usuario
                <select disabled={busy || !!member} value={role} aria-describedby="role-details"
                  onChange={e => setRole(e.target.value as Role)}>
                  <option value="asesor">Asesor</option>
                  <option value="administrador">Administrador</option>
                </select>
              </label>
              <p id="role-details" className="form-help" aria-live="polite">{permissions[role]}</p>
            </div>
            <div>
              <label className="form-field">Activación de la cuenta
                <select disabled={busy} value={delivery} aria-describedby="activation-details" onChange={e => setDelivery(e.target.value)}>
                  <option value="email">Enviar invitación por correo</option>
                  <option value="link">Generar enlace para compartir</option>
                </select>
              </label>
              <p className="form-help" id="activation-details">La persona creará su contraseña al abrir el enlace.{member && " El nuevo enlace reemplazará al anterior."}</p>
            </div>
          </>}
          {error && <p role="alert" className={styles.error}>{error}</p>}
        </div>
        <footer className="form-footer">
          <div>
            <Button type="button" disabled={busy} onClick={onClose}>{link ? "Cerrar" : "Cancelar"}</Button>
            {link ? (
              <Button type="button" variant="primary" onClick={async () => {
                try { await navigator.clipboard.writeText(link); setCopied(true); setError(""); }
                catch { setError("Selecciona el enlace y cópialo manualmente."); }
              }}>
                <CopyIcon size={18} aria-hidden="true" /> <span aria-live="polite">{copied ? "Copiado" : "Copiar enlace"}</span>
              </Button>
            ) : (
              <Button type="submit" disabled={busy} variant="primary">
                {busy ? "Procesando…" : delivery === "email" ? "Enviar invitación" : "Generar enlace"}
              </Button>
            )}
          </div>
        </footer>
      </form>
    </Dialog>
  );
}
