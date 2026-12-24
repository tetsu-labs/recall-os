import {migrateAnki} from './anki-history.mjs';
import { unzipSync } from 'fflate';
import { Decompress } from 'fzstd';

export const LIMIT = 64 * 1024 * 1024;
const MAX_CARDS = 50000, MAX_ENTRIES = 10000;
const decoder = new TextDecoder('utf-8', {fatal:true});
const text = b => decoder.decode(b);
const supported = /\.(apkg|colpkg|zip|csv|tsv|txt|json)$/i;
const hidden = name => name.split('/').some(p => p.startsWith('.') || p === '__MACOSX');
// Explicitly marked non-import records in the generated study bundle are metadata, not cards.
const nonImportRecord = name => name.split('/').some(p => /^\d+_要確認・統合記録$/.test(p) || /非インポート/.test(p)) || /(?:^|\/)(?:前版_)?集計\.json$/i.test(name);

function extract(bytes, select, budget) {
  const seen = new Set();
  if (bytes.length > LIMIT) throw Error('ファイルは64MiBまで');
  return unzipSync(bytes, {filter(file) {
    const name = file.name;
    if (++budget.entries > MAX_ENTRIES) throw Error('ZIP内のファイル数が上限を超えています');
    if (seen.has(name)) throw Error('ZIP内に同名ファイルがあります');
    seen.add(name);
    if (name.includes('\\') || name.startsWith('/') || name.split('/').includes('..') || name.includes('\0')) throw Error('不正なZIPパス');
    if (!select(name)) return false;
    if (!Number.isSafeInteger(file.originalSize) || file.originalSize < 0 || (budget.bytes += file.originalSize) > LIMIT) throw Error('展開サイズが64MiBを超えています');
    return true;
  }});
}

// Validate a single Zstandard frame and its window before calling the decoder.
// Unknown content size is allowed only with a bounded window; output is counted separately.
export function zstdDatabase(bytes, budget) {
  if (bytes.length < 6 || bytes[0] !== 0x28 || bytes[1] !== 0xb5 || bytes[2] !== 0x2f || bytes[3] !== 0xfd) throw Error('非対応のZstandardフレーム');
  const f = bytes[4], single = !!(f & 32), checksum = !!(f & 4), flag = f >> 6;
  if (f & 24) throw Error('非対応のZstandardヘッダー');
  let p = 5;
  if (!single) {
    const w = bytes[p++], base = 2 ** (10 + (w >> 3));
    if (base + base / 8 * (w & 7) > 32 * 1024 * 1024) throw Error('Zstandardのウィンドウが大きすぎます');
  }
  const dictSize = [0,1,2,4][f & 3];
  if (dictSize) throw Error('辞書付きZstandardは未対応');
  const n = [single ? 1 : 0,2,4,8][flag];
  if (p + n > bytes.length) throw Error('Zstandardヘッダー破損');
  let declared = 0;
  for (let i = 0; i < n; i++) declared += bytes[p+i] * 256 ** i;
  if (n === 2) declared += 256;
  if (declared > LIMIT - budget.bytes) throw Error('展開サイズが64MiBを超えています');
  p += n;
  let last = false;
  while (!last) {
    if (p + 3 > bytes.length) throw Error('Zstandardブロック破損');
    const h = bytes[p] | bytes[p+1] << 8 | bytes[p+2] << 16;
    p += 3; last = !!(h & 1);
    const type = (h >> 1) & 3, size = h >> 3;
    if (type === 3 || size > 131072) throw Error('不正なZstandardブロック');
    p += type === 1 ? 1 : size;
    if (p > bytes.length) throw Error('Zstandardブロック破損');
  }
  if (p + (checksum ? 4 : 0) !== bytes.length) throw Error('複数フレームまたは不正なZstandard末尾');
  let length = 0;
  const chunks = [];
  const stream = new Decompress(chunk => {
    length += chunk.length;
    if (length + budget.bytes > LIMIT) throw Error('展開サイズが64MiBを超えています');
    chunks.push(chunk.slice());
  });
  stream.push(bytes, true);
  if (n && length !== declared) throw Error('Zstandard展開サイズ不一致');
  budget.bytes += length;
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}

