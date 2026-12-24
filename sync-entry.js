import {createClient} from '@supabase/supabase-js';
import {planSync,acknowledge} from './sync-core.mjs';
function config(url,key){
 const parsed=new URL(url);
 if(parsed.protocol!=='https:'||!/^([a-z0-9-]+)\.supabase\.co$/.test(parsed.hostname)||parsed.port||parsed.username||parsed.password||parsed.search||parsed.hash||parsed.pathname!=='/')throw Error('https://プロジェクトID.supabase.co を指定してください');
 if(!key.startsWith('sb_publishable_')){
  try{const jwt=JSON.parse(atob(key.split('.')[1].replaceAll('-','+').replaceAll('_','/')));if(jwt.role!=='anon')throw Error()}catch{throw Error('公開用 publishable key または anon key のみ指定できます')}
 }
 return {url:parsed.origin,key};
}
function client(url,key){
 const c=config(url,key);
 return createClient(c.url,c.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
}
async function rpc(client,name,params){
 const {data,error}=await client.rpc(name,params);
 if(error)throw Error(error.code==='40001'?'別端末で変更されました。再同期してください':error.message);
 if(!Array.isArray(data))throw Error('クラウドの応答が不正');
 return data;
}
async function synchronize(client,cards,meta,policy,validate,stillCurrent){
 const intents=new Set(meta.pendingDeletes||[]),ids=new Set(cards.map(c=>c.id));
 // Old metadata might contain local gaps from earlier restores. Pull the
 // full collection when gaps lack explicit deletion intent.
 const missing=meta.baseline.some(([id,,hash])=>hash!==null&&!ids.has(id)&&!intents.has(id));
 let cursor=missing?0:meta.cursor,rows=[];
 for(let i=0;i<500;i++){
  const page=await rpc(client,'recall_sync_pull',{p_after:cursor,p_user:meta.user});
  if(!page.length)break;
  for(const r of page){if(!Number.isSafeInteger(r.version)||r.version<=cursor)throw Error('同期カーソルが不正');cursor=r.version;if(r.card!==null)validate([r.card]);rows.push(r)}
  if(page.length<250)break;
  if(i===499)throw Error('同期対象が多すぎます');
 }
 const plan=await planSync(cards,meta.baseline,rows,policy,[...intents]);
 if(plan.conflicts.length&&policy==='stop')return {conflicts:plan.conflicts.length};
 if(!stillCurrent())throw Error('端末側の変更を検出しました。再同期します');
 let batch=[],size=0;
 async function flush(){
  if(!batch.length)return;
  if(!stillCurrent())throw Error('端末側の変更を検出しました。再同期します');
  const result=await rpc(client,'recall_sync_apply',{p_changes:batch.map(({hash,...row})=>row),p_user:meta.user});
  acknowledge(plan,result,batch);batch=[];size=0;
 }
 for(const row of plan.pushes){
  const bytes=new TextEncoder().encode(JSON.stringify(row)).length;
  if(bytes>500000)throw Error('クラウド同期の1枚あたりの容量上限を超えています');
  if(batch.length>=100||size+bytes>3000000)await flush();
  batch.push(row);size+=bytes;
 }
 await flush();
 return {upserts:plan.upserts,deletes:plan.deletes,uploaded:plan.pushes.length,meta:{...meta,cursor,baseline:plan.baseline,pendingDeletes:[],lastSyncAt:Date.now()}};
}
globalThis.recallCloud={config,client,synchronize};
