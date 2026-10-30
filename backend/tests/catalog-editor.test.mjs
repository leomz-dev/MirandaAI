import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {catalogEditor,validateCatalogEdit} from '../src/catalog-editor.ts';
const owner='00000000-0000-4000-8000-000000000001';
const id='10000000-0000-4000-8000-000000000001:2';
const price=(year)=>({city:'Bogotá',unit:'m2',amount_cop:'85000',valid_from:`${year}-01-01`,valid_until:`${year+1}-01-01`});
const draft={revision:0,name:'Piso',category:'Pisos',material:'Porcelanato',finish:'Blanco',dimensions:'60x60',prices:[price(2026),price(2028)]};
test('price drafts keep separate years, reject overlaps and noninteger currency',()=>{
 assert.equal(validateCatalogEdit(draft),true);
 assert.equal(validateCatalogEdit({...draft,prices:[price(2026),price(2026)]}),false);
 assert.equal(validateCatalogEdit({...draft,prices:[{...price(2026),city:' bogotá '},price(2026)]}),false);
 for(const amount of ['-1','85000.50','85.000','1e6',''])assert.equal(validateCatalogEdit({...draft,prices:[{...price(2026),amount_cop:amount}]}),false);
 assert.equal(validateCatalogEdit({...draft,prices:[{...price(2026),valid_from:'2026-02-30'}]}),false);
});
test('local edits persist, isolate users, and reject stale saves without losing existing prices',()=>{
 const dir=mkdtempSync(join(tmpdir(),'miranda-catalog-'));
 try{
  const editor=catalogEditor(dir,owner);assert.equal(editor.save(id,draft).revision,1);
  assert.equal(catalogEditor(dir,owner).read()[id].prices[1].valid_from,'2028-01-01');
  assert.throws(()=>editor.save(id,{...draft,name:'Stale'}),e=>e.status===409);
  assert.equal(editor.read()[id].name,'Piso');
  assert.deepEqual(catalogEditor(dir,'00000000-0000-4000-8000-000000000002').read(),{});
  assert.equal(editor.save(id,{...draft,revision:1,name:'Actualizado'}).revision,2);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
