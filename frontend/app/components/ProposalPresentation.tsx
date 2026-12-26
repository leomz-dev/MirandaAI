"use client";
/* eslint-disable @next/next/no-img-element -- fotos firmadas de Supabase, sin optimizador de Next. */
import { useRef, useState, type ReactNode } from "react";
import type { Project } from "../lib/types";
import { dateLabel } from "../lib/types";
import { finishCount, roomSubtotals, type ProposalItem, type ProposalRoom } from "../lib/useProposal";
import { decimalLabel, exclusionNote, ivaNote, validityNote } from "../../../backend/src/quotation-format";
import { Dialog } from "./Dialog";
import { Icon } from "./Icon";
import { Button } from "./Button";
import { TilePhoto } from "./TilePhoto";
import { formatMinor, TEST_PRICES_NOTICE, type QuotationSnapshot } from "./QuotationDocument";

type Props = {
  project: Project;
  rooms: ProposalRoom[];
  /** Cotización calculada; nula cuando se presenta sin precios. */
  snapshot: QuotationSnapshot | null;
  /** Obra gris: muros, pintura, piso y cielo raso tienen precio cerrado por metraje. */
  area?: string;
  onClose: () => void;
};
type Picture = { src: string; caption: string };
type FinishLine = { key: string; target: string; name: string; detail: string; covered: boolean; item?: ProposalItem; icon?: "wall" | "ceiling" };

function Photo({ src, tile = false, product = false, className, label, onZoom }: {
  src: string | null;
  tile?: boolean;
  /** Foto de catálogo: se ve entera, sin recortar. */
  product?: boolean;
  className: string;
  /** Qué muestra la foto. Vacío si es decorativa. */
  label: string;
  onZoom?: (picture: Picture) => void;
}) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) {
    return <span className={`proposal-photo proposal-no-photo ${className}`}><Icon name="image" size={28} weight="duotone" /><span>Sin fotografía</span></span>;
  }
  const box = `proposal-photo ${product ? "proposal-photo--product " : ""}${className}`;
  const image = tile ? <TilePhoto src={src} alt={onZoom ? "" : label} onError={() => setBroken(true)} />
    : <img src={src} alt={onZoom ? "" : label} onError={() => setBroken(true)} />;
  return onZoom
    ? <button className={box} aria-label={`Ampliar: ${label}`} onClick={() => onZoom({ src, caption: label })}>
      {image}<span className="proposal-zoom-mark" aria-hidden><Icon name="zoom" size={18} /></span></button>
    : <span className={box}>{image}</span>;
}

