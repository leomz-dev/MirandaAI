"use client";
/* eslint-disable @next/next/no-img-element -- fotos firmadas de Supabase, sin optimizador de Next. */
import { useRef, useState, type ReactNode } from "react";
import type { Project } from "../lib/types";
import { dateLabel } from "../lib/types";
import { finishCount, roomSubtotals, type ProposalItem, type ProposalRoom } from "../lib/useProposal";
import { Dialog } from "./Dialog";
import { Icon } from "./Icon";
import { Button } from "./Button";
import { formatMinor, type QuotationSnapshot } from "./QuotationDocument";

type Props = {
  project: Project;
  rooms: ProposalRoom[];
  /** Cotización calculada; nula cuando se presenta sin precios. */
  snapshot: QuotationSnapshot | null;
  /** Obra gris: muros, pintura, piso y cielo raso tienen precio cerrado por metraje. */
  area?: string;
  folio?: string;
  pdfUrl?: string | null;
  busy: boolean;
  message: string;
  onIssue?: () => void;
  onClose: () => void;
};

function Photo({ src, alt, className = "" }: { src: string | null; alt: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  return src && !broken
    ? <img className={className} src={src} alt={alt} onError={() => setBroken(true)} />
    : <span className={`proposal-no-photo ${className}`}><Icon name="image" size={28} weight="duotone" /><span>Sin fotografía</span></span>;
}

function Finish({ item }: { item: ProposalItem }) {
  return <li className="proposal-finish">
    <Photo src={item.image} alt="" className="proposal-finish-photo" />
    <span>
      <small>{item.target}</small>
      <strong>{item.name}</strong>
      {item.detail && <span>{item.detail}</span>}
    </span>
  </li>;
}

export function ProposalPresentation({ project, rooms, snapshot, area, folio, pdfUrl, busy, message, onIssue, onClose }: Props) {
  const [index, setIndex] = useState(0);
  const start = useRef<number | null>(null);
  const money = (minor: string | bigint) => snapshot
    ? formatMinor(String(minor), snapshot.minor_unit_scale, snapshot.currency) : "";
  const split = snapshot ? roomSubtotals(rooms, snapshot) : null;
  // Un ambiente sin productos con tarifa no vale $ 0: su valor está por confirmar.
  const roomAmount = (room: ProposalRoom) => !room.items.length && room.unpriced.length ? "Por confirmar"
    : money(split?.totals.get(room.id) ?? BigInt(0));
  const unpriced = [...new Set(rooms.flatMap(r => r.unpriced))].sort().reverse();
  const shown = rooms.filter(r => finishCount(r) || r.photo);
  const gallery = rooms.flatMap(r => r.items.map(i => i.image)).filter((s): s is string => !!s);
  const cover = [...new Set(gallery)].slice(0, 3);

  const slides: { label: string; body: ReactNode }[] = [
    {
      label: "Portada",
      body: <div className="proposal-cover">
        <div className="proposal-cover-text">
          <img src="/studio/logo.svg" alt="Miranda Innovación" className="proposal-logo" />
          <p>Propuesta de acabados para</p>
          <h2 id="proposal-title">{project.client || project.name}</h2>
          <dl>
            <div><dt>Proyecto</dt><dd>{project.name}</dd></div>
            {project.city && <div><dt>Ciudad</dt><dd>{project.city}</dd></div>}
            {project.executionDate && <div><dt>Ejecución prevista</dt><dd>{dateLabel(project.executionDate)}</dd></div>}
            {area && <div><dt>Apartamento</dt><dd>{area}</dd></div>}
          </dl>
        </div>
        <div className={`proposal-mosaic proposal-mosaic--${cover.length || 1}`} aria-hidden>
          {(cover.length ? cover : ["/studio/hero.webp"]).map(src => <img key={src} src={src} alt="" />)}
        </div>
      </div>,
    },
    ...shown.map(room => ({
      label: room.name,
      body: <div className="proposal-room">
        <figure className="proposal-room-photo">
          <Photo src={room.photo ?? room.items.find(i => i.image)?.image ?? null}
            alt={room.photo ? `Foto actual de ${room.name}` : `Acabado elegido para ${room.name}`} />
          {room.photo && <figcaption>Así está hoy</figcaption>}
        </figure>
        <div className="proposal-room-detail">
          <h2>{room.name}</h2>
          <p>{finishCount(room) ? `${finishCount(room)} ${finishCount(room) === 1 ? "acabado elegido" : "acabados elegidos"}` : "Sin acabados elegidos todavía"}</p>
          <ul className="proposal-finishes">
            {room.items.map((item, i) => <Finish key={item.product_id + i} item={item} />)}
            {room.wall && <li className="proposal-finish proposal-finish--plain">
              <span className="proposal-finish-photo proposal-ceiling" aria-hidden><Icon name="room" size={26} /></span>
              <span><small>Paredes</small><strong>{room.wall}</strong>{split && <span>Valor por confirmar</span>}</span>
            </li>}
            {room.ceiling && <li className="proposal-finish proposal-finish--plain">
              <span className="proposal-finish-photo proposal-ceiling" aria-hidden><Icon name="room" size={26} /></span>
              <span><small>Techo</small><strong>{room.ceiling}</strong>{split && room.unpriced.includes("el cielo raso") && <span>Valor por confirmar</span>}</span>
            </li>}
          </ul>
          <p className="proposal-room-total">
            {split ? <><span>Subtotal del ambiente</span><strong>{roomAmount(room)}</strong></>
              : area ? <span>Incluido en el precio cerrado por metraje del apartamento</span>
                : <span>Valor por confirmar</span>}
          </p>
        </div>
      </div>,
    })),
    {
      label: "Resumen",
      body: <div className="proposal-summary">
        <div>
          <h2>Tu propuesta en cifras</h2>
          <ul className="proposal-lines">
            {shown.map(room => <li key={room.id}>
              <span>{room.name}</span>
              <span>{split ? roomAmount(room) :
                `${finishCount(room)} ${finishCount(room) === 1 ? "acabado" : "acabados"}`}</span>
            </li>)}
            {split && split.other > BigInt(0) && <li><span>Otros acabados</span><span>{money(split.other)}</span></li>}
          </ul>
          {snapshot && <ul className="proposal-lines proposal-lines--terms">
            {snapshot.totals.discount_minor !== "0" && <li><span>Descuento especial{snapshot.discount?.type === "percent" ? ` del ${snapshot.discount.value} %` : ""}</span><span>−{money(snapshot.totals.discount_minor)}</span></li>}
            {snapshot.iva?.enabled && <li><span>IVA del {snapshot.iva.rate} %</span><span>{money(snapshot.totals.iva_minor)}</span></li>}
            <li><span>Transporte a {snapshot.transport.city}</span><span>{money(snapshot.totals.transport_minor)}</span></li>
          </ul>}
        </div>
        <div className="proposal-total" aria-live="polite">
          {snapshot ? <>
            <span>Inversión total</span>
            <strong>{money(snapshot.totals.total_minor)}</strong>
            <p>Precios a todo costo con tarifas vigentes del {dateLabel(snapshot.transport.valid_from)} al {dateLabel(snapshot.transport.valid_until)}.{unpriced.length > 0 && ` No incluye ${unpriced.join(" ni ")}: su valor está por confirmar.`}</p>
          </> : area ? <>
            <span>Precio cerrado por metraje</span>
            <strong className="proposal-total-area">{area}</strong>
            <p>Muros, pintura, piso y cielo raso se cotizan con un precio cerrado según el metraje del apartamento. Ese precio está en revisión y lo confirmaremos en la cotización oficial.</p>
          </> : <>
            <span>Inversión total</span>
            <strong className="proposal-total-area">Por confirmar</strong>
            <p>Confirmaremos los valores en la cotización oficial.</p>
          </>}
        </div>
      </div>,
    },
    {
      label: "Próximos pasos",
      body: <div className="proposal-next">
        <h2>Próximos pasos</h2>
        <ol>
          <li><strong>Ajustamos contigo</strong><span>Cambiamos los acabados que quieras revisar.</span></li>
          <li><strong>Emitimos la cotización oficial</strong><span>Te la compartimos en PDF.</span></li>
          <li><strong>Confirmamos la fecha</strong><span>Acordamos la fecha de ejecución.</span></li>
        </ol>
        <section className="proposal-advisor" aria-label="Acciones del asesor">
          {folio ? <p>Cotización {folio} emitida.</p> : snapshot ? <p>Al emitir se fijan los precios de esta propuesta.</p>
            : <p>La cotización oficial se emite cuando los precios estén aprobados.</p>}
          {!folio && snapshot && onIssue && <Button variant="primary" disabled={busy} onClick={onIssue}>
            {busy ? "Emitiendo…" : "Emitir cotización"}</Button>}
          {pdfUrl && <a className="proposal-link" href={pdfUrl} target="_blank" rel="noopener noreferrer">Abrir PDF oficial</a>}
          {message && <p role="status">{message}</p>}
        </section>
      </div>,
    },
  ];

  const last = slides.length - 1;
  const go = (n: number) => setIndex(Math.max(0, Math.min(last, n)));
  const current = Math.min(index, last);
  return <Dialog titleId="proposal-title" onClose={onClose} className="proposal-stage">
    <div className="proposal-frame"
      onKeyDown={e => {
        if ((e.target as HTMLElement).closest("input,textarea,select")) return;
        if (e.key === "ArrowRight") go(current + 1);
        if (e.key === "ArrowLeft") go(current - 1);
      }}
      onPointerDown={e => { if (e.pointerType !== "mouse") start.current = e.clientX; }}
      onPointerUp={e => {
        if (start.current === null) return;
        const dx = e.clientX - start.current;
        start.current = null;
        if (Math.abs(dx) > 60) go(current + (dx < 0 ? 1 : -1));
      }}>
      <button className="proposal-close" onClick={onClose} aria-label="Cerrar presentación"><Icon name="close" size={22} /></button>
      {current !== 0 && <h2 id="proposal-title" className="sr-only">Propuesta para {project.client || project.name}</h2>}
      <section key={current} className="proposal-slide" aria-roledescription="diapositiva"
        aria-label={`${slides[current].label}, ${current + 1} de ${slides.length}`}>
        {slides[current].body}
      </section>
      <nav className="proposal-nav" aria-label="Recorrido de la propuesta">
        <button className="proposal-step" disabled={current === 0} onClick={() => go(current - 1)} aria-label="Anterior"><Icon name="back" size={22} /></button>
        <ol>
          {slides.map((slide, i) => <li key={slide.label + i}>
            <button aria-current={i === current ? "step" : undefined} data-done={i < current || undefined} onClick={() => go(i)}>{slide.label}</button>
          </li>)}
        </ol>
        <button className="proposal-step proposal-step--next" onClick={() => current === last ? onClose() : go(current + 1)}>
          {current === last ? "Terminar" : "Siguiente"}<Icon name={current === last ? "check" : "arrow"} size={22} />
        </button>
      </nav>
    </div>
  </Dialog>;
}
