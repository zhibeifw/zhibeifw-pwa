import test from 'node:test';
import assert from 'node:assert/strict';
import {relatedCourses} from '../core.mjs';

const course=(id,categoryId='中观')=>({id,categoryId,episodes:[{id:id+'_1'}]});
const current=course('入中论讲解');
test('仅保留同分类的其他有效课程，按原顺序去重后取十门',()=>{
 const rest=Array.from({length:12},(_,i)=>course('课程'+i));
 const list=[current,course('其他','因明'),{...course('空'),episodes:[]},rest[0],...rest];
 assert.deepEqual(relatedCourses(list,current),rest.slice(0,10));
 assert.equal(list.length,16);
});
test('只剩本课、跨分类或已下架时没有相关课程',()=>{
 const other=course('其他','因明');
 const list=[current,other];
 assert.deepEqual(relatedCourses(list,current),[]);
 const peer=course('缘起赞');
 assert.deepEqual(relatedCourses([...list,peer],current),[peer]);
 assert.deepEqual(relatedCourses(list,current),[]);
});
