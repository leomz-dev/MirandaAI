"use client";
import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dateLabel } from "../lib/types";
import { OwnerFilter } from "../components/OwnerFilter";
import { ownerLabel, readTeamPages, type DirectoryProject, type Owner } from "../lib/teamDirectory";
import type { projectProgress } from "../lib/project-progress";
import { errorCode, errorText, integrationRequest } from "../lib/integration";
import { OfficialPdf } from "../components/OfficialPdf";
import { QuotationDocument, formatMinor, type QuotationSnapshot } from "../components/QuotationDocument";
import { Icon } from "../components/Icon";
import { SearchField } from "../components/FormUI";
import { Button } from "../components/Button";

type Summary = { id: string; folio: string; issued_at: string; totals: {total_minor: string} | null; test_prices?: boolean };
type Entry = Summary & { project: Pick<DirectoryProject,"name"|"city"|"client"|"ownerLabel"|"ownerId"> };
type TeamEntry = Summary & Owner & {project_name: string; client: string; city: string};
type Document = QuotationSnapshot & Summary & { owner_email?: string | null };
type Props = { client: SupabaseClient; projects: DirectoryProject[]; team: boolean; progressOf: (project: DirectoryProject) => ReturnType<typeof projectProgress>; onOpen: (id: string) => void; onCreate: () => void };
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();

const documentPath = (team: boolean, id: string) => (team ? "admin/workspace/quotations/" : "quotations/") + encodeURIComponent(id);

