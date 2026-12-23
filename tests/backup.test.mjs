import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
new vm.Script(script);
async function env(initial={}){
 const storage=new Map(Object.entries(initial));let fail=false;
 let state={revision:0,cards:[],undo:null,legacy:null};
 const elements=new Map();
 const ctx=vm.createContext({
  document:{getElementById:id=>{if(!elements.has(id))elements.set(id,{textContent:'',inert:false});return elements.get(id)}},
  localStorage:{getItem:k=>storage.get(k)??null},window:{addEventListener(){}},next(){},console,
  recallStorage:{
   async load(){return structuredClone(state)},
   async commit(expected,upserts,deletes){
    if(fail)throw Error('quota');assert.equal(expected,state.revision);
    const c=new Map(state.cards.map(c=>[c.id,c])),restore=[],remove=[];
    for(const card of upserts){if(c.has(card.id))restore.push(c.get(card.id));else remove.push(card.id);c.set(card.id,card)}
    for(const id of deletes){if(c.has(id))restore.push(c.get(id));c.delete(id)}
    state={...state,revision:expected+1,cards:structuredClone([...c.values()]),undo:structuredClone({restore,remove})};
    return structuredClone(state);
   }
  }
 });
 vm.runInContext(script.slice(0,script.indexOf('function uid()')),ctx);
 const run=s=>vm.runInContext(s,ctx); await run('initialize()');
 return {run,storage,state:()=>state,fail:()=>{fail=true}};
}
const card={id:'a',front:'質問',back:'回答',tags:'',deck:'Default',due:0,interval:0,reviews:2,lapses:1,practice:{total:2,correct:1}};
test('legacy and versioned backups preserve history',async()=>{const e=await env();for(const value of [[card],{format:'recall-os',version:1,cards:[card]}])assert.deepEqual(JSON.parse(e.run('JSON.stringify(decodeBackup('+JSON.stringify(JSON.stringify(value))+'))')),[card]);});
test('reject duplicate IDs and invalid practice',async()=>{const e=await env();for(const value of [[card,card],[{...card,practice:{total:1,correct:2}}]])assert.throws(()=>e.run('decodeBackup('+JSON.stringify(JSON.stringify(value))+')'));});
test('failed write rolls back memory and keeps persisted data',async()=>{const e=await env({'recall-os-v1':JSON.stringify([card])});e.fail();assert.equal(await e.run('cards=[];persist()'),false);assert.deepEqual(JSON.parse(e.run('JSON.stringify(cards)')),[card]);assert.deepEqual(e.state().cards,[card]);});
test('corrupt primary cannot be overwritten by normal save',async()=>{const e=await env({'recall-os-v1':'broken'});assert.equal(await e.run('persist()'),false);assert.equal(e.storage.get('recall-os-v1'),'broken');assert.equal(e.state().revision,0);});
test('successful write preserves inverse changes and old data',async()=>{const e=await env({'recall-os-v1':JSON.stringify([card])});assert.equal(await e.run('cards=[];persist()'),true);assert.deepEqual(e.state().undo.restore,[card]);assert.deepEqual(JSON.parse(e.storage.get('recall-os-v1')),[card]);});
