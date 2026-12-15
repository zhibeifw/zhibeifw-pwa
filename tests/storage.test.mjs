import assert from 'node:assert/strict';
import test from 'node:test';
import {legacyRecords,progressRow,seriesPosition} from '../storage.mjs';

test('逐条记录覆盖旧列表，保留取消收藏、隐藏及本地偏好',t=>{
 const data=new Map(Object.entries({
  'zbfw.pwa.favorites':'["a","b"]',
  'zbfw.pwa.favorites.a':'false',
  'zbfw.pwa.favorites.c':'{"title":"课程 C","addedAt":8}',
  'zbfw.pwa.progress':'[["one",{"position":5}],["two",{"position":30}]]',
  'zbfw.pwa.progress.one':'{"position":15,"hidden":true,"modified":20}',
  'zbfw.pwa.progress.corrupt':'{',
  'zbfw.pwa.origin':'"https://zbfw.org"',
  'zbfw.pwa.appNotice.dismissed':'true'
 }));
 globalThis.localStorage={get length(){return data.size},key:i=>[...data.keys()][i],
  getItem:key=>data.get(key)??null,removeItem:key=>data.delete(key)};
 t.after(()=>delete globalThis.localStorage);
 const {favorites,progress,cleanup}=legacyRecords();
 assert.deepEqual([...favorites],[['b',true],['c',{title:'课程 C',addedAt:8}]]);
 assert.deepEqual([...progress],[['one',{position:15,hidden:true,modified:20}],['two',{position:30}]]);
 assert.equal(data.size,8);
 data.set('zbfw.pwa.progress.one','{"position":40}');
 cleanup();
 assert.equal(data.has('zbfw.pwa.favorites'),false);
 assert.equal(data.has('zbfw.pwa.progress'),false);
 assert.equal(data.get('zbfw.pwa.progress.one'),'{"position":40}');
 assert.equal(data.has('zbfw.pwa.progress.corrupt'),true);
 assert.equal(data.has('zbfw.pwa.origin'),true);
 assert.equal(data.has('zbfw.pwa.appNotice.dismissed'),true);
});

test('最近播放索引按时间倒序，隐藏项不入索引',()=>{
 const record=progressRow('one',{modified:42,position:12});
 assert.equal(record.recentKey,-42);
 assert.equal(progressRow('one',{...record,hidden:true}).recentKey,undefined);
 assert.equal(progressRow('two',{position:10}).recentKey,0);
});

test('复习不覆盖学习位置，复习完成后移除复习位置',()=>{
 const normal=seriesPosition(undefined,'course','30','study');
 assert.equal(normal.studyEpisodeId,'30');
 const review=seriesPosition(normal,'course','5','review');
 assert.equal(review.studyEpisodeId,'30');
 assert.equal(review.reviewEpisodeId,'5');
 assert.deepEqual(seriesPosition(review,'course','5','finishReview'),normal);
 assert.deepEqual(seriesPosition(review,'course','3','finishReview'),review);
});