export function QuotesPage({client, projects, team, progressOf, onOpen, onCreate}: Props) {
  const params = () => new URLSearchParams(window.location.search);
  const [issued,setIssued] = useState(() => params().get("quotesTab") === "issued" || !!params().get("folio"));
  const [query,setQuery] = useState(() => params().get("quotesSearch") ?? "");
  const [id,setId] = useState(() => params().get("folio"));
  const [responsible, setResponsible] = useState("");
  const [result,setRecord] = useState<Document | null>(null);
  const [entries,setEntries] = useState<Entry[]>([]);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState("");
  const [attempt,retry] = useState(0);
  function update(key: string, value: string, push = false) {
    const url = new URL(window.location.href);
    if (value) url.searchParams.set(key,value); else url.searchParams.delete(key);
    if (push) window.history.pushState(window.history.state,"",url);
    else window.history.replaceState(window.history.state,"",url);
  }
  useEffect(() => {
    function restore() {
      setId(params().get("folio")); setQuery(params().get("quotesSearch") ?? "");
      setIssued(params().get("quotesTab") === "issued" || !!params().get("folio"));
    }
    window.addEventListener("popstate",restore);
    return () => window.removeEventListener("popstate",restore);
  },[]);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setError(""); setRecord(null); setEntries([]);
    if (!issued && !id) return;
    setLoading(true);
    async function load() {
      try {
        if (id) {
          if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("El enlace de la cotización no es válido.");
          const doc = await integrationRequest<Document>(client, documentPath(team, id), undefined,
            AbortSignal.any([controller.signal, AbortSignal.timeout(40000)]));
          if (active) setRecord(doc);
        } else if (team) {
          const rows = await readTeamPages<TeamEntry>(client, "quotations", controller.signal);
          if (active) setEntries(rows.map(row => ({
            ...row, project: { name:row.project_name, client:row.client, city:row.city,
              ownerId:row.owner_id, ownerLabel:ownerLabel(row) },
          })));
        } else {
          const batches = await Promise.allSettled(projects.filter(p=>p.revision).map(async project => {
            const rows: Summary[] = [];
            for (let offset = 0; active; offset += 50) {
              const page = await integrationRequest<Summary[]>(client, "quotations?project_id=" + project.id + (offset ? "&offset=" + offset : ""));
              rows.push(...page);
              if (page.length < 50) break;
            }
            return rows.map(row => ({...row,project}));
          }));
          if (!active) return;
          setEntries(batches.flatMap(b=>b.status === "fulfilled" ? b.value : []).sort((a,b)=>b.issued_at.localeCompare(a.issued_at)));
          if (batches.some(b=>b.status === "rejected")) setError("Falta cargar parte del historial.");
        }
      } catch (e) {
        // Sin conexión no se sabe si la cuenta puede verla: solo lo dice el servidor.
        if (active) setError(id && /NOT_FOUND$|REVOKED$|ADMIN_REQUIRED$|^INVALID/.test(errorCode(e)) ? "La propuesta no está disponible para esta cuenta."
          : errorText(e, id ? "No se pudo abrir la cotización." : "No se pudo cargar el historial de cotizaciones."));
      }
      finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active=false; controller.abort(); };
  },[client, projects, team, issued, id, attempt]);
  const record = result?.id === id ? result : null;
  const matches = (...fields: string[]) => normalize(fields.join(" ")).includes(normalize(query.trim()));
  const owners = new Map<string,string>();
  for (const p of [...projects, ...entries.map(e=>e.project)]) {
    if (p.ownerId && p.ownerLabel) owners.set(p.ownerId, p.ownerLabel);
  }
  const selected = team && owners.has(responsible) ? responsible : "";
  const visible = (p: Entry["project"], folio = "") =>
    (!selected || p.ownerId === selected) && matches(p.name,p.client,p.city,p.ownerLabel ?? "",folio);
  const list = projects.filter(p => visible(p));
  const docs = entries.filter(e => visible(e.project, e.folio));
  const feedback = error && <div role="alert" className="quote-feedback">{error} <Button onClick={()=>retry(n=>n+1)}>Reintentar</Button></div>;
  if (id) return <section className="quote-hub">
    <div className="quote-tools no-print"><Button onClick={()=>{update("folio","");setId(null);}}><Icon name="back"/> Volver a cotizaciones</Button>
    {record && <OfficialPdf client={client} path={documentPath(team, record.id)} variant="primary"/>}</div>
    {team && record?.owner_email && <p className="no-print mb-4 break-words text-sm text-slate-600">Responsable · {record.owner_email}</p>}
    {feedback}{loading && <p role="status">Abriendo propuesta…</p>}
    {record && <QuotationDocument snapshot={record} folio={record.folio} issuedAt={record.issued_at}/>}
  </section>;
  return <section className="project-directory quote-directory">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div><h1 className="mt-2 text-3xl font-bold">Cotizaciones</h1><p className="mt-2 text-sm text-slate-500">{team ? "Prepara tus propuestas y consulta las cotizaciones de todo el equipo." : "Prepara una propuesta o consulta las cotizaciones emitidas a tus clientes."}</p></div>
      <Button variant="primary" onClick={onCreate}><Icon name="plus" size={18}/> Nuevo proyecto</Button>
    </div>
    <div className="directory-filters mt-7">
      <SearchField label="Buscar cotizaciones"
        placeholder={team ? "Cliente, proyecto, asesor o número" : issued ? "Cliente, proyecto o número" : "Proyecto, cliente o ciudad"}
        value={query} onChange={e => { setQuery(e.target.value); update("quotesSearch", e.target.value); }} />
      {team && <OwnerFilter owners={owners} value={selected} onChange={setResponsible} />}
      <span role="status">{issued ? `${docs.length} ${docs.length === 1 ? "cotización" : "cotizaciones"}` : `${list.length} ${list.length === 1 ? "proyecto" : "proyectos"}`}</span>
    </div>
    <div className="quote-switch mt-4" role="group" aria-label="Vista de cotizaciones">{["Por preparar","Emitidas"].map((label,i)=><button key={label} aria-pressed={issued===Boolean(i)} onClick={()=>{setIssued(Boolean(i));update("quotesTab",i?"issued":"");}}>{label}</button>)}</div>
    <section className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="project-columns" aria-hidden="true"><span>{issued ? "Número y proyecto" : "Proyecto y cliente"}</span><span>{issued ? "Fecha de emisión" : "Ejecución prevista"}</span><span>{issued ? "Total" : "Avance"}</span><span/></div>
      {issued && feedback}
      {issued && loading ? <p role="status" className="quote-empty">Consultando propuestas…</p> :
        issued ? docs.map(e=><button key={e.id} className="project-line" onClick={()=>{update("folio",e.id,true);setId(e.id);}}>
          <span className="project-identity"><Icon name="file" size={22}/><span><strong>{e.folio}</strong><small>{[e.project.client,e.project.name].filter(Boolean).join(" · ")}</small>{e.project.ownerLabel && <small>{e.project.ownerLabel}</small>}</span></span>
          <time dateTime={e.issued_at}>{dateLabel(e.issued_at)}</time>
          <span className="quote-amount">{e.totals && formatMinor(e.totals.total_minor,0,"COP")}{e.test_prices && <small>Precios de prueba</small>}</span>
          <span className="project-resume">Ver propuesta <Icon name="arrow" size={16}/></span></button>) :
        list.map(p=><button key={p.id} className="project-line" onClick={()=>onOpen(p.id)}>
          <span className="project-identity"><Icon name="grid" size={22}/><span><strong>{p.name}</strong><small>{[p.client,p.city].filter(Boolean).join(" · ")}</small>{p.ownerLabel && <small>{p.ownerLabel}</small>}</span></span>
          <time dateTime={p.executionDate || undefined}>{dateLabel(p.executionDate ?? "")}</time><span className="project-progress">{progressOf(p).label}</span>
          <span className="project-resume">{p.readOnly ? "Ver proyecto" : "Preparar propuesta"} <Icon name="arrow" size={16}/></span></button>)}
      {!(issued && loading) && !(issued ? docs.length : list.length) && !(issued && error) && <div className="quote-empty"><Icon name={issued?"file":"grid"} size={32}/><h2>{query || selected?"Sin coincidencias":issued?"Todavía no hay propuestas emitidas":"Crea tu primer proyecto"}</h2><p>{query || selected?"Prueba con otro término o cambia el responsable.":issued?"Las propuestas aparecerán aquí al emitirlas.":"Registra el cliente y sus ambientes para empezar a cotizar."}</p></div>}
    </section></section>;
}
