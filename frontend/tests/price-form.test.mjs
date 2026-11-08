import test from 'node:test';
import assert from 'node:assert/strict';
import {formatCOP,parseCOP,shiftDate} from '../app/lib/price-form.ts';
test('COP separators preserve whole pesos and reject fractional or malformed input',()=>{
 assert.equal(formatCOP('85000'),'85.000');assert.equal(parseCOP('$ 85.000 COP'),'85000');assert.equal(parseCOP('85.000,00'),'85000');assert.equal(parseCOP('12,5'),'12,5');assert.equal(parseCOP('1.2.3'),'1.2.3');assert.equal(parseCOP(''),'');
});
test('inclusive display preserves the backend exclusive end across year and leap boundaries',()=>{
 assert.equal(shiftDate('2026-12-31',1),'2027-01-01');assert.equal(shiftDate('2028-03-01',-1),'2028-02-29');assert.equal(shiftDate('2027-02-29',1),'');assert.equal(shiftDate('',1),'');assert.equal(shiftDate(shiftDate('2028-12-31',1),-1),'2028-12-31');
});
