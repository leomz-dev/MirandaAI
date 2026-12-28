import test from 'node:test';
import assert from 'node:assert/strict';
import { roomElements, validFinishes, normalizeFinishes, floorTypeOf, isProjectType, projectTypeLabel, ceilingOptions, chosenFinishes } from '../src/project-scope.ts';
import { validRoomConfiguration } from '../src/room-configuration.ts';

const ids = (list) => list.map((e) => e.id);

test('only Remodelación and Obra gris are project types; existing projects read as Remodelación', () => {
  for (const id of ['remodelacion', 'obra_gris']) assert.equal(isProjectType(id), true);
  for (const id of ['constructora', 'proyecto_inmobiliario', 'invento']) assert.equal(isProjectType(id), false);
  assert.equal(projectTypeLabel(undefined), 'Remodelación');
  assert.equal(projectTypeLabel('obra_gris'), 'Obra gris');
});

test('each space lists the elements agreed in the meeting and nothing else', () => {
  assert.deepEqual(ids(roomElements('remodelacion', 'Sala')), ['centro_entretenimiento', 'iluminacion', 'piso', 'paredes', 'techo']);
  assert.deepEqual(ids(roomElements(undefined, 'Zona de Labores')), ['puerta', 'mueble', 'piso', 'baldosa', 'altura_enchape', 'paredes', 'cielo_raso']);
  assert.deepEqual(ids(roomElements('remodelacion', 'Cocina')), ['piso', 'paredes', 'cielo_raso']);
  assert.deepEqual(ids(roomElements('remodelacion', 'Habitación')), ['piso', 'paredes', 'cielo_raso']);
  assert.deepEqual(ids(roomElements('obra_gris', 'Cocina')), ['piso', 'muros', 'cielo_raso']);
  // El piso es el mismo en todo el proyecto y aparece en cada espacio. Todos permiten estucar las paredes, también en Obra gris.
  for (const type of ['remodelacion', 'obra_gris']) for (const space of ['Sala', 'Comedor', 'Cocina', 'Habitación', 'Baño', 'Zona de Labores', 'Otro']) {
    assert.equal(roomElements(type, space).filter((e) => e.kind === 'wall').length, 1, `${type} ${space}`);
    assert.equal(ids(roomElements(type, space)).filter((id) => id === 'piso').length, 1, `${type} ${space}`);
  }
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
  const finishes = { wall: 'estucado_liso', ceiling: 'drywall_perimetral', tile_height: '1.2', floor_type: 'porcelanato', confirmed: true };
  assert.equal(validRoomConfiguration({ ...draft, finishes }), true);
  for (const patch of [{ wall: 'papel' }, { wall: true }, { ceiling: 'yeso' }, { tile_height: '0' }, { tile_height: '1,2' }, { tile_height: 2 }, { floor_type: 'marmol' }, { confirmed: 'si' }, { price: '1000' }, { floor_from: 'otro' }, { wall_from: true }]) {
    assert.equal(validRoomConfiguration({ ...draft, finishes: { ...finishes, ...patch } }), false, JSON.stringify(patch));
  }
  // Las configuraciones guardadas antes del estucado siguen siendo válidas.
  assert.equal(validFinishes({ ceiling: 'estuco', tile_height: null, floor_type: null, confirmed: true }), true);
  assert.equal(validFinishes([]), false);
  assert.deepEqual(chosenFinishes(finishes).map((f) => `${f.target}: ${f.name}`), ['Paredes: Estucado liso', 'Cielo raso: Drywall perimetral']);
  assert.deepEqual(chosenFinishes({ ceiling: 'sin_intervencion' }), []);
  assert.deepEqual(normalizeFinishes(undefined), { wall: null, ceiling: null, tile_height: null, floor_type: null, confirmed: false, floor_from: null, wall_from: null });
});
