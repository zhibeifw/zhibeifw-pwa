import test from 'node:test';
import assert from 'node:assert/strict';
import {shareLink,shareStartSeconds,sharedTarget} from '../core.mjs';
const course={id:'入中论-1', episodes:[{id:'e_2',duration:600},{id:'e_1',duration:0}]};
const address='https://web.zhibeifw.org/';
test('分享开始时间允许零秒和累计分钟，拒绝无效时间及本集结尾',()=>{
 assert.equal(shareStartSeconds('00:00',60),0);
 assert.equal(shareStartSeconds('1:23',84),83);
 assert.equal(shareStartSeconds('121:05',0),7265);
 for(const bad of ['', '01:60','01:2','-1:30','01:24','1:23:00','1440:00'])assert.equal(shareStartSeconds(bad,84),null);
 assert.equal(shareStartSeconds('1440:00',0),null);
});
test('分享保留本站域名，不带来源参数或个人状态，用 ID 而非排列顺序',()=>{
 const url=shareLink(address+'?from=abc#home',course.id,'e_2',61.99);
 assert.equal(url,address+'#series/'+encodeURIComponent(course.id)+'?episode=e_2&t=61');
 assert.deepEqual(sharedTarget(new URL(url).hash,course),{episode:course.episodes[0],second:61});
 assert.equal(shareLink(address,'s'),'https://web.zhibeifw.org/#series/s');
 assert.equal(shareLink(address,'s','e'),'https://web.zhibeifw.org/#series/s?episode=e');
 assert.equal(shareLink(address,'s','e',0),'https://web.zhibeifw.org/#series/s?episode=e&t=0');
});
test('下架、跨课、非法或重复参数不能误播另一集或越界',()=>{
 const hash='#series/'+encodeURIComponent(course.id);
 assert.equal(sharedTarget(hash,course),null);
 for(const query of ['episode=missing','episode=e_1&episode=e_2','episode=e_2&t=-1','episode=e_2&t=600','episode=e_2&t=Infinity','episode=e_1&t=86400','episode=e_2&t=1&t=4','episode=e_1&t=1.5']){
  assert.equal(sharedTarget(hash+'?'+query,course),false);
 }
 assert.equal(sharedTarget('#series/other?episode=e_1',course),false);
 assert.equal(sharedTarget(hash+'?episode=e_1',course).second,null);
});
