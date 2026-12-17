import test from 'node:test';
import assert from 'node:assert/strict';
import { roomElements, validFinishes, normalizeFinishes, floorTypeOf, isProjectType, projectTypeLabel, ceilingOptions } from '../src/project-scope.ts';
import { validRoomConfiguration } from '../src/room-configuration.ts';

const ids = (list) => list.map((e) => e.id);

test('the four project types are recognised and existing projects read as Remodelación', () => {
  for (const id of ['remodelacion', 'obra_gris', 'constructora', 'proyecto_inmobiliario']) assert.equal(isProjectType(id), true);
  assert.equal(isProjectType('invento'), false);
  assert.equal(projectTypeLabel(undefined), 'Remodelación');
  assert.equal(projectTypeLabel('proyecto_inmobiliario'), 'Proyecto inmobiliario');
});

test('each space lists the elements agreed in the meeting and nothing else', () => {
  assert.deepEqual(ids(roomElements('remodelacion', 'Sala')), ['centro_entretenimiento', 'iluminacion', 'piso', 'techo']);
  assert.deepEqual(ids(roomElements(undefined, 'Zona de Labores')), ['puerta', 'mueble', 'baldosa', 'altura_enchape', 'cielo_raso']);
  assert.deepEqual(ids(roomElements('remodelacion', 'Cocina')), ['cielo_raso']);
  assert.deepEqual(ids(roomElements('obra_gris', 'Habitación')), ['cielo_raso']);
  assert.deepEqual(ids(roomElements('proyecto_inmobiliario', 'Cocina')), ['piso', 'muros', 'pintura', 'cielo_raso']);
  // Sin referencia en el catálogo: no se asocia a ninguna categoría ni precio.
  assert.equal(roomElements('remodelacion', 'Sala')[0].category, undefined);
  assert.deepEqual(ceilingOptions.map((o) => o.label), ['Estuco', 'Drywall liso', 'Drywall perimetral', 'Sin intervención']);
});

test('floor types come from the catalogue material, never from a guess', () => {
  assert.equal(floorTypeOf('Ceramica'), 'ceramica');
  assert.equal(floorTypeOf('Cerámica'), 'ceramica');
  assert.equal(floorTypeOf(' Porcelanato '), 'porcelanato');
  assert.equal(floorTypeOf('Gran formato'), 'gran_formato');
  assert.equal(floorTypeOf(''), '');
  assert.equal(floorTypeOf('Laminado'), '');
});

test('room finishes validate ceiling, tile height, floor type and confirmation', () => {
  const draft = { expected_revision: 0, source_revision: 1, expected_project_revision: 1, selection: [], photo_key: null };
  assert.equal(validRoomConfiguration(draft), true);
  const finishes = { ceiling: 'drywall_perimetral', tile_height: '1.2', floor_type: 'porcelanato', confirmed: true };
  assert.equal(validRoomConfiguration({ ...draft, finishes }), true);
  for (const patch of [{ ceiling: 'yeso' }, { tile_height: '0' }, { tile_height: '1,2' }, { tile_height: 2 }, { floor_type: 'marmol' }, { confirmed: 'si' }, { price: '1000' }]) {
    assert.equal(validRoomConfiguration({ ...draft, finishes: { ...finishes, ...patch } }), false, JSON.stringify(patch));
  }
  assert.equal(validFinishes([]), false);
  assert.deepEqual(normalizeFinishes(undefined), { ceiling: null, tile_height: null, floor_type: null, confirmed: false });
});
