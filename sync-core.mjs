// Three-way, per-card reconciliation. Never silently resolve concurrent edits.
export function canonical(value){
 if(value===null||typeof value!=='object')return JSON.stringify(value);
 if(Array.isArray(value))return '['+value.map(v=>canonical(v)??'null').join(',')+']';
 return '{'+Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
}
export async function fingerprint(card){
 if(card===null||card===undefined)return null;
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(card)));
 return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
}
async function hashes(entries){
 const result=new Map();
 for(let i=0;i<entries.length;i+=128)await Promise.all(entries.slice(i,i+128).map(async ([id,c])=>result.set(id,await fingerprint(c))));
 return result;
}
export async function planSync(cards,baseline,remoteRows,policy='stop',pendingDeletes=[]){
 const intents=new Set(pendingDeletes);
 const local=new Map(cards.map(c=>[c.id,c])),base=new Map(baseline.map(([id,version,hash])=>[id,{version,hash}]));
 const remote=new Map();
 for(const row of remoteRows){
  if(typeof row.card_id!=='string'||!Number.isSafeInteger(row.version)||row.version<=0||!(row.card===null||row.card?.id===row.card_id))throw Error('クラウドデータ形式が不正');
  if(row.version<(base.get(row.card_id)?.version||0))continue;
  if(!remote.has(row.card_id)||row.version>remote.get(row.card_id).version)remote.set(row.card_id,row);
 }
 const lh=await hashes([...local]),rh=await hashes([...remote].map(([id,r])=>[id,r.card]));
 const upserts=[],deletes=[],pushes=[],conflicts=[],next=new Map(base);
 for(const id of new Set([...local.keys(),...base.keys(),...remote.keys()])){
  const b=base.get(id)||{version:0,hash:null},r=remote.get(id),rv=r?.version??b.version;
  const l=lh.get(id)??null,h=r?rh.get(id):b.hash;
  // A missing card is not a deletion request. Recover from the actual
  // remote card, including unchanged cards fetched by a full pull.
  if(!local.has(id)&&!intents.has(id)){
   if(h!==null){if(!r||r.card===null)throw Error('端末にないカードの再取得が必要です');upserts.push(r.card)}
   if(rv>0)next.set(id,{version:rv,hash:h});
   continue;
  }
  const lc=l!==b.hash,rc=h!==b.hash;
  let choose=lc?'local':'cloud';
  if(lc&&rc&&l!==h){conflicts.push(id);if(policy==='stop')continue;choose=policy;}
  if(l!==h){
   if(choose==='local')pushes.push({card_id:id,expected_version:rv,card:local.get(id)??null,hash:l});
   else {if(h===null)deletes.push(id);else if(r)upserts.push(r.card);else throw Error('クラウドの変更内容がありません');}
  }
  if(rv>0)next.set(id,{version:rv,hash:h});
 }
 return {upserts,deletes,pushes,conflicts,baseline:[...next].map(([id,v])=>[id,v.version,v.hash])};
}
export function acknowledge(plan,rows,batch){
 const base=new Map(plan.baseline.map(([id,version,hash])=>[id,[id,version,hash]]));
 const sent=new Map(batch.map(r=>[r.card_id,r.hash]));
 if(rows.length!==sent.size)throw Error('クラウド保存の応答が不正');
 for(const r of rows){if(!sent.has(r.card_id)||!Number.isSafeInteger(r.version)||r.version<=0)throw Error('クラウド保存の応答が不正');base.set(r.card_id,[r.card_id,r.version,sent.get(r.card_id)]);sent.delete(r.card_id)}
 if(sent.size)throw Error('クラウド保存の応答が不正');
 plan.baseline=[...base.values()];
}
