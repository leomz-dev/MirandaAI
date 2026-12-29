"use client";
/* eslint-disable @next/next/no-img-element -- capturas locales ya comprimidas, sin optimizador de Next. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { goLabel, guideChapters, guideGroups, searchGuide, type GuideGroup, type GuideSection, type GuideTarget, type GuideTopic } from "../lib/guide";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { Icon } from "./Icon";
import { PhotoZoom, type Picture } from "./PhotoZoom";
import styles from "./UsageGuide.module.css";

/** Dibuja como botón lo que va entre «»: es el nombre exacto que se lee en la aplicación. */
const rich = (text: string): ReactNode => text.split(/«([^»]+)»/).map((part, i) =>
  i % 2 ? <span key={i} className={styles.label}>{part}</span> : part);
const anchor = (chapter: GuideTopic, section: string) => `guia-${chapter}-${section}`;

type Props = {
  admin: boolean;
  topic: GuideTopic;
  /** Hay un proyecto abierto, y si se trabaja sobre su plano. */
  project: "none" | "measured" | "planned";
  onGo: (target: GuideTarget) => void;
  onClose: () => void;
};

export function UsageGuide({ admin, topic, project, onGo, onClose }: Props) {
  const chapters = guideChapters(admin);
  const [current, setCurrent] = useState<GuideTopic>(topic);
  const [query, setQuery] = useState("");
  /** Lo que se ve: un capítulo, los resultados de la búsqueda o, en pantallas angostas, el índice. */
  const [shown, setShown] = useState<"chapter" | "results" | "index">("chapter");
  const [zoom, setZoom] = useState<Picture | null>(null);
  const [jump, setJump] = useState({ to: "", turn: 0 });
  const body = useRef<HTMLDivElement>(null);
  const at = Math.max(0, chapters.findIndex(c => c.id === current));
  const chapter = chapters[at];
  const results = searchGuide(query, admin);
  const numbered = chapters.filter(c => c.group === "recorrido");
  const number = numbered.indexOf(chapter) + 1;

  useEffect(() => {
    if (!jump.turn) return;
    const target = document.getElementById(jump.to || "guia-capitulo");
    target?.focus({ preventScroll: true });
    if (jump.to) target?.scrollIntoView({ block: "start" });
    else body.current?.scrollTo({ top: 0 });
  }, [jump]);

  function open(id: GuideTopic, section?: string) {
    setCurrent(id);
    setShown("chapter");
    setJump(old => ({ to: section ? anchor(id, section) : "", turn: old.turn + 1 }));
  }
  function search(value: string) {
    setQuery(value);
    setShown(value.trim() ? "results" : "chapter");
    body.current?.scrollTo({ top: 0 });
  }
  const step = (offset: number) => {
    const target = chapters[at + offset];
    return target && <button type="button" data-next={offset > 0 || undefined} onClick={() => open(target.id)}>
      <Icon name={offset > 0 ? "arrow" : "back"} size={20} />
      <span><small>{offset > 0 ? "Siguiente" : "Anterior"}</small>{target.title}</span>
    </button>;
  };

  return <>
    <Dialog titleId="guide-title" onClose={onClose} className={styles.guide} initialFocus="button">
      <div className={styles.frame}>
        <header className={styles.header}>
          <h2 id="guide-title"><Icon name="guide" size={24} /> Guía de uso</h2>
          <button type="button" className={styles.close} aria-label="Cerrar guía" onClick={onClose}>
            <Icon name="close" size={22} />
          </button>
          <div role="search" className={styles.search}
            onKeyDown={e => {
              // Escape borra primero lo buscado; con el campo vacío cierra la guía.
              if (e.key !== "Escape" || !query) return;
              e.preventDefault();
              e.stopPropagation();
              search("");
            }}>
            <div className="form-field form-search"><span>
              <Icon name="search" size={19} />
              <input type="search" aria-label="Buscar en la guía" placeholder="Buscar: IVA, sin precio, plano…" autoComplete="off" value={query}
                onChange={e => search(e.target.value)} onFocus={() => { if (query.trim()) setShown("results"); }} />
            </span></div>
          </div>
        </header>

        <button type="button" className={styles.toggle} aria-expanded={shown === "index"} aria-controls="guide-index"
          onClick={() => setShown(shown === "index" ? "chapter" : "index")}>
          <span><small>{number ? `Capítulo ${number} de ${numbered.length}` : guideGroups[chapter.group]}</small>{chapter.title}</span>
          <span>Índice <CaretDownIcon size={18} aria-hidden /></span>
        </button>

        <div className={styles.columns} data-shown={shown}>
          <nav id="guide-index" className={styles.index} aria-label="Capítulos de la guía">
            {(Object.keys(guideGroups) as GuideGroup[]).map(group => {
              const list = chapters.filter(c => c.group === group);
              return list.length > 0 && <section key={group} aria-labelledby={`guide-${group}`}>
                <h3 id={`guide-${group}`}>{guideGroups[group]}</h3>
                <ul>{list.map((item, i) => <li key={item.id}>
                  <button type="button" aria-current={item === chapter ? "true" : undefined} onClick={() => open(item.id)}>
                    {group === "recorrido" && <span className={styles.number}>{i + 1}</span>}
                    {item.title}
                  </button>
                </li>)}</ul>
              </section>;
            })}
          </nav>

          <div ref={body} className={styles.body}>
            {shown === "results" ? (
              <section className={styles.page} aria-labelledby="guide-results">
                <h3 id="guide-results" className={styles.title} role="status">
                  {results.length ? `${results.length} ${results.length === 1 ? "resultado" : "resultados"} para “${query.trim()}”` : `Sin resultados para “${query.trim()}”`}
                </h3>
                {results.length ? <ul className={styles.results}>{results.map(({ chapter: found, section, excerpt }) =>
                  <li key={anchor(found.id, section.id)}>
                    <button type="button" onClick={() => open(found.id, section.id)}>
                      <small>{found.title}</small>
                      <strong>{section.title}</strong>
                      <span>{rich(excerpt)}</span>
                    </button>
                  </li>)}</ul>
                  : <div className={styles.empty}>
                    <p>Prueba con una sola palabra, o con el texto del aviso que ves en la pantalla.</p>
                    <Button onClick={() => { setQuery(""); open("avisos"); }}>Ver los avisos más comunes</Button>
                  </div>}
              </section>
            ) : (
              <article className={styles.page} aria-labelledby="guia-capitulo">
                {query.trim() && <button type="button" className={styles.back} onClick={() => setShown("results")}>
                  <Icon name="back" size={18} /> Volver a los resultados
                </button>}
                <p className={styles.place}>{number ? `Capítulo ${number} de ${numbered.length}` : guideGroups[chapter.group]}</p>
                <h3 id="guia-capitulo" tabIndex={-1} className={styles.title}>{chapter.title}</h3>
                <p className={styles.summary}>{chapter.summary}</p>
                {chapter.go && <div className={styles.go}>
                  {chapter.go.map((target, i) => <Button key={target} variant={i ? "outline" : "primary"} onClick={() => onGo(target)}>
                    {goLabel(target, project)} <Icon name="arrow" size={18} />
                  </Button>)}
                </div>}
                {chapter.sections.map(section => <Section key={section.id} id={anchor(chapter.id, section.id)} section={section}
                  chapterTitle={id => chapters.find(c => c.id === id)?.title} onOpen={open} onZoom={setZoom} />)}
                <nav className={styles.steps} aria-label="Pasar de capítulo">{step(-1)}{step(1)}</nav>
              </article>
            )}
          </div>
        </div>
      </div>
    </Dialog>
    {zoom && <PhotoZoom picture={zoom} onClose={() => setZoom(null)} />}
  </>;
}

