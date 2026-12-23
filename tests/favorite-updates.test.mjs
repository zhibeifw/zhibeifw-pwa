import test from 'node:test';
import assert from 'node:assert/strict';
import {hasFavoriteUpdate} from '../storage.mjs';

test('收藏蓝点只比较单集 ID，升级、改名、排序、删集不误报',()=>{
 const check=(record,...ids)=>hasFavoriteUpdate(record,{episodes:ids.map(id=>({id,title:'改名'}))});
 const seen={seenEpisodes:['a','b']};
 assert.equal(check({},'a','b'),false);
 assert.equal(check(seen,'b','a'),false);
 assert.equal(check(seen,'b'),false);
 assert.equal(check(seen,'b','c'),true);
 assert.equal(check(seen,'b','c'),true);
 assert.equal(check({...seen,seenEpisodes:['b','c']},'b','c'),false);
});
