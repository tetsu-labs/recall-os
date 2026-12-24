/* IndexedDB v2: per-card primary storage and atomic, revision-checked updates. */
(function(root){
'use strict';
const DB='recall-os-storage', OLD='snapshots', CARDS='cards', META='meta';
function open(){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(DB,2);
  req.onupgradeneeded=()=>{
   const db=req.result;
   if(!db.objectStoreNames.contains(OLD))db.createObjectStore(OLD);
   if(!db.objectStoreNames.contains(CARDS))db.createObjectStore(CARDS,{keyPath:'id'});
   if(!db.objectStoreNames.contains(META))db.createObjectStore(META);
  };
  req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>db.close();resolve(db)};
  req.onerror=()=>reject(req.error);
  req.onblocked=()=>reject(Error('他のRecallOS画面を閉じて再読み込みしてください'));
 });
}
async function load(){
 const db=await open();
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction([OLD,CARDS,META],'readonly');
  const state=tx.objectStore(META).get('state'),cards=tx.objectStore(CARDS).getAll(),legacy=tx.objectStore(OLD).get('latest'),sync=tx.objectStore(META).get('sync');
  tx.oncomplete=()=>resolve({revision:state.result?.revision||0,cards:cards.result,undo:state.result?.undo||null,legacy:legacy.result||null,sync:sync.result||null});
  tx.onabort=()=>reject(tx.error||Error('読み込み失敗'));
 })}finally{db.close()}
}
async function readRestoreBackup(){
 const db=await open();
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction(META,'readonly'),req=tx.objectStore(META).get('restore-backup');
  tx.oncomplete=()=>resolve(req.result||null);tx.onabort=()=>reject(tx.error||Error('バックアップ読み込み失敗'));
 })}finally{db.close()}
}
async function commit(expected,upserts,deletes,syncMeta,options={}){
 const db=await open();
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction([CARDS,META],'readwrite'),cs=tx.objectStore(CARDS),ms=tx.objectStore(META);
  let failure,revision=expected+1,finalUndo; const restore=[],remove=[];
  tx.oncomplete=()=>resolve({revision,undo:finalUndo});
  tx.onabort=()=>reject(failure||tx.error||Error('保存失敗'));
  const req=ms.get('state');
  req.onsuccess=()=>{
   try{
    if((req.result?.revision||0)!==expected){failure=Error('別の画面で保存されています。再読み込みしてください');tx.abort();return}
    const changes=new Map(upserts.map(c=>[c.id,c]));
    for(const id of deletes)changes.set(id,null);
    let remaining=changes.size;
    function finish(){finalUndo=syncMeta===undefined||options.local? (changes.size?{restore,remove}:(req.result?.undo||null)):(changes.size?null:(req.result?.undo||null));ms.put({revision,undo:finalUndo},'state');if(syncMeta!==undefined)ms.put(syncMeta,'sync');if(options.restoreBackup)ms.put(options.restoreBackup,'restore-backup')}
    if(!remaining){finish();return}
    for(const [id,card] of changes){
     const get=cs.get(id);
     get.onsuccess=()=>{
      try{if(get.result)restore.push(get.result);else if(card)remove.push(id);
       if(card)cs.put(card);else cs.delete(id);
       if(!--remaining)finish();
      }catch(e){failure=e;tx.abort()}
     };
    }
   }catch(e){failure=e;tx.abort()}
  };
 })}finally{db.close()}
}
root.recallStorage={load,commit,readRestoreBackup};
})(globalThis);
