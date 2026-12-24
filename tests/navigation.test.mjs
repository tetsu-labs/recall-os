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

test('progress counts distinct cards per deck, survives reload, and resets session counts',async()=>{
 const db=new IDBFactory();let dom=await open(db),w=dom.window;
 try{
 const state=await w.recallStorage.load(),at=Date.now();
 const mk=(id,deck,revs=0)=>({id,deck,front:'Q'+id,back:'A'+id,tags:'',due:0,interval:0,reviews:revs,lapses:0});
 await w.recallStorage.commit(state.revision,[mk('a','Deck A'),{...mk('b','Deck B',1),lastReviewAt:at,due:at+86400000}],[]);
 dom.window.close();dom=await open(db);w=dom.window;
 const row=name=>[...w.document.querySelectorAll('.deck-row')].find(r=>r.querySelector('.deck-name')?.textContent.startsWith(name));
 assert.match(row('Deck A').textContent,/学習済み 0 \/ 1 枚 · 今日 0 枚/);
 assert.match(row('Deck B').textContent,/学習済み 1 \/ 1 枚 · 今日 1 枚/);
 row('Deck A').click();assert.equal(id(w,'remainingProgress').textContent,'1 枚');
 // Force a card to remain due to exercise repeat counting deterministically.
 w.recallSchedule=(_,rating,now)=>({due:now.toISOString()});
 for(let i=0;i<2;i++){id(w,'face').click();click(w,'#ratings .good');await wait(()=>!id(w,'app').inert);
 assert.equal(id(w,'learnedProgress').textContent,'1 / 1');
 assert.equal(id(w,'todayProgress').textContent,'1 枚');assert.equal(id(w,'sessionProgress').textContent,'1 枚');}
 const saved=(await w.recallStorage.load()).cards.find(c=>c.id==='a');assert.equal(saved.reviews,2);assert.ok(saved.lastReviewAt>0);
 click(w,'[data-tab=decks]');row('Deck B').click();assert.equal(id(w,'sessionProgress').textContent,'0 枚');assert.equal(id(w,'remainingProgress').textContent,'0 枚');
 dom.window.close();dom=await open(db);w=dom.window;
 row('Deck A').click();assert.equal(id(w,'todayProgress').textContent,'1 枚');assert.equal(id(w,'learnedProgress').textContent,'1 / 1');assert.equal(id(w,'sessionProgress').textContent,'0 枚');
 }finally{dom.window.close()}
});


test('Anki reimport updates untouched cards, not previously reviewed cards, and preserves pause',async()=>{
 const db=new IDBFactory(),dom=await open(db),w=dom.window;
 try{
 const make=(id,front,reviews)=>({id,front,back:'A',deck:'Imported',tags:'',due:0,interval:0,reviews,lapses:0});
 const initial=await w.recallStorage.load();await w.recallStorage.commit(initial.revision,[make('a','Q1',0),make('b','Q2',3)],[]);
 dom.window.close();const reopened=await open(db),v=reopened.window;
 try{
 const history=[[1700000000000,3,4,1,2500,1200,1]],due=Date.now()+86400000;
 v.recallReadArchive=async()=>({files:1,texts:[],skipped:0,cards:['Q1','Q2','Q3'].map((front,i)=>({front,back:'A',deck:'Imported',tags:'',ankiGuid:String(i),reviews:2,interval:4,lapses:1,due,paused:i===2,anki:{history}}))});
 Object.defineProperty(id(v,'file'),'files',{configurable:true,value:[{name:'a.apkg',size:1,arrayBuffer:async()=>new ArrayBuffer(1)}]});
 id(v,'fileImport').click();await wait(()=>!id(v,'fileImport').disabled);
 const state=await v.recallStorage.load();assert.equal(state.cards.length,3);
 assert.equal(state.cards.find(c=>c.id==='a').reviews,2);assert.deepEqual(state.cards.find(c=>c.id==='a').anki.history,history);
 assert.equal(state.cards.find(c=>c.id==='b').reviews,3);assert.equal(state.cards.find(c=>c.id==='b').anki,undefined);
 assert.equal(state.cards.find(c=>c.front==='Q3').paused,true);
 assert.match(id(v,'importStatus').textContent,/1 枚未学習カード更新/);
 id(v,'fileImport').click();await wait(()=>!id(v,'fileImport').disabled);
 assert.equal((await v.recallStorage.load()).cards.length,3);
 }finally{reopened.window.close()}
 }finally{dom.window.close()}
});

