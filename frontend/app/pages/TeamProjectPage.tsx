"use client";

import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { formatMinor, type QuotationLine } from "../components/QuotationDocument";
import { integrationRequest } from "../lib/integration";
import { dateLabel, type Project, type Visit } from "../lib/types";

type Room = {
  room_id: string;
  photo_url: string | null;
  selection: Pick<QuotationLine, "product_id" | "sku" | "name" | "target" | "unit" | "quantity">[];
  /** Estucado y cielo raso, que no son productos del catálogo. */
  finishes?: { key: string; target: string; name: string }[];
};
type Detail = {
  rooms: Room[];
  quotations: {
    id: string;
    folio: string;
    issued_at: string;
    totals: { total_minor: string } | null;
    test_prices?: boolean;
  }[];
};
type Props = {
  client: SupabaseClient;
  project: Project;
  ownerLabel: string;
  onBack: () => void;
  onQuote: (id: string) => void;
};

const units = { m2: "m²", ml: "ml", unit: "ud." };
const meters = (value: string) => Number(value) > 0 ? Number(value).toLocaleString("es-CO") + " m" : "";

function RoomSummary({ visit, room, retry }: { visit: Visit; room?: Room; retry: () => void }) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const title = visit.space || visit.name;
  const conditions = [
    ["Ancho", meters(visit.width)],
    ["Largo", meters(visit.length)],
    ["Altura del muro", meters(visit.wallHeight)],
    ["Puntos hidráulicos", visit.plumbing],
    ["Estado del piso", visit.floor],
    ["Iluminación", visit.lighting],
  ];
  return (
    <article className="surface min-w-0">
      <header className="mb-5 flex items-center gap-3">
        <span className="rounded-lg bg-amber-50 p-2 text-amber-900"><Icon name="room" size={24} /></span>
        <div className="min-w-0">
          <h3 className="text-lg font-bold">{title}</h3>
          {visit.name !== title && <p className="text-sm text-slate-600">{visit.name}</p>}
        </div>
      </header>
      <div className="grid items-start gap-5 sm:grid-cols-3">
        {room?.photo_url && (photoFailed
          ? <Button onClick={retry}><Icon name="camera" size={18} />Volver a cargar foto</Button>
          : <img src={room.photo_url} alt={"Foto de " + title} loading="lazy"
              referrerPolicy="no-referrer" onError={() => setPhotoFailed(true)}
              className="w-full rounded-xl bg-slate-50 object-contain sm:col-start-3 sm:row-start-1 sm:max-h-64" />)}
        <div className={room?.photo_url ? "min-w-0 sm:col-span-2 sm:col-start-1 sm:row-start-1" : "min-w-0 sm:col-span-3"}>
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
            {conditions.map(([label, value]) => <div key={label}>
              <dt className="text-xs text-slate-600">{label}</dt>
              <dd className="mt-1 font-semibold">{value || "Sin registrar"}</dd>
            </div>)}
          </dl>
          <h4 className="mt-5 border-t border-slate-200 pt-4 text-sm font-bold">Materiales elegidos</h4>
          {room?.selection.length || room?.finishes?.length ? <ul className="divide-y divide-slate-100">
            {room.selection.map((line, index) => (
              <li key={line.product_id + "-" + index} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <strong>{line.name || line.sku || "Referencia sin nombre"}</strong>
                  <small className="block text-slate-600">{[line.target, line.sku].filter(Boolean).join(" · ")}</small>
                </div>
                <span className="shrink-0 font-semibold tabular-nums">{Number(line.quantity).toLocaleString("es-CO")} {units[line.unit]}</span>
              </li>
            ))}
            {room.finishes?.map(finish => <li key={finish.key} className="py-3 text-sm">
              <strong>{finish.name}</strong>
              <small className="block text-slate-600">{finish.target}</small>
            </li>)}
          </ul> : <p className="mt-2 text-sm text-slate-600">Sin materiales guardados.</p>}
        </div>
      </div>
    </article>
  );
}

