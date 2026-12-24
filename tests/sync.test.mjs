import test from 'node:test';
import assert from 'node:assert/strict';
import {planSync,acknowledge,fingerprint} from '../sync-core.mjs';
const card=(id,back='A',reviews=0)=>({id,front:'Q',back,tags:'',deck:'D',due:0,interval:0,reviews,lapses:0});
const row=(c,version,id=c?.id)=>({card_id:id,version,card:c});
test('initial upload, download, and identical cards do not duplicate',async()=>{
 const a=card('a'),b=card('b');
 let r=await planSync([a],[],[]);assert.equal(r.pushes.length,1);assert.equal(r.pushes[0].expected_version,0);
 acknowledge(r,[{card_id:'a',version:1}],r.pushes);
 r=await planSync([],[],[row(a,1)]);assert.deepEqual(r.upserts,[a]);assert.equal(r.pushes.length,0);
 r=await planSync([a,b],[],[row(a,1)]);assert.deepEqual(r.pushes.map(c=>c.card_id),['b']);
});
test('FSRS review and deletion propagate independently and do not re-upload unchanged data',async()=>{
 const a=card('a'),b=card('b'),baseline=[['a',1,await fingerprint(a)],['b',2,await fingerprint(b)]];
 const updated={...a,reviews:1,fsrs:{stability:2,last_review:'2026-12-24T00:00:00Z'}};
 let r=await planSync([updated,b],baseline,[row(null,3,'b')]);
 assert.deepEqual(r.deletes,['b']);assert.deepEqual(r.pushes.map(c=>c.card),[updated]);
 acknowledge(r,[{card_id:'a',version:4}],r.pushes);
 r=await planSync([updated],r.baseline,[row(updated,4),row(null,3,'b')]);assert.equal(r.pushes.length,0);assert.equal(r.deletes.length,0);
});
test('same-card conflict stops or resolves by explicit choice',async()=>{
 const a=card('a'),base=[['a',1,await fingerprint(a)]],local=card('a','local'),cloud=card('a','remote');
 let r=await planSync([local],base,[row(cloud,2)]);assert.deepEqual(r.conflicts,['a']);assert.equal(r.pushes.length,0);
 r=await planSync([local],base,[row(cloud,2)],'local');assert.equal(r.pushes[0].expected_version,2);
 r=await planSync([local],base,[row(cloud,2)],'cloud');assert.deepEqual(r.upserts,[cloud]);
 r=await planSync([],base,[row(cloud,2)],'stop',['a']);assert.deepEqual(r.conflicts,['a']);
 r=await planSync([],base,[row(cloud,2)]);assert.deepEqual(r.upserts,[cloud]);assert.equal(r.pushes.length,0);
});
test('retry after remote commit, JSON key order and stale cursor are safe',async()=>{
 const a=card('a'),b=card('a','changed'),base=[['a',1,await fingerprint(a)]];
 let r=await planSync([b],base,[row({...b,front:b.front},2)]);assert.equal(r.conflicts.length,0);assert.equal(r.pushes.length,0);
 r=await planSync([b],r.baseline,[row(a,1)]);assert.equal(r.upserts.length,0);assert.equal(r.pushes.length,0);
});


test('missing local cards are restored from cloud, never treated as deletions without intent',async()=>{
 const a=card('a'),b=card('b'),baseline=[['a',1,await fingerprint(a)],['b',2,await fingerprint(b)]];
 await assert.rejects(planSync([a],baseline,[]),/再取得/);
 let r=await planSync([a],baseline,[row(a,1),row(b,2)]);
 assert.deepEqual(r.upserts,[b]);assert.equal(r.pushes.length,0);
 r=await planSync([a],baseline,[],'stop',['b']);
 assert.deepEqual(r.pushes.map(({card_id,card})=>[card_id,card]),[['b',null]]);
 const changed=card('b','remote edit');r=await planSync([a],baseline,[row(changed,3)],'local');
 assert.deepEqual(r.upserts,[changed]);assert.equal(r.pushes.length,0);
});
test('two devices, offline review, accidental gap and retry after lost response',async()=>{
 await import('../sync-entry.js');const synchronize=globalThis.recallCloud.synchronize;
 let version=0,remote=new Map(),failAfterWrite=false;
 const rpc=async(name,args)=>{
  if(name==='recall_sync_pull')return {data:[...remote.values()].filter(r=>r.version>args.p_after).sort((a,b)=>a.version-b.version)};
  const data=[];for(const c of args.p_changes){assert.equal(c.expected_version,remote.get(c.card_id)?.version||0);const r={card_id:c.card_id,card:c.card,version:++version};remote.set(c.card_id,r);data.push(r)}
  if(failAfterWrite){failAfterWrite=false;throw Error('simulated connection lost after server commit')}
  return {data};
 };
 const client={rpc},initial={cursor:0,baseline:[],user:'test',pendingDeletes:[]};
 const go=(cards,meta)=>synchronize(client,cards,meta,'stop',()=>{},()=>true);
 const a=card('a'),b=card('b');
 let phone=await go([a,b],initial),pc=await go([],initial);
 assert.deepEqual(pc.upserts,[a,b]);assert.equal(pc.uploaded,0);
 const reviewed={...a,reviews:1,interval:4,due:Date.now()+4*86400000};
 // Local offline review, network fails after remote commit, retry with old metadata.
 failAfterWrite=true;await assert.rejects(go([reviewed,b],phone.meta),/connection lost/);
 phone=await go([reviewed,b],phone.meta);assert.equal(phone.uploaded,0);
 pc=await go([a,b],pc.meta);assert.deepEqual(pc.upserts,[reviewed]);
 // Previously synced card disappears but no explicit deletion. Full pull retrieves it.
 pc=await go([reviewed],pc.meta);assert.deepEqual(pc.upserts,[b]);assert.equal(pc.uploaded,0);assert.deepEqual(remote.get('b').card,b);
 // Explicit deletion persists to the second device even if response is lost.
 failAfterWrite=true;const pending={...pc.meta,pendingDeletes:['b']};
 await assert.rejects(go([reviewed],pending),/connection lost/);
 pc=await go([reviewed],pending);assert.deepEqual(pc.meta.pendingDeletes,[]);
 phone=await go([reviewed,b],phone.meta);assert.deepEqual(phone.deletes,['b']);assert.equal(remote.get('b').card,null);
});
