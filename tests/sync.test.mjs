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
 r=await planSync([],base,[row(cloud,2)]);assert.deepEqual(r.conflicts,['a']);
});
test('retry after remote commit, JSON key order and stale cursor are safe',async()=>{
 const a=card('a'),b=card('a','changed'),base=[['a',1,await fingerprint(a)]];
 let r=await planSync([b],base,[row({...b,front:b.front},2)]);assert.equal(r.conflicts.length,0);assert.equal(r.pushes.length,0);
 r=await planSync([b],r.baseline,[row(a,1)]);assert.equal(r.upserts.length,0);assert.equal(r.pushes.length,0);
});
