import test from 'node:test';
import assert from 'node:assert/strict';
import { currentPeriod, periodIssues, sameBasePrices, toPeriods, toPrices } from '../app/lib/base-finishes.ts';

const price = (finish, amount_cop, more = {}) => ({ item: 'cielo_raso', finish, amount_cop, valid_from: '2027-01-01', valid_until: '2028-01-01', ...more });
const next = { valid_from: '2028-01-01', valid_until: '2029-01-01' };

test('prices with the same dates are edited together and come back the same', () => {
  const prices = [price('estuco', '36000', { test: true }), price('drywall_liso', '92000'), price('estuco', '38000', next)];
  const periods = toPeriods(prices);
  assert.deepEqual(periods.map(p => [p.valid_from, Object.keys(p.amounts)]),
    [['2027-01-01', ['cielo_raso-estuco', 'cielo_raso-drywall_liso']], ['2028-01-01', ['cielo_raso-estuco']]]);
  assert.ok(sameBasePrices(toPrices(periods), prices));
  assert.ok(sameBasePrices(prices, [...prices].reverse()));
  // Confirmar un precio de prueba es un cambio aunque el valor sea el mismo.
  assert.ok(!sameBasePrices(prices, [price('estuco', '36000'), ...prices.slice(1)]));
});

test('an empty amount is a finish without a price, not a price of zero', () => {
  const [period] = toPeriods([price('estuco', '36000'), price('drywall_liso', '92000')]);
  period.amounts['cielo_raso-estuco'] = { amount_cop: '' };
  assert.deepEqual(toPrices([period]), [price('drywall_liso', '92000')]);
  assert.deepEqual(periodIssues([period]), {});
});

test('each problem is shown on its own field', () => {
  const amounts = { 'cielo_raso-estuco': { amount_cop: '36000' } };
  const issues = list => Object.keys(periodIssues(list));
  assert.deepEqual(issues([{ valid_from: '', valid_until: '', amounts }]), ['0-from', '0-until']);
  assert.deepEqual(issues([{ valid_from: '2027-05-01', valid_until: '2027-05-01', amounts }]), ['0-until']);
  for (const amount_cop of ['0', '12,5', 'mil', '1'.repeat(13)])
    assert.deepEqual(issues([{ valid_from: '2027-01-01', valid_until: '2028-01-01', amounts: { 'cielo_raso-estuco': { amount_cop } } }]), ['0-cielo_raso-estuco']);
  // Una vigencia sin ningún precio no se guarda: sus fechas no estorban.
  assert.deepEqual(issues([{ valid_from: '', valid_until: '', amounts: {} }]), []);
});

test('two periods only collide when they price the same finish', () => {
  const period = (finish, valid_from, valid_until) => ({ valid_from, valid_until, amounts: { [`cielo_raso-${finish}`]: { amount_cop: '1' } } });
  const year = period('estuco', '2027-01-01', '2028-01-01');
  assert.match(periodIssues([year, period('estuco', '2027-12-31', '2029-01-01')])['1-from'], /se cruzan/);
  assert.deepEqual(periodIssues([year, period('estuco', '2028-01-01', '2029-01-01')]), {});
  assert.deepEqual(periodIssues([year, period('drywall_liso', '2027-06-01', '2029-01-01')]), {});
});

test('the editor opens on the period in force, or the next one', () => {
  const periods = toPeriods([price('estuco', '1'), price('estuco', '2', next)]);
  assert.equal(currentPeriod(periods, '2026-12-29'), 0);
  assert.equal(currentPeriod(periods, '2027-12-31'), 0);
  assert.equal(currentPeriod(periods, '2028-01-01'), 1);
  assert.equal(currentPeriod(periods, '2030-01-01'), 1);
  assert.equal(currentPeriod([], '2027-01-01'), 0);
});
