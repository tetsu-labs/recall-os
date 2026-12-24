import {readArchive} from './archive-core.mjs';
let sql;
globalThis.recallReadArchive=(name,bytes,progress,importSchedule)=>readArchive(name,bytes,async data=>{
  if(typeof globalThis.initSqlJs!=='function') throw Error('SQLiteモジュール未配置。PWAビルド版を利用してください');
  sql ||= globalThis.initSqlJs({locateFile:file=>new URL(file,location.href).href});
  try{return new (await sql).Database(data)}catch(e){sql=null;throw e}
},progress,importSchedule);

