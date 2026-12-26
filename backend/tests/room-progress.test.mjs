import test from 'node:test';
import assert from 'node:assert/strict';
import { roomChoices, roomProgress } from '../src/room-progress.ts';

const measures = { width: '2', length: '3', wallHeight: '2.4' };
test('obra gris expects floor, walls and ceiling, and is never measured', () => {
  const at = snapshot => roomProgress({}, roomChoices(snapshot), true);
  assert.deepEqual(at(null), { state: 'empty', label: 'Sin empezar', missing: ['piso', 'muros', 'cielo raso'] });
  assert.equal(at({ selection: [{ target: 'Piso' }] }).label, 'En proceso · Falta: muros, cielo raso');
  assert.equal(at({ selection: [{ target: 'Piso' }, { target: 'Paredes' }], finishes: { ceiling: 'sin_intervencion' } }).state, 'ready');
  // Un mueble solo no completa nada, pero el ambiente ya se empezó.
  assert.equal(at({ selection: [{ target: 'Muebles' }] }).state, 'started');
});
test('remodelación needs its measures and one finish; everything else is optional', () => {
  const one = roomChoices({ selection: [{ target: 'Grifería' }] });
  assert.equal(roomProgress(measures, one, false).state, 'ready');
  assert.equal(roomProgress({ ...measures, length: '' }, one, false).label, 'En proceso · Falta: largo');
  assert.equal(roomProgress(measures, roomChoices(null), false).label, 'En proceso · Falta: acabados');
  assert.equal(roomProgress({}, roomChoices(null), false).label, 'Sin empezar');
});
test('an unknown room says so instead of looking empty', () => {
  assert.equal(roomProgress({}, undefined, true).state, 'unknown');
  assert.equal(roomProgress(measures, undefined, false).label, 'Con medidas');
});
