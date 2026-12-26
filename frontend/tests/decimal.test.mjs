import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalDecimal, shownDecimal } from '../app/lib/decimal.ts';
import { byArea, projectProgress } from '../app/lib/project-progress.ts';

test('a quantity may be typed with comma or point and is stored with a point', () => {
  for (const [typed, stored] of [['12,5', '12.5'], ['12.5', '12.5'], ['1.250,5', '1250.5'], [',5', '0.5'], ['12,', '12'], ['', '']]) {
    assert.equal(canonicalDecimal(typed), stored, typed);
  }
  assert.equal(shownDecimal('12.5'), '12,5');
  assert.equal(canonicalDecimal(shownDecimal('33.6')), '33.6');
});

test('the project list counts finished rooms with the same rule as the plan and the quotation', () => {
  const room = (id, more = {}) => ({ id, revision: 1, width: '', length: '', wallHeight: '', ...more });
  const measures = { width: '2', length: '3', wallHeight: '2.4' };
  const known = { a: { finishes: 3, missing: [] }, b: { finishes: 1, missing: ['muros', 'cielo raso'] } };
  const choicesOf = visit => known[visit.id];
  const visits = [room('a', measures), room('b')];
  const works = { projectType: 'obra_gris', builderUnitId: 'u', visits };
  assert.equal(byArea(works), true);
  assert.equal(projectProgress(works, choicesOf).label, '1 de 2 ambientes listos');
  // En Remodelación basta un acabado, pero hacen falta las medidas.
  assert.equal(projectProgress({ projectType: 'remodelacion', visits: [room('a', measures), room('b', measures)] }, choicesOf).label, '2 de 2 ambientes listos');
  assert.equal(projectProgress({ projectType: 'remodelacion', visits }, choicesOf).label, '1 de 2 ambientes listos');
  // Sin respuesta del servidor no se inventa un avance.
  assert.equal(projectProgress(works, () => undefined).label, '2 ambientes');
  assert.equal(projectProgress({ visits: [] }, choicesOf).label, 'Sin ambientes');
});
