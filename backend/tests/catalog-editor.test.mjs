import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCatalogEdit} from '../src/catalog-editor.ts';
const price=(year)=>({city:'Bogotá',unit:'m2',amount_cop:'85000',valid_from:`${year}-01-01`,valid_until:`${year+1}-01-01`});
const draft={revision:0,name:'Piso',category:'Pisos',material:'Porcelanato',finish:'Blanco',dimensions:'60x60',prices:[price(2026),price(2028)]};
test('price drafts keep separate years, reject overlaps and noninteger currency',()=>{
 assert.equal(validateCatalogEdit(draft),true);
 assert.equal(validateCatalogEdit({...draft,prices:[price(2026),price(2026)]}),false);
 assert.equal(validateCatalogEdit({...draft,prices:[{...price(2026),city:' bogotá '},price(2026)]}),false);
 for(const amount of ['-1','85000.50','85.000','1e6',''])assert.equal(validateCatalogEdit({...draft,prices:[{...price(2026),amount_cop:amount}]}),false);
 assert.equal(validateCatalogEdit({...draft,prices:[{...price(2026),valid_from:'2026-02-30'}]}),false);
});
