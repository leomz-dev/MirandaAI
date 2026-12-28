import test from 'node:test';
import assert from 'node:assert/strict';
import { roomService, validRoomConfiguration } from '../src/room-configuration.ts';
import { emptyFinishes, normalizeFinishes, shownWork } from '../src/project-scope.ts';
import { carried, choiceKey, follows, isEmptyPart, joined, needsReview, partIn, partKey, partOf, refitted, roomRoles, settledMeasures, sharedChoice, withOwnTiles, withShared } from '../src/shared-finishes.ts';
import { handleApi } from '../src/api.ts';

const owner = '00000000-0000-4000-8000-000000000001', project = '20000000-0000-4000-8000-000000000001';
const batch = '90000000-0000-4000-8000-000000000001';
const line = (row, target, quantity, unit = 'm2') => ({ product_id: `${batch}:${row}`, target, quantity, unit });
const content = (selection, finishes = {}) => ({ selection, finishes: normalizeFinishes(finishes) });
const remodel = (width, length, height) => ({ measures: { width, length, height }, byArea: false });

test('only bathrooms and the laundry may have their own floor, and the kitchen its own walls', () => {
  for (const space of ['Baño', 'Baño Principal', 'Baño Social', 'Baños (los 2)', 'Zona de Labores', 'Baños y Labores', 'BAN\u0303O']) assert.deepEqual(roomRoles(space), { piso: 'flexible', paredes: 'flexible' }, space);
  for (const space of ['Cocina', ' cocina integral']) assert.deepEqual(roomRoles(space), { piso: 'common', paredes: 'flexible' }, space);
  for (const space of ['Sala', 'Comedor', 'Habitación', 'Sala / Comedor', 'Habitación Principal']) assert.deepEqual(roomRoles(space), { piso: 'common', paredes: 'common' }, space);
  for (const space of ['', '  ', null, undefined]) assert.equal(roomRoles(space), null);
  assert.equal(roomRoles('Sala'), roomRoles('Comedor'), 'la pantalla los compara por identidad');
  // Una zona con nombre propio es de su ambiente.
  assert.deepEqual(['Piso', ' pisos', 'Pared', 'Paredes ', 'MUROS'].map(partOf), ['piso', 'piso', 'paredes', 'paredes', 'paredes']);
  assert.deepEqual(['Piso balcón', 'Pared del fondo', 'Pared con enchape', 'Salpicadero', 'Mesón', ''].map(partOf), Array(6).fill(null));
  assert.equal(follows('common', content([line(2, 'Piso', '6')]), 'piso'), true);
  assert.equal(follows('flexible', content([]), 'piso'), true);
  assert.equal(follows('flexible', content([line(2, 'Piso', '6')]), 'piso'), false, 'lo elegido antes de la regla se respeta');
  assert.equal(follows('flexible', content([line(2, 'Piso', '6')], { floor_from: 'project' }), 'piso'), true);
  assert.equal(follows('flexible', content([], { floor_from: 'room' }), 'piso'), false, 'dejarlo sin piso también es una decisión');
  assert.equal(follows(null, content([]), 'piso'), false);
});

test('each room gets the shared floor and walls with its own measures', () => {
  const kitchen = content([line(7, 'Mesón', '1', 'unit'), line(2, 'Piso', '5.5'), line(3, 'Paredes', '24')], { wall: 'estucado_liso', floor_type: 'porcelanato', ceiling: 'estuco' });
  const floor = sharedChoice(kitchen, 'piso'), walls = sharedChoice(kitchen, 'paredes');
  const lamp = line(9, 'Iluminación', '2', 'unit');
  let room = withShared(content([lamp], { ceiling: 'drywall_liso' }), floor, 'piso', remodel('3', '4.5', ''));
  // El área ajustada a mano en la cocina no cambia la de los demás.
  assert.deepEqual(room.selection.map((l) => [l.target, l.quantity]), [['Iluminación', '2'], ['Piso', '13.5']]);
  assert.equal(room.finishes.floor_type, 'porcelanato');
  assert.equal(room.finishes.ceiling, 'drywall_liso', 'el cielo raso es de cada ambiente');
  assert.equal('share' in room.selection[1], false);
  assert.equal(withShared(room, walls, 'paredes', remodel('3', '4.5', '')), null, 'sin altura no hay área de muros');
  room = withShared(room, walls, 'paredes', remodel('3', '4.5', '2.4'));
  assert.deepEqual(room.selection.at(-1), line(3, 'Paredes', '36'));
  assert.equal(room.finishes.wall, 'estucado_liso');
  assert.equal(partKey(room, 'paredes'), choiceKey(walls, 'paredes'));
  // Una zona particular conserva lo suyo y solo le quita superficie.
  const balcony = withShared(content([line(5, 'Piso balcón', '3.5')]), floor, 'piso', remodel('3', '4.5', ''));
  assert.deepEqual(balcony.selection.map((l) => l.quantity), ['3.5', '10']);
  // Sin medidas cubre lo mismo que cubría lo anterior.
  assert.deepEqual(withShared(content([line(4, 'Piso', '12')]), floor, 'piso', remodel('', '', '')).selection, [line(2, 'Piso', '12')]);
  assert.equal(withShared(content([]), floor, 'piso', remodel('', '', '')), null);
  // El estucado solo no necesita medidas, y quitarlo todo tampoco.
  const stucco = sharedChoice(content([], { wall: 'estucado_liso' }), 'paredes');
  assert.equal(withShared(content([]), stucco, 'paredes', remodel('', '', '')).finishes.wall, 'estucado_liso');
  assert.equal(isEmptyPart(withShared(room, sharedChoice(content([]), 'piso'), 'piso', remodel('', '', '')), 'piso'), true);
  // Obra gris no lleva cantidades: las cubre el metraje. Queda marcado como «del proyecto».
  const grey = withShared(content([]), floor, 'piso', { measures: {}, byArea: true });
  assert.deepEqual(grey.selection, [line(2, 'Piso', '1', 'unit')]);
  assert.equal(grey.finishes.floor_from, 'project');
});

