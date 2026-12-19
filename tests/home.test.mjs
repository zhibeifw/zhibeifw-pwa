import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCatalog} from '../core.mjs';
import {homeSelection, studyCandidates, studyList, updateTime} from '../home.mjs';
const courses=Array.from({length:18},(_,i)=>({
 id:'s'+i,title:'课'+i,status:i<3?'ongoing':'completed',updatedAt:i,
 episodes:[{id:'a'+i,title:'第一课'},{id:'b'+i,title:'第二课'}]
}));
const seriesIds=['removed','s0',...courses.map(s=>s.id)];
const entries=ids=>ids.map(seriesId=>({seriesId,title:seriesId}));
const catalog={series:courses,featured:entries(seriesIds)};
test('首页按周榜顺序去重、跳过失效课程，不补选，更新课使用最后一集',()=>{
 const {updates,picks}=homeSelection(catalog);
 assert.deepEqual(updates.map(s=>s.episodes.at(-1).id),['b2','b1','b0']);
 assert.deepEqual(picks,courses.slice(0,10));
 assert.deepEqual(homeSelection({...catalog,featured:entries(['s2','s1','s2'])}).picks,[courses[2],courses[1]]);
});
test('周榜兼容已有 featured，清单缺失、格式错误、下架或无单集时隐藏',()=>{
 const series=courses.slice(0,2).map((s,i)=>({...s,coverPath:'c.jpg',
  episodes:i?[]:[{id:'e',title:'第一课',audioPath:'e.mp3'}]}));
 const picks=featured=>homeSelection(parseCatalog({categories:[{id:'c',name:'分类',series}],featured})).picks.map(s=>s.id);
 for(const data of [undefined, null, {}, [null,{},...entries(['s1','gone'])]])assert.deepEqual(picks(data),[]);
 assert.deepEqual(picks(entries(['s0','s0'])),['s0']);
});
test('空资料库、隐藏记录、仅标记为听完、已下架均不生成在学条目',()=>{
 assert.deepEqual(studyCandidates(courses,[]),[]);
 assert.deepEqual(studyCandidates(courses,[
  {episodeId:'x',seriesId:'s0',modified:6},{episodeId:'a1',hidden:true,modified:5},
  {episodeId:'a2',completed:true},{episodeId:'a3',seriesId:'gone',modified:4}
 ]),[]);
});
test('在学以最近实际收听排序，整课去重，过滤已完成后取十门，包含旧记录',()=>{
 const rows=courses.map((s,i)=>({seriesId:s.id,episodeId:'a'+i,modified:100-i}));
 rows.unshift({episodeId:'b4',modified:105},{episodeId:'b4',modified:104});
 const candidates=studyCandidates(courses,rows);
 const progress=new Map([['a0',{completed:true}],['b0',{completed:true}],['a4',{completed:true}]]);
 const items=studyList(candidates,progress,new Map());
 assert.deepEqual(items.map(i=>i.course.id),['s4','s1','s2','s3','s5','s6','s7','s8','s9','s10']);
 assert.equal(items[0].episode.id,'b4');
 assert.equal(items[0].count,1);
});
test('在学沿用课程页复习、学习锚点及新增课程选集规则',()=>{
 const [course]=courses,progress=new Map([['a0',{completed:true,position:37}],['b0',{position:68}]]);
 const history=new Map([['s0',{studyEpisodeId:'b0',reviewEpisodeId:'a0'}]]);
 assert.equal(studyList([course],progress,history)[0].episode.id,'a0');
 progress.get('a0').position=0;
 assert.equal(studyList([course],progress,history)[0].episode.id,'b0');
 progress.get('b0').completed=true;
 assert.deepEqual(studyList([course],progress,history),[]);
 assert.equal(studyList([{...course,episodes:[...course.episodes,{id:'c0'}]}],progress,history)[0].episode.id,'c0');
});
test('更新时间使用真实秒值，缺失和未来不虚构日期',()=>{
 const now=1800000000;
 assert.equal(updateTime(0,now),'');
 assert.equal(updateTime(now+60,now),'');
 assert.equal(updateTime(now-7200,now),'2小时前');
 assert.equal(updateTime(-1,now),'');
 assert.equal(updateTime(now-59,now),'刚刚');
 assert.equal(updateTime(now-60,now),'1分钟前');
 for(const [days,label] of [
  [1,'1天前'], [7,'7天前'], [8,'1周前'], [13,'1周前'], [14,'2周前'],
  [15,'2周前'], [20,'2周前'], [21,'3周前'], [22,'3周前'], [27,'3周前'], [28,'4周前'],
  [29,'1个月前'], [30,'1个月前'], [59,'1个月前'], [60,'2个月前'],
  [90,'3个月前'], [360,'12个月前'], [361,'12个月前'], [364,'12个月前'], [365,'1年前'],
  [729,'1年前'], [730,'2年前'], [1095,'3年前']
 ])assert.equal(updateTime(now-days*86400,now),label,days+' 天');
});
