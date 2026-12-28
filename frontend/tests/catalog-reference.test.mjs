import test from 'node:test';
import assert from 'node:assert/strict';
import { knownCategory, nextCode, referenceIssues, sameDetails, toggleSpace } from '../app/lib/catalog-reference.ts';

const codes = [['PIS-001', 'Piso'], ['PIS-019 ', 'Piso'], ['MUE-070', 'Mueble Alto / Bajo'], ['MUE-005', 'Mueble de Baño'], ['MUE-062', 'Mueble de Baño'],
  ['MES-004', 'Mueble de Baño'], ['LAV-003', 'Grifería'], ['GRI-011', 'Grifería'], ['GRI-012', 'Grifería'], ['SINNUMERO', 'Puertas']].map(([sku, category]) => ({ sku, category }));
const details = { sku: 'PIS-020', name: 'Piso', category: 'Piso', material: '', finish: '', dimensions: '', spaces: ['Todos'] };

test('the suggested code follows the category and never repeats one of another category', () => {
  assert.equal(nextCode('Piso', codes), 'PIS-020');
  assert.equal(nextCode(' piso ', codes), 'PIS-020');
  // Los muebles comparten prefijo entre categorías: manda el número más alto de todas.
  assert.equal(nextCode('Mueble de Baño', codes), 'MUE-071');
  assert.equal(nextCode('Griferia', codes), 'GRI-013');
  assert.equal(nextCode('Electrodomésticos', codes), 'ELE-001');
  assert.equal(nextCode('Ático', codes), 'ATI-001');
  assert.equal(nextCode('Piso', [{ sku: 'PIS-999', category: 'Piso' }]), 'PIS-1000');
  assert.equal(nextCode('', codes), '');
  assert.equal(nextCode('7', codes), '');
});
test('a category typed differently joins the one that exists', () => {
  assert.equal(knownCategory('griferia ', codes), 'Grifería');
  assert.equal(knownCategory(' Electrodomésticos ', codes), 'Electrodomésticos');
});
test('the form explains what is missing and refuses a code already in use', () => {
  assert.deepEqual(referenceIssues(details, codes), {});
  assert.deepEqual(Object.keys(referenceIssues({ ...details, name: ' ', category: '', sku: '' }, codes)).sort(), ['category', 'name', 'sku']);
  for (const sku of ['pis-019', ' PIS-019 ']) assert.match(referenceIssues({ ...details, sku }, codes).sku, /PIS-019 ya existe/);
  assert.match(referenceIssues({ ...details, sku: 'PIS 20' }, codes).sku, /Usa solo/);
  assert.deepEqual(referenceIssues({ ...details, sku: 'PIS-019' }, null), {});
});
test('a reference is always offered somewhere', () => {
  assert.deepEqual(toggleSpace(['Todos'], 'Cocina'), ['Cocina']);
  assert.deepEqual(toggleSpace(['Cocina'], 'Baño'), ['Cocina', 'Baño']);
  assert.deepEqual(toggleSpace(['Cocina'], 'Cocina'), ['Todos']);
  assert.deepEqual(toggleSpace(['Cocina', 'Baño'], 'Todos'), ['Todos']);
});
test('comparing cards ignores the order of rooms and extra spaces', () => {
  assert.ok(sameDetails({ ...details, spaces: ['Cocina', 'Baño'] }, { ...details, sku: 'X', name: 'Piso ', spaces: ['Baño', 'Cocina'] }));
  assert.ok(!sameDetails(details, { ...details, finish: 'Mate' }));
});