test('a floor split in several references keeps its proportions without losing area', () => {
  const split = sharedChoice(content([line(2, 'Piso', '4'), line(3, 'Piso', '2')]), 'piso');
  const room = withShared(content([]), split, 'piso', remodel('3.33', '3.01', ''));
  assert.deepEqual(room.selection.map((l) => l.quantity), ['6.682', '3.341']);
  assert.equal((6.682 + 3.341).toFixed(3), (3.33 * 3.01).toFixed(3));
});

test('correcting the measures updates what covered the whole surface and nothing else', () => {
  const before = { width: '3', length: '4', height: '2.4' }, after = { width: '3.5', length: '4', height: '2.4' };
  const lines = [line(2, 'Piso', '12'), line(3, 'Paredes', '20'), line(9, 'Muebles', '1', 'unit')];
  const next = refitted(lines, before, after);
  assert.deepEqual(next.map((l) => l.quantity), ['14', '20', '1'], 'un área escrita a mano no se toca');
  assert.equal(needsReview(lines, next, before, after), true, 'pero alguien tiene que mirarla');
  assert.equal(refitted(lines, before, { ...after, width: '' }), lines);
  assert.equal(refitted(lines, before, before), lines);
  assert.deepEqual(refitted([line(2, 'Piso', '9'), line(3, 'Piso balcón', '3')], before, after).map((l) => l.quantity), ['10.5', '3.5']);
  // Cambió solo la altura: el piso sigue igual y no hay nada que revisar en él. Lo que va por metros lineales, sí.
  const taller = { ...before, height: '3' }, floor = [line(2, 'Piso', '11')], skirting = [line(7, 'Zócalo', '9', 'ml')];
  assert.equal(needsReview(floor, refitted(floor, before, taller), before, taller), false);
  assert.equal(needsReview(skirting, refitted(skirting, before, taller), before, taller), true);
  assert.equal(needsReview(floor, floor, undefined, taller), true, 'sin saber las medidas de antes, se revisa');
  // Una medida borrada para corregirla no cuenta como medida.
  assert.equal(settledMeasures(before, { ...before, width: '' }), before);
  assert.equal(settledMeasures(before, after), after);
  assert.equal(settledMeasures(undefined, after), after);
  assert.deepEqual(settledMeasures(before, { width: '6', length: '4', height: '' }), { width: '6', length: '4', height: '2.4' }, 'las demás sí cuentan');
  // El área escrita a mano pasó a la referencia nueva del proyecto: sigue siendo la misma y hay que mirarla.
  const mine = [line(2, 'Piso', '11')], replaced = content([line(4, 'Piso', '11')]);
  assert.equal(needsReview(mine, carried(mine, replaced), before, after), true);
  assert.equal(needsReview(mine, carried(mine, content([])), before, after), false, 'si se quitó, no queda nada que revisar');
});

