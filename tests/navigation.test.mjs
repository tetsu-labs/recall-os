import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
import {IDBFactory} from 'fake-indexeddb';
const read=file=>fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
const html=read('index.html');
const id=(window,name)=>window.document.getElementById(name);
const wait=async(check)=>{for(let i=0;i<100;i++){if(check())return;await new Promise(r=>setTimeout(r,10))}throw Error('UI operation timed out')};
async function open(db){
 const dom=new JSDOM(html,{url:'https://recall.example.test/',runScripts:'dangerously',beforeParse(w){w.indexedDB=db;w.confirm=()=>true;w.scrollTo=()=>{};w.eval(read('storage.js'));if(fs.existsSync(new URL('../scheduler.js',import.meta.url)))w.eval(read('scheduler.js'));}});
 const w=dom.window;await wait(()=>!id(w,'app').inert&&!id(w,'startupStatus').textContent);return dom;
}
const panel=(w,name)=>id(w,'panel-'+name);
const click=(w,s)=>w.document.querySelector(s).click();
test('deck-first tabs, card creation, filtered study, reveal/rate, edit, reload and settings',async()=>{
 const db=new IDBFactory();let dom=await open(db),w=dom.window;
 try{
 assert.equal(panel(w,'decks').hidden,false);
 for(const name of ['review','browse','add','more'])assert.equal(panel(w,name).hidden,true);
 click(w,'[data-tab=add]');id(w,'deck').value='Test deck';id(w,'front').value='Q';id(w,'back').value='A';
 click(w,'#panel-add button.primary');await wait(()=>!id(w,'app').inert);
 click(w,'[data-tab=decks]');
 const row=[...w.document.querySelectorAll('.deck-row')].find(r=>r.textContent.includes('Test deck'));
 assert.ok(row);assert.equal(row.querySelector('.new-count').textContent,'1');row.click();
 assert.equal(panel(w,'review').hidden,false);assert.equal(id(w,'filter').value,'Test deck');assert.equal(id(w,'face').textContent,'Q');
 id(w,'face').click();assert.match(id(w,'face').textContent,/A/);assert.equal(id(w,'ratings').hidden,false);assert.equal(id(w,'revealButton').hidden,true);
 click(w,'[data-tab=decks]');click(w,'[data-tab=review]');assert.equal(id(w,'ratings').hidden,false);
 click(w,'#ratings .good');await wait(()=>!id(w,'app').inert);
 click(w,'[data-tab=browse]');click(w,'#items button');
 assert.equal(panel(w,'add').hidden,false);assert.equal(id(w,'front').value,'Q');assert.equal(id(w,'back').value,'A');
 assert.equal(id(w,'editTitle').textContent,'カード編集');
 id(w,'back').value='Updated';click(w,'#panel-add button.primary');await wait(()=>!id(w,'app').inert);
 click(w,'[data-tab=more]');assert.equal(panel(w,'more').hidden,false);
 assert.ok(panel(w,'more').contains(id(w,'file')));assert.ok(panel(w,'more').contains(id(w,'retention')));
 assert.ok(panel(w,'more').contains(id(w,'analysis')));
 dom.window.close();dom=await open(db);w=dom.window;
 assert.equal(panel(w,'decks').hidden,false);
 const state=await w.recallStorage.load();assert.equal(state.cards.length,1);assert.equal(state.cards[0].front,'Q');
 assert.equal(state.cards[0].back,'Updated');assert.equal(state.cards[0].reviews,1);
 }finally{dom.window.close()}
});

test('study ZIP ignores marked audit records, imports HTML text safely and displays visible status',async()=>{
 const {zipSync,strToU8}=await import('fflate');
 const {readArchive}=await import('../archive-core.mjs');
 const db=new IDBFactory(),dom=await open(db),w=dom.window;
 try{
 w.recallReadArchive=(name,data,progress)=>readArchive(name,new Uint8Array(data),()=>{throw Error('Unexpected database')},progress);
 const bytes=zipSync({'01_暗記デッキ/a.tsv':strToU8('#separator:tab\n#html:true\n#tags column:3\nQuestion\tA<br>B &amp; C\ttest\nImage\t<img src="synthetic.png">\ttest\n'),'03_要確認・統合記録/集計.json':strToU8('{"total":1}'),'03_要確認・統合記録/前版_統合記録.csv':strToU8('audit,not a card')});
 click(w,'[data-tab=more]');
 Object.defineProperty(id(w,'file'),'files',{configurable:true,value:[{name:'study.zip',size:bytes.length,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)}]});
 click(w,'#fileImport');await wait(()=>!id(w,'fileImport').disabled);
 const state=await w.recallStorage.load();assert.equal(state.cards.length,1);assert.equal(state.cards[0].back,'A\nB & C');assert.match(id(w,'importStatus').textContent,/取り込み完了.*1 枚追加.*1 枚対象外.*2 記録ファイル除外/);
 click(w,'#fileImport');await wait(()=>!id(w,'fileImport').disabled);assert.equal((await w.recallStorage.load()).cards.length,1);assert.match(id(w,'importStatus').textContent,/1 枚重複/);
 // Invalid JSON that is not a marked audit record remains a hard failure.
 const bad=zipSync({'bad.json':strToU8('{"not":"backup"}'),'new.tsv':strToU8('Q2\tA2')});
 Object.defineProperty(id(w,'file'),'files',{configurable:true,value:[{name:'bad.zip',size:bad.length,arrayBuffer:async()=>bad.buffer.slice(bad.byteOffset,bad.byteOffset+bad.byteLength)}]});
 click(w,'#fileImport');await wait(()=>!id(w,'fileImport').disabled);
 assert.match(id(w,'importStatus').textContent,/取り込み失敗/);assert.equal((await w.recallStorage.load()).cards.length,1);
 }finally{dom.window.close()}
});
