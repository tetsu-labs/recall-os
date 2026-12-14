import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
new vm.Script(script);
function env(initial={}){
 const storage=new Map(Object.entries(initial));let fail=false;
 const msg={textContent:''};
 const ctx=vm.createContext({document:{getElementById:()=>msg},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>{if(fail&&k==='recall-os-v1')throw Error('quota');storage.set(k,v)}},console});
 vm.runInContext(script.slice(0,script.indexOf('function uid()')),ctx);
 return {run:s=>vm.runInContext(s,ctx),storage,fail:()=>{fail=true}};
}
const card={id:'a',front:'質問',back:'回答',tags:'',deck:'Default',due:0,interval:0,reviews:2,lapses:1,practice:{total:2,correct:1}};
test('legacy and versioned backups preserve history',()=>{const e=env();for(const value of [[card],{format:'recall-os',version:1,cards:[card]}])assert.deepEqual(JSON.parse(e.run('JSON.stringify(decodeBackup('+JSON.stringify(JSON.stringify(value))+'))')),[card]);});
test('reject duplicate IDs and invalid practice',()=>{const e=env();for(const value of [[card,card],[{...card,practice:{total:1,correct:2}}]])assert.throws(()=>e.run('decodeBackup('+JSON.stringify(JSON.stringify(value))+')'));});
test('failed write rolls back memory and keeps previous persisted data',()=>{const e=env({'recall-os-v1':JSON.stringify([card])});e.fail();assert.equal(e.run('cards=[];persist()'),false);assert.deepEqual(JSON.parse(e.run('JSON.stringify(cards)')),[card]);assert.deepEqual(JSON.parse(e.storage.get('recall-os-v1')),[card]);});
test('corrupt primary cannot be overwritten by normal save',()=>{const e=env({'recall-os-v1':'broken'});assert.equal(e.run('persist()'),false);assert.equal(e.storage.get('recall-os-v1'),'broken');});
test('successful write preserves previous state',()=>{const e=env({'recall-os-v1':JSON.stringify([card])});assert.equal(e.run('cards=[];persist()'),true);assert.deepEqual(JSON.parse(e.storage.get('recall-os-v1-previous')),[card]);});
