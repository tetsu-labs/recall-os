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