export function TeamProjectPage({ client, project, ownerLabel, onBack, onQuote }: Props) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  function retry() {
    setError("");
    setDetail(null);
    setAttempt(n => n + 1);
  }
  useEffect(() => {
    const request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(30000)]);
    void integrationRequest<Detail>(client, "admin/workspace/projects/" + encodeURIComponent(project.id), undefined, signal)
      .then(data => { if (!request.signal.aborted) setDetail(data); })
      .catch(() => {
        if (!request.signal.aborted) setError("No se pudieron consultar los ambientes y las cotizaciones de este proyecto.");
      });
    return () => request.abort();
  }, [client, project.id, attempt]);

  const summary = [
    ["Cliente", project.client],
    ["Ciudad", project.city],
    ["Fecha de visita", dateLabel(project.date)],
    ["Ejecución prevista", dateLabel(project.executionDate ?? "")],
  ];
  return (
    <section className="project-directory [overflow-wrap:anywhere]" aria-labelledby="team-project-heading">
      <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-2 text-sm font-semibold hover:underline">
        <Icon name="back" size={18} />Volver
      </button>
      <header className="rounded-2xl bg-miranda-sidebar p-5 text-white sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 id="team-project-heading" className="text-3xl font-bold"><span className="text-white">{project.name}</span></h1>
          <span className="rounded-full bg-amber-100 px-3 py-1.5 text-xs font-bold text-slate-900">Solo lectura</span>
        </div>
        <p className="mt-2 flex items-center gap-2 text-sm text-slate-100">
          <Icon name="users" size={18} className="shrink-0 text-amber-400" />Responsable · {ownerLabel}
        </p>
        <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-white/20 pt-5 text-sm xl:grid-cols-4">
          {summary.map(([label, value]) => <div key={label}>
            <dt className="text-xs text-slate-300">{label}</dt>
            <dd className="mt-1 font-semibold">{value || "Sin registrar"}</dd>
          </div>)}
        </dl>
      </header>
      {error ? <div role="alert" className="surface mt-5 flex flex-wrap items-center justify-between gap-3 text-sm">
        {error}<Button onClick={retry}>Reintentar</Button>
      </div> : !detail ? <p role="status" className="mt-5 text-sm">Consultando ambientes y cotizaciones…</p> : <>
        <section aria-labelledby="team-quotes-heading" className="mt-7">
          <h2 id="team-quotes-heading" className="mb-3 text-xl font-bold">Cotizaciones emitidas</h2>
          {detail.quotations.length ? <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {detail.quotations.map(quote => (
              <button key={quote.id} type="button" className="project-line" onClick={() => onQuote(quote.id)}>
                <span className="project-identity"><Icon name="file" size={22} /><strong>{quote.folio}</strong></span>
                <time dateTime={quote.issued_at}>{dateLabel(quote.issued_at.slice(0, 10))}</time>
                <span className="font-semibold tabular-nums">{quote.totals ? formatMinor(quote.totals.total_minor, 0, "COP") : "Total no disponible"}{quote.test_prices && " · Precios de prueba"}</span>
                <span className="project-resume">Ver propuesta <Icon name="arrow" size={16} /></span>
              </button>
            ))}
          </div> : <p className="text-sm text-slate-600">Este proyecto aún no tiene cotizaciones emitidas.</p>}
        </section>
        <section aria-labelledby="team-rooms-heading" className="mt-7">
          <h2 id="team-rooms-heading" className="mb-3 text-xl font-bold">Ambientes ({project.visits.length})</h2>
          <div className="grid gap-4">
            {project.visits.map(visit => <RoomSummary key={visit.id} visit={visit}
              room={detail.rooms.find(room => room.room_id === visit.id)} retry={retry} />)}
            {!project.visits.length && <p className="text-sm text-slate-600">Sin ambientes registrados.</p>}
          </div>
        </section>
      </>}
    </section>
  );
}
