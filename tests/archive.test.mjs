import {test} from 'node:test';
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import {zipSync,strToU8} from 'fflate';
import {zstdCompressSync} from 'node:zlib';
import {readArchive,LIMIT,zstdDatabase} from '../archive-core.mjs';
const SQL=await initSqlJs();
const open=data=>new SQL.Database(data);
function fixture(modern=false){
  const db=new SQL.Database();
  db.run('CREATE TABLE col (decks text,models text); CREATE TABLE cards (id integer,nid integer,did integer,odid integer,ord integer); CREATE TABLE notes (id integer,mid integer,flds text,tags text,guid text);');
  if(modern){
    db.run('CREATE TABLE decks (id integer,name text); CREATE TABLE notetypes (id integer); CREATE TABLE fields (ntid integer); CREATE TABLE templates (ntid integer);');
    db.run('INSERT INTO decks VALUES (?,?)',[1,'CCNA\x1fOSPF']);db.run('INSERT INTO notetypes VALUES (1); INSERT INTO fields VALUES (1),(1); INSERT INTO templates VALUES (1);');
  }else db.run('INSERT INTO col VALUES (?,?)',[JSON.stringify({1:{id:1,name:'CCNA::OSPF'}}),JSON.stringify({1:{id:1,type:0,flds:[{},{}],tmpls:[{}]}})]);
  db.run('INSERT INTO notes VALUES (1,1,?,?,?), (2,1,?,?,?)',['OSPF\x1fリンク<br>ステート',' network ','abc','image\x1f<img src="a.png">','','def']);
  db.run('INSERT INTO cards VALUES (1,1,1,0,0),(2,2,1,0,0);');
  const result=db.export(); db.close();return result;
}
test('legacy APKG inside ZIP, nested folder, text entry, unsupported media card',async()=>{
  const pkg=zipSync({'collection.anki2':fixture()});
  const result=await readArchive('study.zip',zipSync({'network/a.apkg':pkg,'english/b.tsv':strToU8('cat\t猫'),'__MACOSX/._a.apkg':new Uint8Array()}),open);
  assert.equal(result.files,2);assert.equal(result.cards.length,1);assert.equal(result.skipped,1);
  assert.deepEqual(result.cards[0],{front:'OSPF',back:'リンク\nステート',deck:'CCNA::OSPF',tags:'network',ankiGuid:'abc'});
  assert.equal(result.texts[0].name,'english/b.tsv');
});
test('modern COLPKG chooses zstd database over legacy placeholder',async()=>{
  const pkg=zipSync({'collection.anki21b':new Uint8Array(zstdCompressSync(fixture(true))),'collection.anki2':strToU8('placeholder')});
  const result=await readArchive('modern.colpkg',pkg,open);assert.equal(result.cards[0].deck,'CCNA::OSPF');assert.equal(result.skipped,1);
});
test('legacy anki21 is preferred over anki2',async()=>{
  const result=await readArchive('old.apkg',zipSync({'collection.anki21':fixture(),'collection.anki2':strToU8('placeholder')}),open);assert.equal(result.cards.length,1);
});
test('broken modern package does not fall back to anki2',async()=>{
  await assert.rejects(readArchive('bad.apkg',zipSync({'collection.anki21b':strToU8('bad'),'collection.anki2':fixture()}),open),/Zstandard/);
});
test('bad or unsupported ZIP rejects',async()=>{
  await assert.rejects(readArchive('empty.zip',zipSync({'readme.pdf':strToU8('x')}),open),/対応ファイル/);
  await assert.rejects(readArchive('bad.zip',strToU8('broken'),open));
  await assert.rejects(readArchive('bad.zip',zipSync({'../x.tsv':strToU8('x')}),open),/不正なZIP/);
});
test('bounded expansion',()=>{
  const compressed=new Uint8Array(zstdCompressSync(strToU8('test')));
  assert.throws(()=>zstdDatabase(compressed,{bytes:LIMIT-1}),/64MiB/);
});

test('explicit non-import audit records in study bundle are ignored, not treated as decks',async()=>{
 const b=zipSync({'01_暗記デッキ/a.tsv':strToU8('Q\tA'),'02_補助教材/b.tsv':strToU8('R\tB'),'03_要確認・統合記録/前版_集計.json':strToU8('{"summary":1}'),'03_要確認・統合記録/要確認_非インポート.csv':strToU8('record,not a card'),'03_要確認・統合記録/前版_統合記録.csv':strToU8('record,not a card')});
 const r=await readArchive('study.zip',b,open);assert.equal(r.files,2);assert.equal(r.ignored,3);
 assert.deepEqual(r.texts.map(x=>x.name),['01_暗記デッキ/a.tsv','02_補助教材/b.tsv']);
});
