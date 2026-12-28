import test from 'node:test';
import assert from 'node:assert/strict';
import { bestView, viewName } from '../app/lib/plan-views.ts';
import { categoryOptions } from '../../backend/src/catalog-taxonomy.ts';

const bath = [{ id: 'a', shows: ['ventana'] }, { id: 'b', shows: ['sanitario', 'ducha'] }, { id: 'c', shows: ['lavamanos', 'puerta'] }];
const kitchen = [{ id: 'a', shows: ['ventana'] }, { id: 'b', shows: ['meson'] }];
// La zona que guarda el configurador es el título agrupado de la categoría del catálogo.
const item = (category, name = 'Referencia 1') => ({ target: categoryOptions([category])[0], name });
const best = (views, ...items) => bestView(views, items)?.id;

test('the proposed view shows as much of the selection as possible', () => {
  assert.equal(best(kitchen, item('Piso'), item('Mueble Alto / Bajo')), 'b');
  assert.equal(best(kitchen, item('Mesón / Encimera')), 'b');
  assert.equal(best(kitchen, item('Grifería')), 'b');
  assert.equal(best(bath, item('Mueble de Baño')), 'c');
  assert.equal(best(bath, item('Sanitario / Lavamanos', 'Lavamanos ovalado')), 'c');
  assert.equal(best(bath, item('Sanitario / Lavamanos', 'Sanitario redondo')), 'b');
  assert.equal(best(bath, item('Grifería', 'Grifería de ducha')), 'b');
  assert.equal(best(bath, item('Puertas')), 'c');
  assert.equal(best([{ id: 'x', shows: ['meson'] }, { id: 'y', shows: ['lavadero'] }], { target: 'Lavadero', name: 'Tina' }), 'y');
});

test('floors, walls and an empty selection keep the first view', () => {
  assert.equal(best(bath, item('Piso'), { target: 'Paredes', name: 'Enchape para ducha' }, { target: 'Cielo raso', name: 'Drywall liso' }), 'a');
  assert.equal(best(bath), 'a');
  assert.equal(best([], item('Piso')), undefined);
});

test('views are named by what they show', () => {
  assert.equal(viewName({ shows: ['meson', 'ventana'] }, 0), 'Vista 1: mesón y ventana');
  assert.equal(viewName({ shows: ['balcon', 'puerta'] }, 2), 'Vista 3: balcón');
  assert.equal(viewName({ shows: [] }, 1), 'Vista 2');
});
