import test from 'node:test';
import assert from 'node:assert/strict';
import {formatCOP,parseCOP,priceIssues,rebasePrices,samePrices,shiftDate} from '../app/lib/price-form.ts';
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

test('a price must be more than zero and a reference is always charged by the same unit', () => {
  assert.match(priceIssues([{...rate, amount_cop:'0'}], cities)['0-amount'], /mayor que cero/);
  assert.match(priceIssues([rate, {...rate, city:'Barranquilla', unit:'ml'}], cities)['1-unit'], /m²/);
});

test('opening the editor shows what the quotation uses plus the changes not applied yet', () => {
  const live = [{...rate, test:true}, {...rate, city:'Cali', amount_cop:'74400', test:true}];
  assert.deepEqual(rebasePrices([], [], live), live);
  // Un cambio propio manda en su ciudad y sus fechas; lo demás sigue como está.
  const mine = {...rate, amount_cop:'90000'}, before = {...rate, valid_from:'2026-01-01', valid_until:'2027-01-01'};
  assert.deepEqual(rebasePrices([mine, before], [], live), [before, mine, live[1]]);
});

test('saving my change never brings back a price that another administrator already replaced', () => {
  const bogota = {...rate, test:true}, cali = {...rate, city:'Cali', amount_cop:'74400', test:true};
  const base = [bogota, cali], mine = {...rate, amount_cop:'90000'}, theirs = {...rate, city:'Cali', amount_cop:'80000'};
  // Nadie más tocó nada: se respeta lo escrito, en su orden y aunque esté a medias.
  const unfinished = [cali, {...mine, city:''}];
  assert.equal(rebasePrices(unfinished, base, [cali, bogota]), unfinished);
  // Otra persona cambió Cali, o la retiró, mientras yo cambiaba Bogotá.
  assert.deepEqual(rebasePrices([mine, cali], base, [bogota, theirs]), [mine, theirs]);
  assert.deepEqual(rebasePrices([mine, cali], base, [bogota]), [mine]);
  // Yo quité Cali y otra persona cambió Bogotá: valen las dos cosas.
  const newer = {...rate, amount_cop:'81000'};
  assert.deepEqual(rebasePrices([bogota], base, [newer, cali]), [newer]);
  // Los dos cambiamos la misma ciudad y fechas: queda la mía, para que yo decida.
  assert.deepEqual(rebasePrices([mine, cali], base, [newer, cali]), [mine, cali]);
  // Yo quité Cali y otra persona le cambió el precio: sigue quitada, pendiente de que yo lo confirme.
  assert.deepEqual(rebasePrices([mine], base, [bogota, theirs]), [mine]);
});

test('a change for some dates leaves the price of the other dates as it is', () => {
  const winter = {...rate, amount_cop:'70000', valid_from:'2026-12-01', valid_until:'2027-03-01'};
  // Borrador antiguo, sin tarifas de partida: solo tiene cambios propios.
  assert.deepEqual(rebasePrices([winter], [], [rate]), [winter, {...rate, valid_from:'2027-03-01'}]);
  const middle = {...winter, valid_from:'2027-03-01', valid_until:'2027-06-01'};
  assert.deepEqual(rebasePrices([middle], [], [rate]), [{...rate, valid_until:'2027-03-01'}, middle, {...rate, valid_from:'2027-06-01'}]);
  // Yo añadí 2028 y otra persona alargó 2027 hasta 2028: 2027 queda con su precio y 2028 con el mío.
  const next = {...rate, amount_cop:'90000', valid_from:'2028-01-01', valid_until:'2029-01-01'};
  const longer = {...rate, amount_cop:'80000', valid_until:'2029-01-01'};
  assert.deepEqual(rebasePrices([rate, next], [rate], [longer]), [{...longer, valid_until:'2028-01-01'}, next]);
  // Una tarifa a medio escribir todavía no quita fechas a nadie.
  const typing = {...rate, amount_cop:'9', valid_from:''};
  assert.deepEqual(rebasePrices([rate, typing], [rate], [longer]), [typing, longer]);
});

test('prices are the same in any order, but a test price is not the same as a confirmed one', () => {
  const other = {...rate, city:'Barranquilla'};
  assert.equal(samePrices([rate, other], [other, {...rate, test:false}]), true);
  assert.equal(samePrices([rate], [{...rate, test:true}]), false);
  assert.equal(samePrices([rate], [rate, other]), false);
  assert.equal(samePrices([rate], [{...rate, valid_until:'2028-02-01'}]), false);
});
