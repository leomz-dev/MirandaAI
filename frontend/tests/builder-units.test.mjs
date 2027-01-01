import test from 'node:test';
import assert from 'node:assert/strict';
import { canPublish, draftOf, groupUnits, inWords, knownNames, sameDraft, stateLabel, unitIssues, unitPending } from '../app/lib/builder-units.ts';

const all = ['Barranquilla', 'Bogotá', 'Cali', 'Medellín'];
const unit = (more = {}) => ({ id: 'u1', version: 'v', state: 'published', builder: 'Constructora Álamo', project: 'Torre Peñón', project_id: 'p1',
  area_m2: 56, plan_path: 'a.webp', plan_label: null, zones: 6, projects: 0, priced_cities: all, ...more });
const draft = (more = {}) => ({ builder: 'Constructora Álamo', builder_as: 'listed', project: 'Torre Peñón', area: '60', plan_label: '', ...more });
const units = [unit(), unit({ id: 'u2', area_m2: 63.5 }), unit({ id: 'u3', project: 'Alba', project_id: 'p2' }), unit({ id: 'u4', builder: 'Amaral', project: 'Faro', project_id: 'p3' })];

test('a name written another way uses the builder and project that already exist', () => {
  assert.deepEqual(knownNames(draft({ builder: ' constructora  alamo', project: 'TORRE PEÑÓN' }), units), { builder: 'Constructora Álamo', project: 'Torre Peñón' });
  assert.deepEqual(knownNames(draft({ builder: 'Amaral' }), units), { builder: 'Amaral', project: undefined });
  // La ñ no es una n con adorno.
  assert.equal(knownNames(draft({ project: 'Torre Penon' }), units).project, undefined);
  assert.deepEqual(knownNames(draft({ builder: 'Nueva' }), units), { builder: undefined, project: undefined });
});

test('the form says what is missing or repeated before sending anything', () => {
  assert.deepEqual(unitIssues(draft(), units), {});
  assert.deepEqual(Object.keys(unitIssues(draftOf(), units)), ['builder', 'project', 'area']);
  for (const area of ['0', '1000', '-3', 'x', '56.555']) assert.ok(unitIssues(draft({ area }), units).area, area);
  assert.match(unitIssues(draft({ builder: 'constructora alamo', area: '63.5' }), units).area, /ya está en este proyecto/);
  assert.deepEqual(unitIssues(draft({ project: 'Alba', area: '63.5' }), units), {});
});

test('correcting a unit does not collide with itself, only with others', () => {
  const [current] = units;
  assert.deepEqual(unitIssues(draftOf(current), units, current), {});
  const renamed = (builder) => ({ ...draftOf(current), builder, builder_as: 'renamed' });
  assert.deepEqual(unitIssues({ ...renamed('Álamo'), project: 'Torre Peñón II' }, units, current), {});
  assert.match(unitIssues(renamed('amaral'), units, current).builder, /Ya hay otra/);
  assert.ok(unitIssues({ ...draftOf(current), project: 'ALBA' }, units, current).project);
  // Aunque cambie el nombre del proyecto, sigue siendo el mismo.
  assert.ok(unitIssues({ ...draftOf(current), project: 'Otro', area: '63.5' }, units, current).area);
  assert.ok(sameDraft(draftOf(current), { ...draftOf(current), area: '56.00', builder: 'Constructora Álamo ' }));
  assert.ok(!sameDraft(draftOf(current), { ...draftOf(current), builder: 'constructora álamo' }));
});

test('choosing another builder moves the project there, and never collides with the name of the builder', () => {
  const [current] = units, moved = (more) => ({ ...draftOf(current), ...more });
  assert.deepEqual(unitIssues(moved({ builder: 'Amaral' }), units, current), {});
  assert.match(unitIssues(moved({ builder: 'Amaral', project: 'FARO' }), units, current).project, /otro proyecto con ese nombre/);
  // «Alba» está en la constructora de la que sale: allí deja de estorbar.
  assert.deepEqual(unitIssues(moved({ builder: 'Nueva', builder_as: 'new', project: 'Alba' }), units, current), {});
  assert.deepEqual(unitIssues(moved({ builder: ' ', builder_as: 'new' }), units, current), { newBuilder: 'Escribe el nombre de la constructora.' });
  assert.match(unitIssues(moved({ builder: '', builder_as: 'renamed' }), units, current).builder, /Escribe el nombre/);
  assert.equal(unitIssues(draftOf(), units).builder, 'Elige la constructora.');
});

test('the list tells the state and what is still missing', () => {
  assert.equal(stateLabel(unit()), 'Publicado');
  assert.equal(stateLabel(unit({ state: 'review', plan_path: null, zones: 0, priced_cities: [] })), 'En revisión · faltan plano, zonas y precios');
  assert.equal(stateLabel(unit({ priced_cities: ['Cali'] })), 'Publicado · faltan precios');
  assert.equal(stateLabel(unit({ state: 'retired', zones: 0 })), 'Retirado');
  assert.deepEqual(unitPending(unit()), []);
  assert.deepEqual([inWords([]), inWords(['a']), inWords(['a', 'b'])], ['', 'a', 'a y b']);
  assert.ok(canPublish(unit({ state: 'review', priced_cities: [] })));
  for (const missing of [{ plan_path: null }, { zones: 0 }]) assert.ok(!canPublish(unit({ state: 'review', ...missing })));
  assert.ok(canPublish(unit({ state: 'retired', plan_path: null, zones: 0 })));
});

test('the search finds builders, projects and sizes without minding accents', () => {
  const found = query => groupUnits(units, query).map(g => [g.builder, g.units.map(u => u.id)]);
  assert.deepEqual(found(''), [['Constructora Álamo', ['u1', 'u2', 'u3']], ['Amaral', ['u4']]]);
  assert.deepEqual(found('peñon alamo'), [['Constructora Álamo', ['u1', 'u2']]]);
  assert.deepEqual(found('63,5'), [['Constructora Álamo', ['u2']]]);
  assert.deepEqual(found('zzz'), []);
});
