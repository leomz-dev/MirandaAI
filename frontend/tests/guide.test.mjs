import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chapterFor, goLabel, guideChapters, guideImages, searchGuide, sectionTexts } from '../app/lib/guide.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const all = guideChapters(true);
const flat = value => value.replace(/\s+/g, ' ');

/** Lo que se lee en la aplicación, sin comentarios ni la propia guía. */
function appSource() {
  const files = [];
  const walk = folder => readdirSync(folder, { withFileTypes: true }).forEach(entry => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (/\.tsx?$/.test(entry.name) && !/^(guide|UsageGuide)\./.test(entry.name)) files.push(path);
  });
  walk(join(root, 'app'));
  walk(join(root, '../backend/src'));
  return flat(files.map(path => readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ')).join('\n'));
}

test('every label quoted in the guide still exists in the application', () => {
  const source = appSource();
  const missing = [];
  for (const chapter of all) for (const section of chapter.sections) for (const text of sectionTexts(section))
    for (const [, label] of text.matchAll(/«([^»]+)»/g)) {
      const escaped = flat(label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (!new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u').test(source)) missing.push(`${chapter.id}: «${label}»`);
    }
  assert.deepEqual(missing, []);
});

test('chapters, sections and links are consistent', () => {
  const ids = all.map(c => c.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(all.filter(c => c.group === 'recorrido').map(c => c.id),
    ['inicio', 'proyecto', 'ambientes', 'acabados', 'render', 'precios', 'presentar', 'emitir']);
  for (const chapter of all) {
    const sections = chapter.sections.map(s => s.id);
    assert.equal(new Set(sections).size, sections.length, chapter.id);
    assert.ok(chapter.summary && sections.length, chapter.id);
    for (const section of chapter.sections) for (const text of sectionTexts(section)) {
      assert.ok(text.trim(), `${chapter.id}/${section.id}`);
      assert.equal(text.split('«').length, text.split('»').length, text);
    }
    for (const section of chapter.sections) for (const row of section.rows ?? []) if (row.see) assert.ok(ids.includes(row.see), row.see);
  }
});

test('every image exists, is described and stays light', () => {
  const images = all.flatMap(c => c.sections).flatMap(s => s.image ? [s.image] : []);
  assert.ok(images.length >= 8);
  for (const image of images) {
    const path = join(root, 'public', image.src);
    assert.ok(existsSync(path), image.src);
    assert.ok(statSync(path).size < 200_000, `${image.src} pesa demasiado`);
    assert.ok(image.alt.length > 20 && image.width > 0 && image.height > 0, image.src);
  }
  assert.deepEqual(new Set(images), new Set(Object.values(guideImages)));
  assert.deepEqual(readdirSync(join(root, 'public/guia')).sort(), images.map(i => i.src.split('/').at(-1)).sort());
});

test('advisors neither see nor find what only administrators can do', () => {
  assert.ok(!guideChapters(false).some(c => c.group === 'administracion'));
  assert.ok(guideChapters(true).some(c => c.group === 'administracion'));
  assert.equal(searchGuide('crear usuario', false).filter(r => r.chapter.group === 'administracion').length, 0);
  assert.ok(searchGuide('crear usuario', true).some(r => r.chapter.group === 'administracion'));
});

test('search ignores accents, case and order, and says nothing when nothing matches', () => {
  const found = q => searchGuide(q, false).map(r => `${r.chapter.id}/${r.section.id}`);
  assert.deepEqual(found('PDF emisión'), found('emision pdf'));
  assert.equal(found('emision pdf')[0], 'emitir/pasos');
  assert.ok(found('clave').includes('avisos/cuenta'));
  assert.ok(found('cambiar clave').includes('cuenta/contrasena'));
  assert.ok(found('mi telefono').includes('cuenta/datos'));
  assert.ok(found('baldosas').includes('acabados/elegir'));
  assert.ok(found('borrar cotizacion').includes('emitir/cambios'));
  assert.ok(found('cotizaciones').includes('emitir/cambios'));
  // Una palabra que no está no esconde lo que sí se encontró.
  assert.deepEqual(found('zzzz iva').sort(), found('iva').sort());
  // Se compara el inicio de cada palabra: «son» no encuentra «persona».
  assert.deepEqual(found('ersonas'), []);
  assert.ok(found('sin precio').length);
  assert.equal(searchGuide('sin precio', false)[0].chapter.id, 'avisos');
  assert.equal(searchGuide('iva', false)[0].chapter.id, 'precios');
  assert.ok(found('modificar cotizacion emitida').some(id => id.startsWith('emitir/')));
  assert.ok(found('sin internet').includes('guardado/sin-internet'));
  assert.deepEqual(found(''), []);
  assert.deepEqual(found('   '), []);
  assert.deepEqual(found('zzzz'), []);
  assert.deepEqual(found('(*['), []);
});

test('the guide opens on the chapter of the current screen', () => {
  const at = (screen, admin = false) => chapterFor({ view: 'Proyectos', ...screen }, admin);
  assert.equal(at({ view: 'Inicio' }), 'inicio');
  assert.equal(at({}), 'proyecto');
  assert.equal(at({ project: true, task: 'measures' }), 'ambientes');
  assert.equal(at({ project: true, task: 'materials' }), 'acabados');
  assert.equal(at({ project: true, task: 'visual' }), 'render');
  assert.equal(at({ project: true }), 'ambientes');
  assert.equal(at({ project: true, task: 'visual', quote: true }), 'precios');
  assert.equal(at({ view: 'Cotizaciones' }), 'precios');
  assert.equal(at({ view: 'Cotizaciones', issued: true }), 'emitir');
  assert.equal(at({ view: 'Catálogo' }), 'acabados');
  assert.equal(at({ view: 'Catálogo' }, true), 'administrar');
  assert.equal(at({ view: 'Ajustes' }, true), 'administrar');
  assert.equal(at({ view: 'Usuarios' }), 'cuenta');
});

test('the button of each chapter says where it leads', () => {
  assert.equal(goLabel('measures', 'measured'), 'Ir a las medidas');
  assert.equal(goLabel('measures', 'planned'), 'Ir al plano');
  for (const target of ['measures', 'materials', 'visual', 'projects']) assert.equal(goLabel(target, 'none'), 'Ir a Proyectos');
  assert.equal(goLabel('quote', 'measured'), 'Ir a la cotización');
  assert.equal(goLabel('quote', 'none'), 'Ir a Cotizaciones');
  assert.equal(goLabel('account', 'measured'), 'Ir a Mi cuenta');
});