test('a product placed on the wall or a zone with its own name is not the finish of the project', () => {
  const lamp = { ...line(9, 'Pared', '4', 'unit'), category: 'Iluminación' }, tile = { ...line(3, 'Pared', '28.8'), category: 'Pared / Enchape' };
  assert.equal(partIn(lamp), null);
  assert.equal(partIn(tile), 'paredes');
  assert.deepEqual(sharedChoice(content([lamp, tile]), 'paredes').lines.map((l) => l.product_id), [tile.product_id]);
  // «Terraza» no dice que sea piso, pero su producto sí: esa superficie ya está cubierta.
  const terrace = content([{ ...line(5, 'Terraza', '12'), category: 'Piso' }]);
  assert.equal(withShared(terrace, sharedChoice(content([line(2, 'Piso', '6')]), 'piso'), 'piso', remodel('3', '4', '')), null);
  // Lo que se vende por unidad no se puede calcular para otro ambiente.
  assert.equal(withShared(content([]), sharedChoice(content([line(2, 'Piso', '40', 'unit')]), 'piso'), 'piso', remodel('3', '4', '')), null);
});

test('a tile chosen before the rule stays in its room and its render is still current', () => {
  const old = content([line(3, 'Paredes', '6'), line(3, 'Pared con enchape', '2'), { ...line(4, 'Muros', '9'), name: 'Pintura mate' }, line(2, 'Piso', '9')], { wall: 'estucado_liso' });
  const own = withOwnTiles(old, roomRoles('Sala'));
  assert.deepEqual(own.selection.map((l) => l.target), ['Pared con enchape 2', 'Pared con enchape', 'Pared con pintura', 'Piso']);
  assert.equal(partKey(own, 'paredes'), '|estucado_liso');
  assert.equal(shownWork([line(3, 'Paredes', '6')]), shownWork([line(3, 'Pared con enchape', '6')]));
  assert.notEqual(shownWork([line(3, 'Paredes', '6')]), shownWork([line(3, 'Pared del fondo', '6')]));
  // Lo elegido con la regla, lo de un baño y lo que no es enchape quedan igual.
  const decided = content(old.selection, { wall_from: 'project' });
  assert.equal(withOwnTiles(decided, roomRoles('Sala')), decided);
  for (const space of ['Baño', 'Cocina', '']) assert.equal(withOwnTiles(old, roomRoles(space)), old, 'sus paredes ya son suyas');
});

test('a floor that arrives from another room joins what was still pending here', () => {
  const base = content([line(2, 'Piso', '6'), line(9, 'Iluminación', '2', 'unit')], { floor_from: 'project' });
  const server = content([line(4, 'Piso', '6'), line(9, 'Iluminación', '2', 'unit')], { floor_from: 'project', floor_type: 'porcelanato', wall: 'estucado_liso', wall_from: 'project' });
  const mine = { ...base, finishes: { ...base.finishes, ceiling: 'estuco' } };
  const both = joined(base, mine, server);
  assert.deepEqual(both.selection, server.selection);
  assert.deepEqual(both.finishes, { ...server.finishes, ceiling: 'estuco' });
  // Lo elegido aquí vale más que lo que llegó, y un área ajustada aquí se queda con la referencia nueva.
  const other = { ...mine, selection: [line(5, 'Piso', '6'), base.selection[1]] };
  assert.equal(joined(base, other, server).selection[0].product_id, line(5).product_id);
  assert.equal(joined(base, mine, server, ['piso']).selection[0].product_id, line(2).product_id);
  assert.deepEqual(joined(base, { ...base, selection: [line(2, 'Piso', '5.2'), base.selection[1]] }, server).selection[0], line(4, 'Piso', '5.2'));
  // El cielo raso ya se había guardado, aunque se perdiera la respuesta: solo falta unir el piso.
  assert.deepEqual(joined(base, mine, { ...server, finishes: { ...server.finishes, ceiling: 'estuco' } }).finishes, { ...server.finishes, ceiling: 'estuco' });
  // Alguien cambió algo más: sí son dos versiones.
  assert.equal(joined(base, mine, { ...server, finishes: { ...server.finishes, ceiling: 'drywall_liso' } }), null);
  assert.equal(joined(base, mine, { ...server, selection: [server.selection[0]] }), null);
});

