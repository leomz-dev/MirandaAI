import test from 'node:test';
import assert from 'node:assert/strict';
import {labelPoint} from '../app/lib/plan-geometry.ts';

const near = ([x, y], [a, b], delta = 0.02) => assert.ok(Math.hypot(x - a, y - b) < delta, `${x},${y}`);

test('la etiqueta queda en el centro de un espacio rectangular', () => {
  near(labelPoint([[0.1, 0.2], [0.5, 0.2], [0.5, 0.4], [0.1, 0.4]]), [0.3, 0.3]);
});

test('en un espacio en L la etiqueta cae dentro del espacio y lejos de los muros', () => {
  // El promedio de esquinas de esta L (0,333 · 0,567) queda en el hueco.
  const [x, y] = labelPoint([[0.1, 0.1], [0.2, 0.1], [0.2, 0.7], [0.7, 0.7], [0.7, 0.9], [0.1, 0.9]]);
  assert.ok((x < 0.2 && x > 0.1 && y > 0.1 && y < 0.9) || (y > 0.7 && y < 0.9 && x > 0.1 && x < 0.7), `${x},${y}`);
  assert.ok(Math.min(y - 0.7, 0.9 - y, x - 0.1, 0.7 - x) > 0.05 || (x > 0.13 && x < 0.17), `${x},${y}`);
});

test('las esquinas añadidas en un lado no arrastran la etiqueta', () => {
  near(labelPoint([[0, 0], [0.1, 0], [0.2, 0], [0.3, 0], [0.4, 0], [0.4, 0.4], [0, 0.4]]), [0.2, 0.2]);
});
