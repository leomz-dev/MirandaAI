"use client";
/* eslint-disable @next/next/no-img-element -- logotipo vectorial, sin optimizador de Next. */
import { useRef, useState, type FormEvent } from "react";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/csr/LockSimple";
import { SignOutIcon } from "@phosphor-icons/react/dist/csr/SignOut";
import { ADVISOR_NAME_MAX, advisorName, advisorPhone } from "../../../backend/src/advisor";
import { dateLabel } from "../../../backend/src/quotation-format";
import type { WorkSummary } from "../../../backend/src/quotations";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { PasswordChange } from "../components/PasswordChange";
import { initials } from "../lib/account";
import { useRemoteData } from "../lib/useRemoteData";
import type { WorkspaceAccess } from "../lib/useWorkspaceAccess";
import settings from "./settings.module.css";
import styles from "./account.module.css";

export function AccountPage({ client, user, access, onSignOut, onOpenQuote }: {
  client: SupabaseClient;
  user: User;
  access: WorkspaceAccess;
  onSignOut: () => void;
  onOpenQuote: (id: string) => void;
}) {
  const { role } = access;
  const email = user.email ?? "";
  const name = advisorName(user.user_metadata?.full_name);
  return (
    <section className={settings.page} aria-labelledby="account-heading">
      <header className={settings.heading}>
        <div>
          <h1 id="account-heading">Mi cuenta</h1>
          <p>Tus datos, tu contraseña y lo que puedes hacer en el cotizador.</p>
        </div>
      </header>

      <div className={styles.cover}>
        <span className={styles.avatar} data-role={role ?? undefined} aria-hidden="true">{initials(name, email)}</span>
        <div>
          <h2>{name || email}</h2>
          {name && <p>{email}</p>}
          {role ? <span className={styles.role}>{role === "administrador" ? "Administrador" : "Asesor"}</span>
            : access.checking ? <span className={styles.role} role="status">Comprobando tu rol…</span>
              : <button type="button" className={styles.role} onClick={access.refresh}>Reintentar verificación del rol</button>}
        </div>
      </div>

      <div className={styles.layout}>
        <div className={styles.column}>
          <Profile client={client} user={user} />
          <PasswordChange client={client} email={email} />
          <section className={`${styles.panel} ${styles.row}`} aria-labelledby="account-session">
            <div>
              <h2 id="account-session">Sesión en este equipo</h2>
              <p>Ciérrala si alguien más usa este equipo. Tus proyectos se guardan solos mientras trabajas.</p>
            </div>
            <button type="button" className={styles.action} onClick={onSignOut}><SignOutIcon size={19} aria-hidden="true" /> Cerrar sesión</button>
          </section>
        </div>
        <div className={styles.column}>
          <Work client={client} onOpenQuote={onOpenQuote} />
          <Permissions access={access} />
        </div>
      </div>
    </section>
  );
}

