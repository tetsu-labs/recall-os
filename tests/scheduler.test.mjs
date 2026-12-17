import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
test('bundled FSRS review and persisted state roundtrip', {skip: !fs.existsSync('scheduler.js')}, ()=>{
 const ctx=vm.createContext({window:{},Date,console});
 vm.runInContext(fs.readFileSync('scheduler.js','utf8'),ctx);
 const now=new Date('2026-12-17T00:00:00Z');
 for(const grade of [1,2,3,4]){
   const first=ctx.window.recallSchedule(undefined,grade,now,0.9);
   assert.ok(new Date(first.due)>now);
   assert.ok(first.stability>0);
   const saved=JSON.parse(JSON.stringify(first));
   const next=ctx.window.recallSchedule(saved,3,new Date(saved.due),0.9);
   assert.ok(new Date(next.due)>new Date(saved.due));
   assert.ok(next.reps>first.reps);
 }
});
