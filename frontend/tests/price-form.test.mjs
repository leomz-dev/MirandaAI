import test from 'node:test';
import assert from 'node:assert/strict';
import {formatCOP,parseCOP,priceIssues,shiftDate} from '../app/lib/price-form.ts';
test('COP separators preserve whole pesos and reject fractional or malformed input',()=>{
 assert.equal(formatCOP('85000'),'85.000');assert.equal(parseCOP('$ 85.000 COP'),'85000');assert.equal(parseCOP('85.000,00'),'85000');assert.equal(parseCOP('12,5'),'12,5');assert.equal(parseCOP('1.2.3'),'1.2.3');assert.equal(parseCOP(''),'');
});
test('inclusive display preserves the backend exclusive end across year and leap boundaries',()=>{
 assert.equal(shiftDate('2026-12-31',1),'2027-01-01');assert.equal(shiftDate('2028-03-01',-1),'2028-02-29');assert.equal(shiftDate('2027-02-29',1),'');assert.equal(shiftDate('',1),'');assert.equal(shiftDate(shiftDate('2028-12-31',1),-1),'2028-12-31');
});

const cities = ['Barranquilla', 'Bogotá'];
const rate = {city:'Bogotá', unit:'m2', amount_cop:'85000', valid_from:'2027-01-01', valid_until:'2028-01-01'};

test('the editor requires a project city and preserves an unavailable legacy city for correction', () => {
  assert.ok(priceIssues([{...rate, city:''}], cities)['0-city']);
  const old = {...rate, city:'Ciudad de prueba'};
  assert.match(priceIssues([old], cities)['0-city'], /Ciudad de prueba/);
  assert.equal(old.city, 'Ciudad de prueba');
});

test('rates may run concurrently across cities but cannot overlap within one city, even with different units', () => {
  assert.deepEqual(priceIssues([rate, {...rate, city:'Barranquilla'}], cities), {});
  assert.deepEqual(priceIssues([rate, {...rate, valid_from:'2028-01-01', valid_until:'2028-01-02'}], cities), {});
  const overlap = {...rate, unit:'ml', valid_from:'2027-12-31'};
  assert.match(priceIssues([rate, overlap], cities)['1-from'], /tarifa 1 de Bogotá/);
});
