// Provider-neutral indexing: no model, credentials, credits or remote writes here.
export type VerifiedReference = { assetId:string;productId:string;sha256:string;approved:boolean;description:string;modelVersion:string };
export interface ImageEmbeddingProvider { modelVersion:string; dimensions:number; embedVerifiedImage(assetId:string,signal:AbortSignal):Promise<number[]>; }
export interface ReferenceIndex { upsert(input:{assetId:string;productId:string;sha256:string;modelVersion:string;embedding:number[]}):Promise<void>; }
export async function indexApprovedReference(reference:VerifiedReference,provider:ImageEmbeddingProvider,index:ReferenceIndex,signal:AbortSignal) {
 if(!reference.approved)throw new Error('REFERENCE_NOT_APPROVED');
 if(reference.modelVersion!==provider.modelVersion)throw new Error('EMBEDDING_VERSION_MISMATCH');
 signal.throwIfAborted();
 const embedding=await provider.embedVerifiedImage(reference.assetId,signal);
 if(embedding.length!==provider.dimensions||embedding.some(n=>!Number.isFinite(n)))throw new Error('INVALID_EMBEDDING');
 signal.throwIfAborted();
 // Production repository must atomically recheck current asset approval/hash before
 // publishing this index version. Hash+model version is the deduplication key.
 await index.upsert({assetId:reference.assetId,productId:reference.productId,sha256:reference.sha256,modelVersion:provider.modelVersion,embedding});
}
export function fuseReferenceRanks(keyword:string[],text:string[],visual:string[],approvedIds:Set<string>,limit=10) {
 const scores=new Map<string,number>();
 for(const list of [keyword,text,visual]) [...new Set(list)].forEach((id,index)=>{if(approvedIds.has(id))scores.set(id,(scores.get(id)??0)+1/(60+index+1));});
 return [...scores.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,Math.max(1,Math.min(limit,25))).map(([productId,score])=>({productId,score}));
}
