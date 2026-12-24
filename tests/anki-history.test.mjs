import test from 'node:test';
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import {zipSync,strToU8} from 'fflate';
import {zstdCompressSync} from 'node:zlib';
import {readArchive} from '../archive-core.mjs';
import {migrateAnki} from '../anki-history.mjs';
import {fsrs} from 'ts-fsrs';
import {planSync} from '../sync-core.mjs';
const SQL=await initSqlJs(), crt=1700000000, day=86400000, at=crt*1000+day*8;
const base={id:7,type:2,queue:2,due:12,ivl:4,factor:2500,reps:2,lapses:0,left:0,odue:0,odid:0,data:'{"s":4.2,"d":5.1}'};
const hist=[[at-day,3,1,0,2500,1000,0],[at,3,4,1,2500,2000,1]];
function fixture(modern){
 const db=new SQL.Database();
 db.run('CREATE TABLE col(crt INTEGER,decks TEXT,models TEXT);CREATE TABLE notes(id INTEGER,mid INTEGER,flds TEXT,tags TEXT,guid TEXT);CREATE TABLE cards(id INTEGER,nid INTEGER,did INTEGER,ord INTEGER,type INTEGER,queue INTEGER,due INTEGER,ivl INTEGER,factor INTEGER,reps INTEGER,lapses INTEGER,left INTEGER,odue INTEGER,odid INTEGER,data TEXT);CREATE TABLE revlog(id INTEGER,cid INTEGER,ease INTEGER,ivl INTEGER,lastIvl INTEGER,factor INTEGER,time INTEGER,type INTEGER)');
 db.run('INSERT INTO col VALUES(?,?,?)',[crt,JSON.stringify({1:{id:1,name:'Deck'}}),JSON.stringify({1:{id:1,type:0,flds:[{},{}],tmpls:[{}]}})]);
 if(modern)db.run("CREATE TABLE decks(id INTEGER,name TEXT);INSERT INTO decks VALUES(1,'Deck');CREATE TABLE notetypes(id INTEGER);INSERT INTO notetypes VALUES(1);CREATE TABLE fields(ntid INTEGER);INSERT INTO fields VALUES(1),(1);CREATE TABLE templates(ntid INTEGER);INSERT INTO templates VALUES(1)");
 db.run('INSERT INTO notes VALUES(1,1,?,?,?)',['Q\x1fA','','guid']);
 db.run('INSERT INTO cards VALUES(7,1,1,0,2,2,12,4,2500,2,0,0,0,0,?)',[base.data]);
 for(const [id,...rest] of hist)db.run('INSERT INTO revlog VALUES(?,7,?,?,?,?,?,?)',[id,...rest]);
 const data=db.export();db.close();return data;
}
for(const modern of [false,true])test('Anki '+(modern?'modern':'legacy')+' imports history and FSRS state',async()=>{
 const bytes=fixture(modern),pkg=zipSync(modern?{'collection.anki21b':zstdCompressSync(bytes),'collection.anki2':strToU8('placeholder')}:{'collection.anki21':bytes});
 const [c]=(await readArchive('deck.apkg',pkg,b=>new SQL.Database(b))).cards;
 assert.equal(c.due,crt*1000+12*day);assert.equal(c.interval,4);assert.equal(c.reviews,2);assert.equal(c.lastReviewAt,at);assert.deepEqual(c.anki.history,hist);assert.equal(c.fsrs.stability,4.2);assert.equal(c.fsrs.difficulty,5.1);
 const next=fsrs({enable_fuzz:false}).next({...c.fsrs,due:new Date(c.fsrs.due),last_review:new Date(c.fsrs.last_review)},new Date(c.due),3).card;
 assert.equal(next.reps,3);assert.ok(next.due>new Date(c.due));
 const card={...c,id:'test'};const plan=await planSync([card],[],[]);assert.deepEqual(plan.pushes[0].card,card);
});
test('Anki new, learning, day learning, suspended and filtered schedules',()=>{
 assert.equal(migrateAnki({...base,type:0,queue:0,due:999,reps:0},[],crt).due,0);
 assert.equal(migrateAnki({...base,type:1,queue:1,due:crt+123},hist,crt).due,(crt+123)*1000);
 assert.equal(migrateAnki({...base,type:3,queue:3,due:20},hist,crt).due,crt*1000+20*day);
 assert.equal(migrateAnki({...base,queue:-1},hist,crt).paused,true);
 assert.equal(migrateAnki({...base,queue:4,due:crt+123,odid:1,odue:18},hist,crt).due,crt*1000+18*day);
});
test('legacy history estimates FSRS, absent history never invents last review',()=>{
 const c=migrateAnki({...base,data:'{}'},hist,crt);assert.equal(c.anki.memorySource,'FSRS 推定');assert.ok(c.fsrs.stability>0);
 const empty=migrateAnki(base,[],crt);assert.equal(empty.fsrs,undefined);assert.equal(empty.lastReviewAt,undefined);assert.equal(empty.reviews,2);
});
test('unchecked migration imports content without schedule or history',async()=>{
 const result=await readArchive('a.apkg',zipSync({'collection.anki21':fixture(false)}),b=>new SQL.Database(b),()=>{},false);
 assert.equal(result.cards[0].front,'Q');assert.equal(result.cards[0].anki,undefined);assert.equal(result.cards[0].due,undefined);
});