/** Base de datos ficticia con las mismas respuestas que el guardado real. */
function fakeDatabase(t, { type = 'remodelacion', visits, configs = {} }) {
  const db = { configs, writes: [], conflicts: 0 };
  const rows = visits.map(([number, space, width = '', length = '', wall_height = '', revision = 1]) =>
    ({ id: roomId(number), project_id: project, space, width, length, wall_height, revision }));
  db.visits = rows;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = decodeURIComponent(String(url));
    if (path.includes('/catalog_import_staging?')) return Response.json(Array.from({ length: 9 }, (_, i) => {
      const category = { 7: 'Mesón / Encimera', 8: 'Piso', 9: 'Iluminación' }[i + 1] ?? 'Piso y Pared';
      return { batch_id: batch, source_row: i + 1, ...(path.includes('category:') ? { category } : { product_data: { ID_Producto: `REF-${i + 1}`, Nombre_Comercial: `Referencia ${i + 1}`, Categoria: category } }) };
    }));
    if (path.includes('/project_visits?id=eq.')) return Response.json(rows.filter((r) => path.includes(r.id)));
    if (path.includes('/project_visits?')) { assert.match(path, new RegExp(`project_id=eq\\.${project}&owner_id=eq\\.${owner}`)); return Response.json(rows); }
    if (path.includes('/projects?')) return Response.json([{ revision: 5, city: 'Cali', execution_date: '2027-01-12', project_type: type }]);
    if (path.includes('/room_configuration_drafts?')) {
      assert.match(path, new RegExp(`owner_id=eq\\.${owner}`));
      return Response.json(Object.entries(db.configs).filter(([id]) => path.includes(id)).map(([room_id, c]) => ({ room_id, ...c })));
    }
    if (path.endsWith('/rpc/save_room_configuration_draft')) {
      const p = JSON.parse(init.body), old = db.configs[p.p_room_id];
      if (db.conflicts-- > 0) return Response.json({ status: 'revision_conflict' });
      assert.equal(p.p_owner_id, owner);
      assert.equal(p.p_snapshot.project_revision, 5);
      if (old && JSON.stringify(old.snapshot) === JSON.stringify(p.p_snapshot)) return Response.json({ status: 'replayed', record: old });
      if ((old?.revision ?? 0) !== p.p_expected_revision) return Response.json({ status: 'revision_conflict' });
      db.writes.push(p.p_room_id);
      const record = { revision: p.p_expected_revision + 1, source_revision: p.p_source_revision, snapshot: p.p_snapshot };
      db.configs[p.p_room_id] = record;
      return Response.json({ status: 'saved', record });
    }
    throw new Error('Unexpected fetch: ' + path);
  });
  return db;
}
const roomId = (number) => `30000000-0000-4000-8000-00000000000${number}`;
const stored = (selection, finishes = {}, extra = {}) => ({ revision: 3, source_revision: 1, snapshot: { photo_key: null, selection, finishes, ...extra } });
const service = () => roomService('http://127.0.0.1:54321', 'sb_secret_test');
const draft = (selection, finishes, share, expected_revision = 0) => ({ expected_revision, source_revision: 1, expected_project_revision: 5, photo_key: null, render_id: null,
  selection, finishes: { ...emptyFinishes(), ...finishes }, share });
const floorOf = (db, number) => db.configs[roomId(number)]?.snapshot.selection.filter((l) => partOf(l.target) === 'piso').map((l) => [l.product_id.split(':')[1], l.quantity]);

test('choosing the floor and walls in one room takes them to the rest of the project', async (t) => {
  const own = stored([line(8, 'Piso', '4')], { floor_from: 'room', ceiling: 'drywall_liso' });
  const db = fakeDatabase(t, {
    visits: [[1, 'Habitación', '2', '3', '2.4'], [2, 'Sala', '4', '5', '2.4'], [3, 'Baño', '2', '2', '2.4'], [4, 'Baño Social', '1', '2', '2.4'], [5, 'Comedor'], [6, '']],
    configs: { [roomId(2)]: stored([line(8, 'Piso', '20'), line(9, 'Iluminación', '3', 'unit')], { ceiling: 'estuco' }, { photo_key: `${owner}/foto.jpg`, render_id: roomId(9) }), [roomId(3)]: own },
  });
  const result = await service().save(owner, roomId(1), draft([line(2, 'Piso', '6')], { wall: 'estucado_liso', ceiling: 'drywall_perimetral' }, ['piso', 'paredes']));
  assert.deepEqual(floorOf(db, 2), [['2', '20']]);
  const sala = db.configs[roomId(2)].snapshot;
  // La foto, el render, la lámpara y el cielo raso de la sala siguen siendo suyos.
  assert.equal(sala.photo_key, `${owner}/foto.jpg`);
  assert.equal(sala.render_id, roomId(9));
  assert.equal(sala.finishes.ceiling, 'estuco');
  assert.equal(sala.finishes.wall, 'estucado_liso');
  assert.equal(sala.selection[1].target, 'Iluminación');
  // Un baño con piso propio lo conserva, pero recibe las paredes, que no había tocado.
  assert.deepEqual(floorOf(db, 3), [['8', '4']]);
  assert.equal(db.configs[roomId(3)].snapshot.finishes.wall, 'estucado_liso');
  assert.equal(db.configs[roomId(3)].snapshot.finishes.wall_from, 'project');
  assert.deepEqual(floorOf(db, 4), [['2', '2']]);
  assert.equal(db.configs[roomId(4)].snapshot.finishes.floor_from, 'project');
  // Sin medidas recibe el estucado y queda esperando el piso; sin espacio elegido no se sabe si lo comparte.
  assert.deepEqual(floorOf(db, 5), []);
  assert.equal(db.configs[roomId(5)].snapshot.finishes.wall, 'estucado_liso');
  assert.deepEqual(result.spread.waiting, [roomId(5)]);
  assert.equal(db.configs[roomId(6)], undefined);
  assert.deepEqual(result.spread.rooms[roomId(2)], { finishes: 4, missing: [] });

  // Quitar el piso en la sala lo quita de todo el proyecto, menos del baño que tiene el suyo.
  const revision = db.configs[roomId(2)].revision;
  await service().save(owner, roomId(2), draft([], { wall: 'estucado_liso', ceiling: 'estuco' }, ['piso'], revision));
  assert.deepEqual([1, 2, 3, 4].map((n) => floorOf(db, n)), [[], [], [['8', '4']], []]);
});

