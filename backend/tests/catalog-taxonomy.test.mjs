import test from 'node:test';
import assert from 'node:assert/strict';
import { categoryOptions, categorySources, roomSources, roomSelection } from '../src/catalog-taxonomy.ts';

test('a shared product is discoverable under either heading without a combined menu option', () => {
  assert.deepEqual(categoryOptions(['Pared / Enchape', 'Piso y Pared', 'Piso', 'Pisos']), ['Pared', 'Piso']);
  for (const heading of ['Piso', 'Pared']) assert.ok(categorySources(heading).includes('Piso y Pared'));
  assert.ok(!categorySources('Piso').includes('Pared / Enchape'));
  assert.deepEqual(categoryOptions(['Mueble Alto / Bajo', 'Mueble de Baño']), ['Muebles']);
});

test('rooms include dedicated, shared and universal products and retain legacy scopes', () => {
  assert.deepEqual(new Set(roomSources('Baño')), new Set(['Baño','Baño Principal','Baño Social','Baños (los 2)','Baños y Labores','Todos']));
  assert.ok(roomSources('Zona de Labores').includes('Baños y Labores'));
  assert.ok(!roomSources('Zona de Labores').includes('Baños (los 2)'));
  assert.ok(!roomSources('Cocina').includes('Baños y Labores'));
  assert.ok(roomSources('Baños y Labores').includes('Zona de Labores'));
  assert.equal(roomSelection('Habitación Secundaria'), 'Habitación');
  assert.equal(roomSelection('Baños y Labores'), '');
});
