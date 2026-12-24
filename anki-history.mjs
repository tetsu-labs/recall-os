import {fsrs,createEmptyCard} from 'ts-fsrs';
const DAY=86400000;
const integer=(v)=>Number.isSafeInteger(v);
const dateMs=v=>integer(v)&&v>=0&&v<=8640000000000000;
const scheduler=fsrs({enable_fuzz:false});
export function migrateAnki(raw, history, crt){
 const {id,type,queue,due,ivl,factor,reps,lapses,left,odue,odid,data}=raw;
 if(![id,type,queue,due,ivl,factor,reps,lapses,left,odue,odid].every(integer)||!([0,1,2,3].includes(type))||![-3,-2,-1,0,1,2,3,4].includes(queue)||ivl<0||reps<0||lapses<0||lapses>reps)throw Error('Anki復習データが不正です');
 const originalDue=odid?odue:due;
 const effectiveQueue=queue<0||odid||queue===4?(type===0?0:type===2?2:originalDue>365000?1:3):queue;
 const dueAt=effectiveQueue===0?0:effectiveQueue===1?originalDue*1000:(crt*1000+originalDue*DAY);
 if((effectiveQueue===2||effectiveQueue===3)&&(!integer(crt)||crt<=0)||!integer(dueAt)||Math.abs(dueAt)>8640000000000000)throw Error('Anki復習予定が不正です');
 const grades=history.filter(h=>h[1]>=1&&h[1]<=4&&h[6]>=0&&h[6]<=3);
 const last=grades.at(-1)?.[0];
 const result={due:Math.max(0,dueAt),interval:ivl,reviews:reps,lapses,anki:{id,type,queue,due,ivl,factor,reps,lapses,left,odue,odid,crt,history}};
 if(queue<0)result.paused=true;
 if(dateMs(last))result.lastReviewAt=last;
 let memory={};try{memory=JSON.parse(data)||{}}catch{}
 if(type!==0&&dateMs(last)){
  let card,source;
  if(Number.isFinite(memory.s)&&memory.s>0&&Number.isFinite(memory.d)&&memory.d>=1&&memory.d<=10){
   card=createEmptyCard(new Date(last));card.stability=memory.s;card.difficulty=memory.d;source='Anki FSRS';
  }else{
   try{card=createEmptyCard(new Date(grades[0][0]));for(const h of grades)card=scheduler.next(card,new Date(h[0]),h[1]).card;source='FSRS 推定'}catch{card=null}
  }
  if(card&&card.stability>0&&Number.isFinite(card.difficulty)){
   result.fsrs={...card,state:type,due:new Date(result.due).toISOString(),last_review:new Date(last).toISOString(),scheduled_days:ivl,reps,lapses,learning_steps:0};
   result.anki.memorySource=source;
  }
 }
 // Keep raw exported memory values for future compatibility even when they cannot seed FSRS.
 if(Number.isFinite(memory.s)&&Number.isFinite(memory.d))result.anki.memory={s:memory.s,d:memory.d};
 return result;
}