function simpleField(s) {
  if (typeof s !== 'string' || /\[sound:|\{\{c\d+::|<(?:img|audio|video|object|embed|iframe|script|style|svg)\b/i.test(s)) return null;
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?(?:div|p|b|strong|i|em|u)\s*>/gi, m => /^<\/?(div|p)/i.test(m) ? '\n' : '');
  if (/<[^>]*>/.test(s)) return null;
  const named = {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
  return s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(m,k)=>{
    if (k[0] !== '#') return named[k.toLowerCase()] ?? m;
    const hex = k[1].toLowerCase() === 'x';
    const v = parseInt(k.slice(hex?2:1), hex?16:10);
    return v > 0 && v <= 0x10ffff && !(v >= 0xd800 && v <= 0xdfff) ? String.fromCodePoint(v) : m;
  }).trim();
}

function rows(db, sql) { return db.exec(sql)[0]?.values ?? []; }
function normalDeck(name) { return String(name).replaceAll('\x1f','::'); }

function packageCards(db, importSchedule) {
  // Never query views supplied by an imported package.
  db.run('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;');
  const tables = new Set(rows(db,"SELECT name FROM sqlite_master WHERE type='table'").map(r=>r[0]));
  for (const name of ['notes','cards','col']) if (!tables.has(name)) throw Error('Ankiデータベースではありません');
  const decks = new Map(), models = new Map();
  if (tables.has('decks') && tables.has('notetypes') && tables.has('templates') && tables.has('fields')) {
    for (const [id,name] of rows(db,'SELECT id,name FROM decks')) decks.set(id,normalDeck(name));
    for (const [id] of rows(db,'SELECT id FROM notetypes')) models.set(id,{fields:0,templates:0});
    for (const [id,count] of rows(db,'SELECT ntid,count(*) FROM fields GROUP BY ntid')) if(models.has(id)) models.get(id).fields=count;
    for (const [id,count] of rows(db,'SELECT ntid,count(*) FROM templates GROUP BY ntid')) if(models.has(id)) models.get(id).templates=count;
  } else {
    const [d,m] = rows(db,'SELECT decks,models FROM col LIMIT 1')[0] || [];
    for (const deck of Object.values(JSON.parse(d))) decks.set(Number(deck.id),normalDeck(deck.name));
    for (const model of Object.values(JSON.parse(m))) if(model.type===0) models.set(Number(model.id),{fields:model.flds?.length,templates:model.tmpls?.length});
  }
  const count = rows(db,'SELECT count(*) FROM cards')[0][0];
  if (count > MAX_CARDS) throw Error('カードは一度に5万枚まで');
  const out = []; let skipped = 0;
  const columns=new Set(rows(db,'PRAGMA table_info(cards)').map(r=>r[1]));
  const scheduleFields=['id','type','queue','due','ivl','factor','reps','lapses','left','odue','odid','data'];
  const hasSchedule=importSchedule&&scheduleFields.every(k=>columns.has(k))&&rows(db,'PRAGMA table_info(col)').some(r=>r[1]==='crt');
  const crt=hasSchedule?rows(db,'SELECT crt FROM col LIMIT 1')[0]?.[0]:null;
  const histories=new Map();
  if(hasSchedule&&tables.has('revlog')){
    const historyStmt=db.prepare('SELECT cid,id,ease,ivl,lastIvl,factor,time,type FROM revlog ORDER BY cid,id');
    try{while(historyStmt.step()){
      const [cid,...entry]=historyStmt.get();
      if(![cid,...entry].every(Number.isSafeInteger)||entry[0]<0||entry[0]>8640000000000000)throw Error('Anki評価履歴が不正です');
      if(!histories.has(cid))histories.set(cid,[]);
      histories.get(cid).push(entry);
      if(histories.get(cid).length>5000)throw Error('カード1枚の復習履歴が5000件を超えています。履歴なしで再エクスポートしてください');
    }}finally{historyStmt.free()}
  }
  const stmt = db.prepare('SELECT c.ord,c.did,c.odid,n.mid,n.flds,n.tags,n.guid'+(hasSchedule?','+scheduleFields.map(k=>'c.'+k).join(','):'')+' FROM cards c JOIN notes n ON c.nid=n.id ORDER BY c.id LIMIT 50001');
  try {
    while(stmt.step()) {
      const [ord,did,odid,mid,flds,tags,guid,...schedule] = stmt.get();
      const model = models.get(mid), deck = decks.get(odid || did);
      const raw = typeof flds==='string'?flds.split('\x1f'):[];
      if (ord!==0 || !model || model.fields!==2 || model.templates!==1 || raw.length!==2 || !deck) {skipped++;continue;}
      const [front,back] = raw.map(simpleField);
      if (!front || !back) {skipped++; continue;}
      const card={front,back,tags:String(tags||'').trim(),deck,ankiGuid:String(guid||'')};
      if(hasSchedule)Object.assign(card,migrateAnki(Object.fromEntries(scheduleFields.map((k,i)=>[k,schedule[i]])),histories.get(schedule[0])||[],crt));
      out.push(card);
    }
  } finally { stmt.free(); }
  return {cards:out,skipped:Math.max(skipped,count-out.length)};
}

export async function readArchive(name, bytes, openDB, progress=()=>{}, importSchedule=true) {
  const budget={bytes:0,entries:0};
  const out={cards:[],texts:[],skipped:0,files:0,ignored:0};
  async function visit(name, bytes, depth) {
    if (depth > 2) throw Error('ZIPの入れ子は2階層まで');
    progress(name);
    if (/\.(apkg|colpkg)$/i.test(name)) {
      const entries=extract(bytes, n=>/^collection\.anki(2|21|21b)$/.test(n),budget);
      // Never silently import the legacy warning database from a modern package.
      let data=entries['collection.anki21b'];
      if(data) data=zstdDatabase(data,budget);
      else data=entries['collection.anki21'] || entries['collection.anki2'];
      if(!data || text(data.subarray(0,16))!=='SQLite format 3\0') throw Error(name+'：Ankiデータベースがありません');
      const db=await openDB(data);
      try {const result=packageCards(db,importSchedule);for(const card of result.cards)out.cards.push(card);out.skipped+=result.skipped;out.files++;}
      finally {db.close();}
    } else if (/\.zip$/i.test(name)) {
      const files=extract(bytes,n=>{if(hidden(n)||!supported.test(n)||n.endsWith('/'))return false;if(nonImportRecord(n)){out.ignored++;return false}return true},budget);
      for (const [path,data] of Object.entries(files)) await visit(path,data,depth+1);
      if (!Object.keys(files).length) throw Error(name+'：対応ファイルがありません');
    } else if (supported.test(name)) {
      out.texts.push({name,text:text(bytes).replace(/^\uFEFF/,'')});out.files++;
    } else out.ignored++;
    if(out.cards.length>MAX_CARDS) throw Error('カードは一度に5万枚まで');
  }
  await visit(name,bytes,0);
  if(!out.files) throw Error('対応ファイルがありません');
  return out;
}

