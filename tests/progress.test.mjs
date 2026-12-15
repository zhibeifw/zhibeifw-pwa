import test from 'node:test';
import assert from 'node:assert/strict';
import { manualCompletion, playbackProgress } from '../core.mjs';

const partial = {position: 42, duration: 100, completed: false, modified: 10, hidden: false};

test('手动标记归零，保留最近次序和隐藏状态', () => {
  const done = manualCompletion(partial, 100, true);
  assert.deepEqual(done, {...partial, position: 0, completed: true});
  assert.equal(manualCompletion(undefined, 100, true).hidden, true);
  assert.equal(manualCompletion({...done, hidden: true}, 100, false).hidden, true);
});

test('听完从头重播；清空最近后，定期保存不会恢复隐藏的记录', () => {
  const done = playbackProgress(partial, 70, 100, 20);
  assert.deepEqual(done, {...partial, position: 0, completed: true, modified: 20});
  assert.equal(playbackProgress({...done, hidden: true}, 75, 100, 25).hidden, true);
  assert.equal(playbackProgress({...done, completed: false}, 12, 100, 30).position, 12);
});

test('已听完的集复习时保留完成状态和新的播放位置，复习完归零',()=>{
 const saved=playbackProgress({...partial,completed:true,position:0},15,100,50);
 assert.equal(saved.completed,true);
 assert.equal(saved.position,15);
 assert.equal(playbackProgress(saved,90,100,60).position,0);
});

test('复习结束先回未听完的学习集，已完成或已下架则从头补缺',async()=>{
 const {coursePlan}=await import('../core.mjs');
 const episodes=['5','12','30','31'].map(id=>({id}));
 const map=new Map([['5',{completed:true}],['30',partial]]);
 const next=id=>coursePlan(episodes,map,{studyEpisodeId:id}).nextUnfinished?.id;
 assert.equal(next('30'),'30');
 assert.equal(next('gone'),'12');
 map.set('30',{completed:true});
 assert.equal(next('30'),'12');
 map.set('12',{completed:true});
 assert.equal(next('30'),'31');
 map.set('31',{completed:true});
 assert.equal(next('30'),undefined);
});

test('主按钮按目录、学习位置和复习位置选集，追加新课不重置进度',async()=>{
 const {coursePlan}=await import('../core.mjs');
 const eps=['5','30','31'].map(id=>({id}));
 const map=new Map(),state={studyEpisodeId:'30',reviewEpisodeId:'5'};
 const plan=()=>coursePlan(eps,map,state);
 assert.equal(plan().title,'开始收听');
 map.set('30',partial);map.set('5',{position:9,completed:true});
 assert.equal(plan().episode.id,'5');assert.equal(plan().count,1);
 map.get('5').position=0;
 assert.equal(plan().episode.id,'30');
 map.set('30',{completed:true});assert.equal(plan().episode.id,'31');
 map.set('31',{completed:true});assert.equal(plan().title,'重新收听');
 eps.push({id:'43'});assert.equal(plan().episode.id,'43');
});

test('跳听第 30 课后补第 21 课，听完第 29 课后直接到 31',async()=>{
 const {coursePlan}=await import('../core.mjs');
 const eps=Array.from({length:40},(_,i)=>({id:String(i+1)}));
 const map=new Map(),state={studyEpisodeId:'30'};
 const plan=()=>coursePlan(eps,map,state);
 for(let i=1;i<=20;i++)map.set(String(i),{completed:true});
 map.set('30',partial);
 assert.equal(plan().episode.id,'30');
 map.set('30',{completed:true,position:0,modified:20});
 assert.equal(plan().episode.id,'21');
 assert.equal(plan().nextUnfinished.id,'21');
 assert.equal(plan().count,21);
 for(let i=21;i<=29;i++)map.set(String(i),{completed:true});
 assert.equal(plan().episode.id,'31');
 assert.equal(plan().nextUnfinished.id,'31');
});