export function ProposalPresentation({ project, rooms, snapshot, area, onClose }: Props) {
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState<Picture | null>(null);
  const start = useRef<number | null>(null);
  const money = (minor: string | bigint) => snapshot
    ? formatMinor(String(minor), snapshot.minor_unit_scale, snapshot.currency) : "";
  const split = snapshot ? roomSubtotals(rooms, snapshot) : null;
  const roomTotal = (room: ProposalRoom) => split?.totals.get(room.id) ?? BigInt(0);
  const waiting = (room: ProposalRoom, key?: "wall" | "ceiling") =>
    !!snapshot?.pending?.some(p => p.room_id === room.id && (!key || p.key === key));
  // Un ambiente cuyos acabados aún no se pueden sumar no vale $ 0: su valor está por confirmar.
  const roomAmount = (room: ProposalRoom) => !roomTotal(room) && waiting(room) ? "Por confirmar" : money(roomTotal(room));
  /** Lo que cobra el cálculo manda sobre la categoría del catálogo: es lo que verá en la cotización. */
  const covered = (room: ProposalRoom, item: ProposalItem) => !!area && (snapshot
    ? !snapshot.lines.some(l => l.kind !== "area" && l.room_id === room.id && l.product_id === item.product_id && l.target === item.target)
    : item.covered);
  const linesOf = (room: ProposalRoom): FinishLine[] => [
    ...room.items.map((item, i) => ({ key: `${item.product_id}:${i}`, target: item.target, name: item.name, detail: item.detail, covered: covered(room, item), item })),
    ...(["wall", "ceiling"] as const).filter(key => room[key]).map(key => ({
      key, icon: key, target: key === "wall" ? "Muros" : "Cielo raso", name: room[key],
      detail: waiting(room, key) ? "Valor por confirmar" : "", covered: !!area,
    })),
  ];
  const counted = (room: ProposalRoom) => `${finishCount(room)} ${finishCount(room) === 1 ? "acabado" : "acabados"}`;
  const shown = rooms.filter(r => finishCount(r) || r.photo || r.render);
  // En la portada van primero los renders elegidos y después las muestras de los acabados.
  const pictures = [
    ...rooms.flatMap(r => r.render ? [{ src: r.render, tile: false, product: false }] : []),
    ...rooms.flatMap(r => r.items.flatMap(i => i.image ? [{ src: i.image, tile: i.tile, product: true }] : [])),
  ];
  const cover = pictures.filter((p, i) => pictures.findIndex(o => o.src === p.src) === i).slice(0, 3);

  function finishes(lines: FinishLine[]) {
    return <ul className="proposal-finishes">{lines.map(line => <li key={line.key} className="proposal-finish">
      {line.icon
        ? <span className="proposal-photo proposal-finish-photo proposal-finish-icon" aria-hidden><Icon name={line.icon} size={30} /></span>
        : <Photo src={line.item!.image} tile={line.item!.tile} className="proposal-finish-photo"
          label={[line.name, line.detail].filter(Boolean).join(". ")} onZoom={setZoom} />}
      <span>
        <small>{line.target}</small>
        <strong>{line.name}</strong>
        {line.detail && <span>{line.detail}</span>}
      </span>
    </li>)}</ul>;
  }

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
          {(cover.length ? cover : [{ src: "/studio/hero.webp", tile: false, product: false }]).map(p =>
            <Photo key={p.src} src={p.src} tile={p.tile} product={p.product} className="proposal-mosaic-photo" label="" />)}
        </div>
      </div>,
    },
    ...shown.map(room => {
      const lines = linesOf(room);
      const included = lines.filter(l => l.covered);
      const apart = lines.filter(l => !l.covered);
      const main = room.render ?? room.photo;
      const sample = room.items.find(i => i.image);
      return {
        label: room.name,
        body: <div className="proposal-room">
          <figure className="proposal-room-photo">
            <Photo key={main ?? "muestra"} src={main ?? sample?.image ?? null} tile={!main && !!sample?.tile} product={!main} className="proposal-room-main" onZoom={setZoom}
              label={room.render ? `Así se vería: ${room.name}. Imagen de referencia creada con inteligencia artificial`
                : room.photo ? `${room.name}, así está hoy` : `${sample?.name ?? "Acabado elegido"}, elegido para ${room.name}`} />
            {main && <figcaption>{room.render ? "Así se vería · imagen de referencia" : "Así está hoy"}</figcaption>}
            {room.render && room.photo && <Photo src={room.photo} className="proposal-room-before" label={`${room.name}, así está hoy`} onZoom={setZoom} />}
          </figure>
          <div className="proposal-room-detail">
            <h2>{room.name}</h2>
            {!lines.length && <p>Sin acabados elegidos todavía</p>}
            {area ? <>
              {included.length > 0 && <section><h3>Incluido en el precio por metraje</h3>{finishes(included)}</section>}
              {apart.length > 0 && <section><h3>Se cotiza aparte</h3>{finishes(apart)}</section>}
            </> : finishes(lines)}
            {lines.length > 0 && (!area || apart.length > 0) && <p className="proposal-room-total">
              <span>{area ? "Lo que se cotiza aparte" : "Subtotal del ambiente"}</span>
              <strong>{split ? roomAmount(room) : "Por confirmar"}</strong>
            </p>}
          </div>
        </div>,
      };
    }),
    {
      label: "Resumen",
      body: <div className="proposal-summary">
        <div>
          <h2>Resumen de tu propuesta</h2>
          <ul className="proposal-lines">
            {split?.closed.map(line => <li key={line.product_id}><span>{line.name}<small>Precio cerrado por metraje</small></span><span>{money(line.line_total_minor)}</span></li>)}
            {shown.filter(finishCount).map(room => {
              const apart = linesOf(room).filter(l => !l.covered).length;
              if (area && split && !apart) return null;
              return <li key={room.id}>
                <span>{room.name}{area && split && <small>Se cotiza aparte</small>}</span>
                <span>{split ? roomAmount(room) : counted(room)}</span>
              </li>;
            })}
            {split && split.other > BigInt(0) && <li><span>Otros acabados</span><span>{money(split.other)}</span></li>}
          </ul>
          {snapshot && <ul className="proposal-lines proposal-lines--terms">
            {snapshot.totals.discount_minor !== "0" && <li><span>Descuento especial{snapshot.discount?.type === "percent" ? ` del ${decimalLabel(snapshot.discount.value)} %` : ""}</span><span>−{money(snapshot.totals.discount_minor)}</span></li>}
            {snapshot.iva?.enabled && <li><span>IVA del {decimalLabel(snapshot.iva.rate)} %</span><span>{money(snapshot.totals.iva_minor)}</span></li>}
            <li><span>Transporte a {snapshot.transport.city}</span><span>{money(snapshot.totals.transport_minor)}</span></li>
          </ul>}
        </div>
        <div className="proposal-total">
          {snapshot ? <>
            <span>Inversión total</span>
            <strong>{money(snapshot.totals.total_minor)}</strong>
            {snapshot.test_prices && <p><b>{TEST_PRICES_NOTICE}</b></p>}
            {exclusionNote(snapshot) && <p><b>{exclusionNote(snapshot)}</b></p>}
            <p>{ivaNote(snapshot)} {validityNote(snapshot)}</p>
          </> : <>
            <span>{area ? "Precio cerrado por metraje" : "Inversión total"}</span>
            <strong className="proposal-total-area">{area ?? "Por confirmar"}</strong>
            <p>{area && "Piso, muros, pintura y cielo raso van en un solo precio según el metraje del apartamento. Los demás productos se cotizan aparte. "}
              Recibirás los valores en la cotización oficial, cuando terminemos de ajustar contigo los acabados.</p>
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
          <li><strong>Recibes la cotización oficial</strong><span>Te la compartimos en PDF, con los valores de esta propuesta.</span></li>
          <li><strong>Confirmamos la fecha</strong><span>Acordamos el día en que empieza la obra.</span></li>
        </ol>
        <button className="proposal-finish-button" onClick={onClose}><Icon name="check" size={20} />Terminar la presentación</button>
      </div>,
    },
  ];

  const last = slides.length - 1;
  const go = (n: number) => setIndex(Math.max(0, Math.min(last, n)));
  const current = Math.min(index, last);
  return <>
    <Dialog titleId="proposal-title" onClose={onClose} className="proposal-stage">
      <div className="proposal-frame"
        onKeyDown={e => {
          if (e.key === "ArrowRight") go(current + 1);
          if (e.key === "ArrowLeft") go(current - 1);
        }}
        onPointerDown={e => { if (e.pointerType !== "mouse") start.current = e.clientX; }}
        onPointerCancel={() => { start.current = null; }}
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
          <button className="proposal-step" aria-disabled={current === 0} onClick={() => go(current - 1)} aria-label="Anterior"><Icon name="back" size={22} /></button>
          <ol>
            {slides.map((slide, i) => <li key={slide.label + i}>
              <button aria-current={i === current ? "step" : undefined} data-done={i < current || undefined} onClick={() => go(i)}>{slide.label}</button>
            </li>)}
          </ol>
          <p className="proposal-place" aria-hidden><strong>{current + 1} de {slides.length}</strong> · {slides[current].label}</p>
          {/* Sin `disabled`: al llegar al final perdería el foco y las flechas del teclado dejarían de funcionar. */}
          <button className="proposal-step proposal-step--next" aria-disabled={current === last} onClick={() => go(current + 1)}>
            Siguiente<Icon name="arrow" size={22} />
          </button>
        </nav>
      </div>
    </Dialog>
    {zoom && <Dialog titleId="proposal-zoom-title" onClose={() => setZoom(null)} className="proposal-zoom">
      <Button className="proposal-zoom-close" onClick={() => setZoom(null)}><Icon name="close" size={18} />Cerrar la foto</Button>
      <img src={zoom.src} alt="" onClick={() => setZoom(null)} />
      <h2 id="proposal-zoom-title">{zoom.caption}</h2>
    </Dialog>}
  </>;
}
