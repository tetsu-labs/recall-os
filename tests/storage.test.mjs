import {test} from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import '../storage.js';
const store=globalThis.recallStorage;
test('migration, 50k cards, single-card updates, stale revision and undo',async()=>{
 const legacy=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('recall-os-storage',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('snapshots');
  req.onsuccess=()=>{const db=req.result,tx=db.transaction('snapshots','readwrite');tx.objectStore('snapshots').put({raw:'[]'},'latest');tx.oncomplete=()=>{db.close();resolve(true)};tx.onabort=()=>reject(tx.error)};
 });
 assert.ok(legacy);
 let state=await store.load();assert.equal(state.revision,0);assert.equal(state.legacy.raw,'[]');
 const cards=Array.from({length:50000},(_,i)=>({id:String(i),front:'問題'+i,back:'解答'.repeat(40),deck:'large',reviews:0}));
 let result=await store.commit(0,cards,[]);assert.equal(result.revision,1);
 state=await store.load();assert.equal(state.cards.length,50000);
 const changed={...cards[0],reviews:1};result=await store.commit(1,[changed],[]);
 assert.equal(result.undo.restore.length,1);assert.equal(result.undo.restore[0].reviews,0);
 await assert.rejects(store.commit(1,[{...changed,reviews:2}],[]),/別の画面/);
 state=await store.load();assert.equal(state.cards.find(c=>c.id==='0').reviews,1);assert.equal(state.cards.length,50000);
 result=await store.commit(2,result.undo.restore,result.undo.remove);
 assert.equal(result.revision,3);state=await store.load();assert.equal(state.cards.find(c=>c.id==='0').reviews,0);
 await store.commit(3,[],['1']);state=await store.load();assert.equal(state.cards.length,49999);assert.equal(state.undo.restore[0].id,'1');
 assert.equal(state.legacy.raw,'[]');
});

test('sync metadata and incoming cards commit atomically; metadata-only keeps prior undo',async()=>{
 let state=await store.load();const meta={project:'https://test.supabase.co',user:'user',cursor:1,baseline:[]};
 const a=await store.commit(state.revision,[],[],meta);assert.deepEqual(a.undo,state.undo);
 state=await store.load();assert.deepEqual(state.sync,meta);
 await assert.rejects(store.commit(state.revision-1,[{id:'remote'}],[],{...meta,cursor:2}),/別の画面/);
 assert.equal((await store.load()).sync.cursor,1);
 await store.commit(state.revision,[{id:'remote',front:'Q'}],[],{...meta,cursor:2});
 state=await store.load();assert.equal(state.sync.cursor,2);assert.ok(state.cards.find(c=>c.id==='remote'));assert.equal(state.undo,null);
});

test('restore snapshot, cards and pause metadata are one atomic transaction',async()=>{
 const state=await store.load(),snapshot={format:'recall-os',version:1,cards:state.cards},meta={...state.sync,syncPaused:true};
 await assert.rejects(store.commit(state.revision-1,[],[],meta,{local:true,restoreBackup:snapshot}),/別の画面/);
 assert.equal(await store.readRestoreBackup(),null);
 await store.commit(state.revision,[],[],meta,{local:true,restoreBackup:snapshot});
 assert.equal((await store.load()).sync.syncPaused,true);
 assert.equal((await store.readRestoreBackup()).cards.length,state.cards.length);
});