test('the kitchen shares its floor but keeps its own walls', async (t) => {
  const db = fakeDatabase(t, {
    visits: [[1, 'Cocina', '2', '3', '2.4'], [2, 'Sala', '4', '5', '2.4'], [3, 'Habitación', '3', '3', '2.4'], [4, 'Cocina', '3', '3', '2.4']],
    configs: { [roomId(4)]: stored([line(4, 'Paredes', '6')], { wall: 'estucado_liso' }) },
  });
  const walls = (n) => [db.configs[roomId(n)]?.snapshot.finishes.wall, db.configs[roomId(n)]?.snapshot.selection.filter((l) => partOf(l.target) === 'paredes').map((l) => [l.product_id.split(':')[1], l.quantity])];
  // Lo que ya tenía una cocina no es de los demás.
  assert.deepEqual((await service().sync(owner, { project_id: project, skip: [] })).rooms, {});
  // Una pestaña anterior a esta excepción envía también las paredes: solo el piso llega a los demás.
  await service().save(owner, roomId(1), draft([line(2, 'Piso', '6'), line(3, 'Paredes', '24')], { floor_from: 'project', wall_from: 'project' }, ['piso', 'paredes']));
  assert.equal(db.configs[roomId(1)].snapshot.finishes.wall_from, 'room');
  assert.equal(db.configs[roomId(1)].snapshot.finishes.floor_from, 'project');
  assert.deepEqual([1, 2, 3, 4].map((n) => floorOf(db, n)), [[['2', '6']], [['2', '20']], [['2', '9']], [['2', '9']]]);
  assert.deepEqual([walls(2), walls(3)], [[undefined, []], [undefined, []]]);
  // Las del proyecto llegan a los ambientes que no eligieron otras, y las dos cocinas conservan las suyas.
  await service().save(owner, roomId(2), draft([line(2, 'Piso', '20'), line(6, 'Paredes', '43.2')], { floor_from: 'project', wall_from: 'project' }, ['paredes'], db.configs[roomId(2)].revision));
  assert.deepEqual([1, 2, 3, 4].map(walls), [[undefined, [['3', '24']]], [undefined, [['6', '43.2']]], [undefined, [['6', '28.8']]], ['estucado_liso', [['4', '6']]]]);
  // Una cocina sin nada elegido sí las recibe.
  db.visits.push({ ...db.visits[0], id: roomId(5), width: '2', length: '2' });
  await service().sync(owner, { project_id: project, skip: [] });
  assert.deepEqual(walls(5), [undefined, [['6', '19.2']]]);
  const { shared } = await service().get(owner, roomId(1));
  assert.equal(shared.paredes.lines[0].product_id, line(6, '', '').product_id, 'así puede volver a las del proyecto');
});

test('what changes in a bathroom or without sharing stays in that room', async (t) => {
  const db = fakeDatabase(t, { visits: [[1, 'Baño', '2', '3', '2.4'], [2, 'Sala', '4', '5', '2.4']], configs: { [roomId(2)]: stored([line(8, 'Piso', '20')]) } });
  const result = await service().save(owner, roomId(1), draft([line(2, 'Piso', '6')], { floor_from: 'room' }, ['piso']));
  assert.equal(result.spread, undefined);
  assert.deepEqual(db.writes, [roomId(1)]);
  await service().save(owner, roomId(2), draft([line(8, 'Piso', '20')], { ceiling: 'estuco' }, undefined, 3));
  assert.deepEqual(db.writes, [roomId(1), roomId(2)]);
  assert.equal(db.configs[roomId(1)].snapshot.finishes.floor_from, 'room');
});

