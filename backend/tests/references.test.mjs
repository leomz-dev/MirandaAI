import test from 'node:test';
import assert from 'node:assert/strict';
import { indexApprovedReference,fuseReferenceRanks } from '../src/references.ts';
test('RAG excludes unapproved references and does not index mismatched embeddings',async()=>{
 const ref={assetId:'a',productId:'p',sha256:'a'.repeat(64),approved:false,description:'test',modelVersion:'visual-v1'};
 let writes=0;const provider={modelVersion:'visual-v1',dimensions:2,embedVerifiedImage:async()=>[1,2]};const index={upsert:async()=>{writes++;}};
 await assert.rejects(indexApprovedReference(ref,provider,index,new AbortController().signal),/NOT_APPROVED/);
 await assert.rejects(indexApprovedReference({...ref,approved:true,modelVersion:'old'},provider,index,new AbortController().signal),/VERSION_MISMATCH/);
 await indexApprovedReference({...ref,approved:true},provider,index,new AbortController().signal);
 assert.equal(writes,1);
 const ranked=fuseReferenceRanks(['p','forbidden'],['p','q'],['q'],new Set(['p','q']));
 assert.deepEqual(new Set(ranked.map(r=>r.productId)),new Set(['p','q']));
});
