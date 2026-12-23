import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeBackup,decodeBackup,combine} from '../backup.mjs';
const episode=(id,updated,position,played=updated,hidden=false,visibleAt=played)=>
 [id,'s',position,600,false,hidden,played,updated,'中观','第一课','图.jpg',true,visibleAt];
test('备份文件完整性与内容校验',async()=>{
 const a=[200,[['s',1,'中观','图.jpg']],[episode('e',100,42.25)]];
 const file=await encodeBackup(a);
 assert.deepEqual(await decodeBackup(file),a);
 await assert.rejects(decodeBackup(file.slice(0,-1)));
 await assert.rejects(encodeBackup([100,[],[...a[2],...a[2]]]));
 await assert.rejects(encodeBackup([100,[['s',10,'','../xx']],[]]));
});
test('合并收藏，进度、最近播放及隐藏时间独立，重复合并稳定',()=>{
 const local=[100,[['s',50,'旧',''],['b',10,'','']],[episode('e',100,80,100,true,400)]];
 const incoming=[300,[['s',120,'新',''],['a',20,'','']],[episode('e',300,42.25,200)]];
 const merged=combine(local,incoming);
 assert.equal(merged[1].length,3);
 assert.equal(merged[1].find(f=>f[0]==='s')[1],120);
 assert.deepEqual(merged[2][0],episode('e',300,42.25,200,true,400));
 assert.deepEqual(combine(merged,incoming),merged);
 assert.deepEqual(combine(local,[200,[],[episode('e',100,12)]])[2],local[2]);
});
