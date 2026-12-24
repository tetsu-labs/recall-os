import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import '../sync-entry.js';
const migration=fs.readFileSync(new URL('../supabase/sync.sql',import.meta.url),'utf8');
test('Postgres SQL: RLS, identity binding, tombstones and atomic CAS batches',async()=>{
 const db=new PGlite();
 const A='00000000-0000-0000-0000-000000000001',B='00000000-0000-0000-0000-000000000002';
 try{
 await db.exec("create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth to authenticated,anon; grant execute on function auth.uid() to authenticated,anon;");
 await db.query('insert into auth.users values($1),($2)',[A,B]);await db.exec(migration);await db.exec(migration);
 const sign=async id=>{await db.exec('reset role; set role authenticated;');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);};
 const apply=async (changes,id)=> (await db.query('select public.recall_sync_apply($1::jsonb,$2::uuid) as r',[JSON.stringify(changes),id])).rows[0].r;
 const pull=async (cursor,id)=>(await db.query('select public.recall_sync_pull($1,$2) as r',[cursor,id])).rows[0].r;
 const c=(id,expected,card)=>({card_id:id,expected_version:expected,card});
 await sign(A);let result=await apply([c('x',0,{id:'x',front:'x'})],A);assert.equal(result[0].version,1);
 await assert.rejects(apply([c('y',0,{id:'y'}),c('x',0,{id:'x'})],A),/RECALL_CONFLICT/);
 assert.equal((await pull(0,A)).length,1);
 await assert.rejects(apply([c('x',1,null)],B),/Authentication required/);
 await sign(B);assert.equal((await pull(0,B)).length,0);assert.equal((await pull(0,A)).length,0);
 await assert.rejects(db.query("delete from public.recall_sync_cards"),/permission denied/);
 await apply([c('x',0,{id:'x',front:'other'})],B);
 await sign(A);assert.equal((await pull(0,A))[0].card.front,'x');
 result=await apply([c('x',1,null)],A);assert.equal(result[0].version,2);assert.equal((await pull(1,A))[0].card,null);
 // Exercise the real browser sync protocol against the SQL engine via a simulated RPC transport.
 const client={async rpc(name,args){try{let data;if(name==='recall_sync_pull')data=await pull(args.p_after,args.p_user);else data=await apply(args.p_changes,args.p_user);return {data,error:null}}catch(e){return {data:null,error:{message:e.message,code:e.code}}}}};
 const meta=()=>({project:'https://test.supabase.co',user:A,cursor:0,baseline:[]});
 const sync=async (local,state)=>globalThis.recallCloud.synchronize(client,local,state,'stop',()=>{},()=>true);
 const first=Array.from({length:260},(_,i)=>({id:'card-'+i,front:'Q'+i,back:'A',reviews:0}));
 let one=await sync(first,meta());assert.equal(one.uploaded,260);
 let two=await sync([],meta());assert.equal(two.upserts.length,260);
 const edited=two.upserts.map(c=>c.id==='card-0'?{...c,reviews:1,fsrs:{stability:2}}:c);
 two=await sync(edited,two.meta);assert.equal(two.uploaded,1);
 one=await sync(first,one.meta);assert.equal(one.upserts.length,1);assert.equal(one.upserts[0].reviews,1);
 await db.exec('reset role; set role anon;');await assert.rejects(pull(0,A),/permission denied/);
 }finally{await db.close()}
});