test('an interrupted share is finished by the same save and a room that changed is read again', async (t) => {
  const db = fakeDatabase(t, { type: 'obra_gris', visits: [[1, 'Cocina'], [2, 'Sala'], [3, 'Habitación']] });
  const chosen = draft([line(2, 'Piso', '1', 'unit')], {}, ['piso']);
  const save = globalThis.fetch;
  let down = true;
  globalThis.fetch = async (url, init) => down && String(init?.body).includes(`"p_room_id":"${roomId(3)}"`) ? new Response('', { status: 500 }) : save(url, init);
  await assert.rejects(service().save(owner, roomId(1), chosen));
  down = false;
  // El reintento llega con la misma revisión: el ambiente ya estaba guardado y solo falta el tercero.
  assert.deepEqual((await service().save(owner, roomId(1), chosen)).spread.waiting, []);
  assert.deepEqual([1, 2, 3].map((n) => floorOf(db, n)), Array(3).fill([['2', '1']]));
  assert.deepEqual(db.writes, [roomId(1), roomId(2), roomId(3)]);
  db.conflicts = 0;
  await service().save(owner, roomId(1), draft([line(4, 'Piso', '1', 'unit')], {}, ['piso'], 1));
  assert.deepEqual([1, 2, 3].map((n) => floorOf(db, n)), Array(3).fill([['4', '1']]));
  globalThis.fetch = save;
});

test('rooms measured later are completed without replacing what someone chose', async (t) => {
  const db = fakeDatabase(t, {
    visits: [[1, 'Habitación Principal', '2', '3', '2.4'], [2, 'Sala', '4', '5', '2.4', 2], [3, 'Baño', '2', '2', '2.4'], [4, 'Comedor', '3', '3', '2.4'], [5, 'Habitación', '3', '3', '2.4']],
    configs: {
      [roomId(1)]: stored([line(2, 'Piso', '6')], { wall: 'estucado_liso' }),
      // Cambió de medidas y tiene un área escrita a mano: guardar no puede quitar el aviso de revisarla.
      [roomId(2)]: stored([line(5, 'Piso balcón', '3')]),
      [roomId(4)]: stored([line(8, 'Piso', '9')]),
    },
  });
  const result = await service().sync(owner, { project_id: project, skip: [roomId(5)] });
  assert.deepEqual(floorOf(db, 2), [['2', '17']]);
  assert.equal(db.configs[roomId(2)].snapshot.review_quantities, true);
  assert.equal(db.configs[roomId(2)].source_revision, 2);
  assert.deepEqual(floorOf(db, 3), [['2', '4']]);
  assert.deepEqual(floorOf(db, 4), [['8', '9']], 'un piso distinto elegido antes de la regla no se cambia solo');
  assert.equal(db.configs[roomId(4)].snapshot.finishes.wall, 'estucado_liso');
  assert.equal(db.configs[roomId(5)], undefined, 'el ambiente abierto se completa en su pantalla');
  assert.deepEqual(Object.keys(result.rooms).sort(), [roomId(2), roomId(3), roomId(4)]);
  const writes = db.writes.length;
  assert.deepEqual((await service().sync(owner, { project_id: project, skip: [roomId(5)] })).rooms, {});
  assert.equal(db.writes.length, writes);
  // Al abrir un ambiente llega lo que tiene el resto del proyecto.
  const { shared } = await service().get(owner, roomId(5));
  assert.equal(shared.paredes.wall, 'estucado_liso');
  assert.equal(shared.piso.lines.length, 1);
  for (const input of [null, {}, { project_id: 'x' }, { project_id: project, skip: 'x' }, { project_id: project, skip: ['x'] }]) await assert.rejects(service().sync(owner, input), /INVALID_ROOM_CONFIGURATION/);
});

test('a tile that covered part of one room is neither multiplied nor removed by the rest', async (t) => {
  const db = fakeDatabase(t, {
    visits: [[1, 'Habitación', '3', '3', '2.4'], [2, 'Sala', '4', '5', '2.4'], [3, 'Baño', '2', '2', '2.4'], [4, 'Comedor', '3', '3']],
    configs: { [roomId(1)]: stored([line(3, 'Paredes', '6')], { wall: 'estucado_liso' }) },
  });
  const walls = (n) => [db.configs[roomId(n)]?.snapshot.selection.map((l) => [l.target, l.quantity]), db.configs[roomId(n)]?.snapshot.finishes.wall];
  await service().sync(owner, { project_id: project, skip: [] });
  assert.deepEqual([2, 3, 4].map(walls), Array(3).fill([[], 'estucado_liso']), 'solo comparte el estucado');
  assert.deepEqual(db.writes.includes(roomId(1)), false);
  // Elegir otras paredes para el proyecto tampoco le quita su enchape.
  const next = await service().save(owner, roomId(4), draft([], { wall: null, wall_from: 'project' }, ['paredes'], 1));
  assert.deepEqual(next.spread.waiting, []);
  assert.deepEqual(walls(1), [[['Pared con enchape', '6']], undefined]);
});