function Section({ id, section, chapterTitle, onOpen, onZoom }: {
  id: string;
  section: GuideSection;
  chapterTitle: (id: GuideTopic) => string | undefined;
  onOpen: (id: GuideTopic) => void;
  onZoom: (picture: Picture) => void;
}) {
  const { title, text, steps, rows, points, note, image } = section;
  return <section className={styles.section} aria-labelledby={id}>
    <h4 id={id} tabIndex={-1}>{title}</h4>
    {text && <p>{rich(text)}</p>}
    {steps && <ol>{steps.map(item => <li key={item}><span>{rich(item)}</span></li>)}</ol>}
    {rows && <dl>{rows.map(({ term, text: detail, see }) => {
      const related = see && chapterTitle(see);
      return <div key={term}>
        <dt>{rich(term)}</dt>
        <dd>{rich(detail)}
          {see && related && <button type="button" onClick={() => onOpen(see)}>Ver «{related}» <Icon name="arrow" size={16} /></button>}
        </dd>
      </div>;
    })}</dl>}
    {points && <ul>{points.map(item => <li key={item}>{rich(item)}</li>)}</ul>}
    {note && <p className={styles.note}><Icon name="warning" size={22} /><span><strong>Ten en cuenta</strong>{rich(note)}</span></p>}
    {image && <figure>
      <button type="button" aria-label={`Ampliar: ${image.alt}`} onClick={() => onZoom({ src: image.src, caption: image.alt })}>
        <img src={image.src} alt="" width={image.width} height={image.height} loading="lazy" />
        <span aria-hidden="true"><Icon name="zoom" size={18} /></span>
      </button>
      <figcaption>{image.alt}. Datos de ejemplo.</figcaption>
    </figure>}
  </section>;
}
