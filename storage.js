/* IndexedDB recovery mirror. Legacy localStorage remains the synchronous commit journal. */
(function(root){
'use strict';
const DB='recall-os-storage', STORE='snapshots';
function open(){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(DB,1);
  req.onupgradeneeded=()=>req.result.createObjectStore(STORE);
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
  req.onblocked=()=>reject(Error('Database blocked'));
 });
}
async function read(){
 const db=await open();
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readonly'), req=tx.objectStore(STORE).get('latest');
  tx.oncomplete=()=>resolve(req.result||null);
  tx.onabort=tx.onerror=()=>reject(tx.error||Error('Read failed'));
 })}finally{db.close()}
}
async function write(snapshot){
 const db=await open();
 try{await new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite');
  tx.objectStore(STORE).put(snapshot,'latest');
  tx.oncomplete=resolve;
  tx.onabort=tx.onerror=()=>reject(tx.error||Error('Write failed'));
 })}finally{db.close()}
}
root.recallStorage={read,write};
})(globalThis);