test('safe JSON restore preserves existing history, creates durable snapshot and pauses sync until explicit approval',async()=>{
 const db=new IDBFactory();let dom=await open(db),w=dom.window;
 const old={id:'a',deck:'D',front:'Q',back:'A',tags:'',due:123,interval:1,reviews:5,lapses:1};
 const add={...old,id:'b',front:'New question',reviews:0,lapses:0};
 const meta={project:'https://test.supabase.co',user:'test',cursor:1,baseline:[]};
 try{
 const initial=await w.recallStorage.load();await w.recallStorage.commit(initial.revision,[old],[],meta);
 dom.window.close();dom=await open(db);w=dom.window;
 const setFile=cards=>Object.defineProperty(id(w,'file'),'files',{configurable:true,value:[{name:'restore.json',size:500,text:async()=>JSON.stringify({format:'recall-os',version:1,cards})}]});
 setFile([{...old,reviews:0,lapses:0},add]);
 await w.restoreBackup();
 let state=await w.recallStorage.load();assert.equal(state.cards.length,2);assert.equal(state.cards.find(c=>c.id==='a').reviews,5);assert.equal(state.sync.syncPaused,true);
 assert.deepEqual((await w.recallStorage.readRestoreBackup()).cards,[old]);assert.match(id(w,'restoreStatus').textContent,/1 枚追加.*削除なし/);
 // Exact restore blocked even with offline/logged-out sync settings.
 setFile([add]);await w.restoreBackup(true);assert.match(id(w,'restoreStatus').textContent,/完全復元できません/);assert.equal((await w.recallStorage.load()).cards.length,2);
 // Reopen, verify pause and saved snapshot, then explicitly resume via the UI.
 dom.window.close();dom=await open(db);w=dom.window;assert.equal((await w.recallStorage.load()).sync.syncPaused,true);
 assert.deepEqual((await w.recallStorage.readRestoreBackup()).cards,[old]);
 w.eval("cloudConfig={url:'https://test.supabase.co'};cloudUser={id:'test'};cloudClient={auth:{getUser:async()=>({data:{user:{id:'test'}}})}}");
 let calls=0;w.recallCloud={synchronize:async(_c,_cards,meta)=>{calls++;return {upserts:[],deletes:[],uploaded:0,meta}}};
 await w.runCloud();assert.equal(calls,0);
 w.confirm=()=>false;await w.manualCloud();assert.equal(calls,0);
 w.confirm=()=>true;await w.manualCloud();assert.equal(calls,1);
 assert.equal((await w.recallStorage.load()).sync.syncPaused,false);
 // Card removal through actual Search control creates durable explicit intent.
 click(w,'[data-tab=browse]');id(w,'search').value='New question';id(w,'search').dispatchEvent(new w.Event('input'));
 [...id(w,'items').querySelectorAll('button')].find(b=>b.textContent==='削除').click();await wait(()=>!id(w,'app').inert);
 state=await w.recallStorage.load();assert.deepEqual(state.sync.pendingDeletes,['b']);assert.equal(state.cards.length,1);
 dom.window.close();dom=await open(db);w=dom.window;assert.deepEqual((await w.recallStorage.load()).sync.pendingDeletes,['b']);
 }finally{dom.window.close()}
});
test('local exact restore creates snapshot and replaces only after approval',async()=>{
 const db=new IDBFactory();let dom=await open(db),w=dom.window;
 const old={id:'a',deck:'D',front:'Q',back:'A',tags:'',due:123,interval:1,reviews:5,lapses:1};
 try{
 const initial=await w.recallStorage.load();await w.recallStorage.commit(initial.revision,[old],[]);
 dom.window.close();dom=await open(db);w=dom.window;
 Object.defineProperty(id(w,'file'),'files',{configurable:true,value:[{name:'restore.json',size:100,text:async()=>JSON.stringify([])}]});
 w.confirm=()=>false;await w.restoreBackup(true);assert.equal((await w.recallStorage.load()).cards.length,1);assert.equal(await w.recallStorage.readRestoreBackup(),null);
 w.confirm=()=>true;await w.restoreBackup(true);assert.equal((await w.recallStorage.load()).cards.length,0);assert.deepEqual((await w.recallStorage.readRestoreBackup()).cards,[old]);
 }finally{dom.window.close()}
});