test('a new floor keeps the areas adjusted by hand and nothing that is not a finish is shared', async (t) => {
  const db = fakeDatabase(t, {
    visits: [[1, 'Sala', '4', '5', '2.4'], [2, 'Cocina', '3', '4', '2.4'], [3, 'Comedor', '3', '5', '2.4', 2], [4, 'Baño', '2', '2', '2.4']],
    configs: {
      [roomId(1)]: stored([line(8, 'Piso', '22')], { floor_from: 'project' }),
      [roomId(2)]: stored([line(8, 'Piso', '8.5'), line(3, 'Paredes', '33.6')], { floor_from: 'project', wall_from: 'project' }),
      [roomId(3)]: stored([line(8, 'Piso', '12')], { floor_from: 'project' }),
      [roomId(4)]: stored([line(8, 'Piso', '3')], { floor_from: 'project' }),
    },
  });
  const result = await service().save(owner, roomId(1), draft([line(2, 'Piso', '22'), line(9, 'Pared', '4', 'unit')], { floor_from: 'project' }, ['piso'], 3));
  assert.deepEqual([2, 3, 4].map((n) => floorOf(db, n)), [[['2', '8.5']], [['2', '15']], [['2', '3']]], 'el comedor cambió de medidas: su área se calcula de nuevo');
  assert.equal(db.configs[roomId(1)].snapshot.selection[1].category, 'Iluminación');
  assert.equal(result.record.snapshot.selection[0].category, 'Piso y Pared');
  await service().save(owner, roomId(1), draft([line(2, 'Piso', '22'), line(9, 'Pared', '4', 'unit'), line(5, 'Paredes', '43.2')], { floor_from: 'project', wall_from: 'project' }, ['paredes'], 4));
  assert.deepEqual([2, 4].map((n) => db.configs[roomId(n)].snapshot.selection.map((l) => [l.target, l.quantity])), [[['Piso', '8.5'], ['Paredes', '33.6']], [['Piso', '3'], ['Paredes', '19.2']]]);
});

test('a room closed right after correcting its measures is still recalculated', async (t) => {
  const measures = { width: '3', length: '4', height: '2.4' };
  const db = fakeDatabase(t, {
    visits: [[1, 'Sala', '3', '4', '2.4', 2], [2, 'Cocina', '3', '4.5', '2.4', 2], [3, 'Baño', '3', '4.5', '2.4', 2], [4, 'Comedor', '3', '', '2.4', 2], [5, 'Habitación', '3', '4.5', '2.4', 2]],
    configs: {
      // Cambió la ficha, no las medidas.
      [roomId(1)]: stored([line(2, 'Piso', '10')], {}, { measures }),
      [roomId(2)]: stored([line(2, 'Piso', '12'), line(7, 'Mesón', '3', 'ml')], {}, { measures }),
      [roomId(3)]: stored([line(2, 'Piso', '12')], { floor_from: 'project' }, { measures }),
      // El largo está borrado mientras se corrige.
      [roomId(4)]: stored([line(2, 'Piso', '12')], {}, { measures }),
      [roomId(5)]: stored([line(2, 'Piso', '11')], {}, { measures }),
    },
  });
  const result = await service().sync(owner, { project_id: project, skip: [] });
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => floorOf(db, n)), [[['2', '10']], [['2', '13.5']], [['2', '13.5']], [['2', '12']], [['2', '11']]]);
  assert.deepEqual(Object.keys(result.rooms), [roomId(2), roomId(3)]);
  assert.deepEqual(db.configs[roomId(2)].snapshot.measures, { ...measures, length: '4.5' });
  assert.equal(db.configs[roomId(2)].snapshot.review_quantities, true, 'el mesón va por metros lineales y hay que revisarlo');
  assert.equal(db.configs[roomId(3)].snapshot.review_quantities, undefined);
  // Una medida borrada no hace olvidar las de antes, aunque el ambiente se guarde por otro motivo.
  await service().save(owner, roomId(1), { ...draft([line(2, 'Piso', '10')], { wall: 'estucado_liso', wall_from: 'project' }, ['paredes'], 3), source_revision: 2, measures });
  assert.deepEqual(db.configs[roomId(1)].snapshot.measures, measures);
  assert.deepEqual(db.configs[roomId(4)].snapshot.measures, measures);
  assert.equal(db.configs[roomId(4)].snapshot.finishes.wall, 'estucado_liso');
});

