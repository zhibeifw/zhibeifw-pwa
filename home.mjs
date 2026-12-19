import {coursePlan,newCourses} from './core.mjs';
import {recentProgress,episodeProgress,loadSeriesPosition} from './storage.mjs';

const studyLimit=10;

export function homeSelection(catalog){
 const byId=new Map(catalog.series.map(s=>[s.id,s]));
 const updates=newCourses(catalog.series.filter(s=>s.episodes.length));
 const picks=new Set();
 for(const {seriesId} of catalog.featured){
  const course=byId.get(seriesId);
  if(course?.episodes.length)picks.add(course);
  if(picks.size===10)break;
 }
 return {updates,picks:[...picks]};
}

// recent 索引已按实际收听时间倒序排列。早期记录可能只有单集 ID。
export function studyCandidates(series,rows){
 if(!rows.length)return [];
 const byId=new Map(series.map(s=>[s.id,s]));
 const candidates=new Set();
 for(const row of rows){
  if(row.hidden||!row.modified)continue;
  const course=row.seriesId?byId.get(row.seriesId):series.find(s=>s.episodes.some(e=>e.id===row.episodeId));
  if(course&&!candidates.has(course)&&course.episodes.some(e=>e.id===row.episodeId))candidates.add(course);
 }
 return [...candidates];
}

export function studyList(courses,progress,positions,activeId){
 const result=[];
 for(const course of courses){
  const {episode,count}=coursePlan(course.episodes,progress,positions.get(course.id),activeId);
  if(episode&&count<course.episodes.length)result.push({course,episode,count});
  if(result.length===studyLimit)break;
 }
 return result;
}

// 只查询首页需要的课程，已完成的课程不占在学名额。隐藏的单集仍参与整课计数。
export async function homeHistory(catalog,{updates,picks}){
 const recent=studyCandidates(catalog.series,await recentProgress());
 const records=new Map(),positions=new Map(),courses=[];
 const pending=new Set([...updates,...picks]);
 for(let start=0;pending.size||start<recent.length;start+=studyLimit){
  for(const s of recent.slice(start,start+studyLimit)){
   courses.push(s);
   if(!positions.has(s.id))pending.add(s);
  }
  const batch=[...pending];
  pending.clear();
  const [rows,states]=await Promise.all([
   episodeProgress(batch.flatMap(s=>s.episodes.map(e=>e.id))),
   Promise.all(batch.map(s=>loadSeriesPosition(s.id)))
  ]);
  batch.forEach((s,i)=>positions.set(s.id,states[i]));
  for(const row of rows)records.set(row.episodeId,row);
  if(studyList(courses,records,positions).length===studyLimit)break;
 }
 return {courses,records,positions};
}

export function updateTime(seconds,now=Math.floor(Date.now()/1000)){
 if(!Number.isFinite(seconds)||seconds<=0||seconds>now)return '';
 const elapsed=now-seconds;
 if(elapsed<60)return '刚刚';
 if(elapsed<3600)return Math.floor(elapsed/60)+'分钟前';
 if(elapsed<86400)return Math.floor(elapsed/3600)+'小时前';
 const days=Math.floor(elapsed/86400);
 if(days<=7)return days+'天前';
 if(days<=28)return Math.floor(days/7)+'周前';
 if(days<365)return Math.max(1,Math.floor(days/30))+'个月前';
 return Math.floor(days/365)+'年前';
}