function Profile({ client, user }: { client: SupabaseClient; user: User }) {
  const saved = { name: advisorName(user.user_metadata?.full_name), phone: advisorPhone(user.user_metadata?.phone) };
  const [name, setName] = useState(saved.name);
  const [phone, setPhone] = useState(saved.phone);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [badPhone, setBadPhone] = useState(false);
  const phoneField = useRef<HTMLInputElement>(null);
  const next = { name: advisorName(name), phone: advisorPhone(phone) };
  const changed = next.name !== saved.name || phone.trim() !== saved.phone;

  function edit(set: (value: string) => void, value: string) {
    set(value);
    setDone(false);
    setError("");
    setBadPhone(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !changed) return;
    if (phone.trim() && !next.phone) {
      setBadPhone(true);
      phoneField.current?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { error: failure } = await client.auth.updateUser({ data: { full_name: next.name || null, phone: next.phone || null } });
      if (failure) {
        setError(failure.status ? "No se pudieron guardar tus datos. Inténtalo de nuevo." : "Revisa tu conexión e inténtalo de nuevo.");
        return;
      }
      setName(next.name);
      setPhone(next.phone);
      setDone(true);
    } catch {
      setError("Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="account-profile">
      <h2 id="account-profile">Datos personales</h2>
      <p>Salen en tus cotizaciones nuevas. Las que ya emitiste no cambian.</p>
      <div className={styles.profile}>
        <form className="form-stack" onSubmit={submit}>
          <label className="form-field">Nombre y apellido
            <input name="name" autoComplete="name" maxLength={ADVISOR_NAME_MAX} value={name}
              onChange={e => edit(setName, e.target.value)} />
          </label>
          <div className="form-field">
            <label htmlFor="account-phone">Teléfono</label>
            <input ref={phoneField} id="account-phone" name="phone" type="tel" autoComplete="tel" placeholder="300 123 4567" maxLength={24}
              value={phone} aria-invalid={badPhone} aria-describedby={badPhone ? "account-phone-error" : undefined}
              onChange={e => edit(setPhone, e.target.value)} />
            {badPhone && <span id="account-phone-error" role="alert" className="form-error">Escribe un teléfono válido, por ejemplo 300 123 4567.</span>}
          </div>
          <div className={styles.buttons}>
            <Button variant="primary" type="submit" disabled={busy || !changed}>{busy ? "Guardando…" : "Guardar datos"}</Button>
            <span role="status" className={styles.done}>{done && <><Icon name="check" size={17} /> Datos guardados</>}</span>
          </div>
          {error && <p role="alert" className={styles.alert}>{error}</p>}
        </form>
        <figure className={styles.slip}>
          <div className={styles.paper}>
            <header><img src="/studio/logo.svg" alt="" /><span>Cotización</span></header>
            <dl>
              <dt>Tu asesor</dt>
              {next.name ? <>
                <dd>{next.name}</dd>
                {next.phone && <dd>{next.phone}</dd>}
              </> : <dd className={styles.blank}>Escribe tu nombre para aparecer aquí</dd>}
            </dl>
          </div>
          <figcaption>Así te verá tu cliente</figcaption>
        </figure>
      </div>
    </section>
  );
}

function Work({ client, onOpenQuote }: { client: SupabaseClient; onOpenQuote: (id: string) => void }) {
  const { data, busy, error, refresh } = useRemoteData<WorkSummary>(client, "quotations/summary", 20000);
  const latest = data?.latest;
  return (
    <section className={styles.panel} aria-labelledby="account-work">
      <h2 id="account-work">Tu trabajo</h2>
      {error ? <div role="alert" className={settings.error}>
        <span>No se pudo consultar tu trabajo.</span><Button onClick={refresh}>Reintentar</Button>
      </div> : !data ? <>
        <p role="status" className="sr-only">{busy ? "Consultando tu trabajo…" : ""}</p>
        <div className={settings.loading} aria-hidden="true"><i /><i /><i /></div>
      </> : <>
        <dl className={styles.figures}>
          <div><dt>Proyectos</dt><dd>{data.projects}</dd></div>
          <div><dt>Cotizaciones emitidas</dt><dd>{data.issued}</dd></div>
          <div><dt>Emitidas este mes</dt><dd>{data.issued_this_month}</dd></div>
        </dl>
        {latest ? <button type="button" className={styles.latest} onClick={() => onOpenQuote(latest.id)}>
          <Icon name="file" size={24} weight="duotone" />
          <span><strong>Última: {latest.folio}</strong>
            <small>{latest.client || latest.project_name}, {dateLabel(latest.issued_at)}</small></span>
          <CaretRightIcon size={18} aria-hidden="true" />
        </button> : <p>Cuando emitas tu primera cotización, la verás aquí.</p>}
      </>}
    </section>
  );
}

function Permissions({ access }: { access: WorkspaceAccess }) {
  const list: [string, boolean][] = [
    ["Crear y cotizar tus proyectos", true],
    ["Consultar el catálogo y sus precios", true],
    ["Editar fichas y precios del catálogo", access.canEditCatalog],
    ["Ver proyectos y cotizaciones del equipo", access.canReadTeam],
    ["Invitar personas y cambiar sus accesos", access.canManageSettings],
  ];
  return (
    <section className={styles.panel} aria-labelledby="account-permissions">
      <h2 id="account-permissions">Qué puedes hacer</h2>
      {access.role ? <ul className={styles.permissions}>
        {list.map(([label, allowed]) => <li key={label} data-allowed={allowed}>
          {allowed ? <Icon name="check" size={18} /> : <LockSimpleIcon size={18} aria-hidden="true" />}
          <span>{label}{!allowed && <small>Solo administradores</small>}</span>
        </li>)}
      </ul> : <p>Lo sabremos en cuanto se verifique tu rol.</p>}
    </section>
  );
}