test('what was saved before knowing its category is not billed twice nor copied', async (t) => {
  const db = fakeDatabase(t, {
    visits: [[1, 'Sala', '4', '5', '2.4'], [2, 'Comedor', '3', '4', '2.4'], [3, 'Cocina', '2', '3', '2.4']],
    configs: {
      [roomId(1)]: stored([line(2, 'Piso', '20')], { wall: 'estucado_liso' }),
      [roomId(2)]: stored([line(8, 'Terraza', '12')]),
      [roomId(3)]: stored([line(2, 'Piso', '6'), line(9, 'Pared', '2', 'unit')]),
    },
  });
  await service().sync(owner, { project_id: project, skip: [] });
  const zones = (n) => db.configs[roomId(n)].snapshot.selection.map((l) => [l.target, l.quantity, l.category]);
  assert.deepEqual(zones(2), [['Terraza', '12', 'Piso']], 'ese piso ya cubre el comedor');
  assert.deepEqual(zones(3), [['Piso', '6', 'Piso y Pared'], ['Pared', '2', 'Iluminación']], 'una lámpara no es un enchape');
  assert.equal(db.configs[roomId(3)].snapshot.finishes.wall, 'estucado_liso');
  const { record, shared } = await service().get(owner, roomId(1));
  assert.equal(record.snapshot.selection[0].category, 'Piso y Pared');
  assert.equal(shared.piso.lines[0].category, 'Piso y Pared');
  t.mock.restoreAll();
  const grey = fakeDatabase(t, { type: 'obra_gris', visits: [[1, 'Sala'], [2, 'Comedor']], configs: { [roomId(1)]: stored([line(9, 'Piso', '1', 'unit')]) } });
  await service().sync(owner, { project_id: project, skip: [] });
  assert.deepEqual(grey.writes, []);
});

test('a hand-written area that receives another floor is still flagged, and a blank measure does not mix old and new', async (t) => {
  const measures = { width: '3', length: '4', height: '2.4' };
  const db = fakeDatabase(t, {
    visits: [[1, 'Sala', '4', '5', '2.4'], [2, 'Comedor', '3', '6', '2.4', 2], [3, 'Cocina', '5', '4', '', 2], [4, 'Habitación', '3', '6', '2.4', 2]],
    configs: {
      [roomId(1)]: stored([line(8, 'Piso', '20')], {}, { measures: { width: '4', length: '5', height: '2.4' } }),
      [roomId(2)]: stored([line(8, 'Piso', '11')], {}, { measures }),
      [roomId(3)]: stored([line(8, 'Piso', '12')], {}, { measures }),
      [roomId(4)]: stored([line(8, 'Piso', '12')], {}, { measures }),
    },
  });
  await service().save(owner, roomId(1), draft([line(2, 'Piso', '20')], { floor_from: 'project' }, ['piso'], 3));
  assert.deepEqual([2, 3, 4].map((n) => floorOf(db, n)), [[['2', '11']], [['2', '20']], [['2', '18']]]);
  assert.deepEqual([2, 3, 4].map((n) => !!db.configs[roomId(n)].snapshot.review_quantities), [true, false, false]);
  assert.deepEqual(db.configs[roomId(3)].snapshot.measures, { width: '5', length: '4', height: '2.4' }, 'las medidas guardadas son las del cálculo');
});

test('sharing is validated and only reaches projects of the signed-in advisor', async () => {
  const base = draft([], {}, undefined);
  for (const share of [[], ['piso'], ['piso', 'paredes']]) assert.equal(validRoomConfiguration({ ...base, share }), true);
  for (const share of ['piso', ['techo'], ['piso', 'piso'], null]) assert.equal(validRoomConfiguration({ ...base, share }), false);
  assert.equal(validRoomConfiguration({ ...base, review_quantities: 'si' }), false);
  for (const measures of [undefined, {}, { width: '3', length: '', height: '2.4' }]) assert.equal(validRoomConfiguration({ ...base, measures }), true);
  for (const measures of [null, [], 'x', { width: 3 }, { depth: '3' }, { width: '9'.repeat(41) }]) assert.equal(validRoomConfiguration({ ...base, measures }), false);
  const calls = [];
  const rooms = { sync: async (...args) => { calls.push(args); return { rooms: {}, waiting: [] }; } };
  const config = { url: 'http://127.0.0.1:54321', key: 'sb_publishable_test' };
  const send = (body, owned, headers = { Authorization: 'Bearer test' }) => handleApi(new Request('http://localhost/rooms/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }),
    ['rooms', 'sync'], config, { rooms, fetcher: async (url) => Response.json(String(url).endsWith('/rpc/current_user_role') ? 'asesor' : String(url).includes('/auth/') ? { id: owner } : owned ? [{ id: project, owner_id: owner }] : []) });
  assert.equal((await send({ project_id: project }, true, {})).status, 401);
  assert.equal((await send({ project_id: project }, false)).status, 404);
  assert.equal((await send({ project_id: '../otro' }, true)).status, 400);
  assert.equal(calls.length, 0);
  assert.equal((await send({ project_id: project }, true)).status, 200);
  assert.deepEqual(calls, [[owner, { project_id: project }]]);
});
