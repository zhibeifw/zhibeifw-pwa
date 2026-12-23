import test from 'node:test';
import assert from 'node:assert/strict';
import {searchHistory,saveSearch,clearSearchHistory} from '../storage.mjs';

function storage(t){
 const values=new Map();
 globalThis.localStorage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};
 t.after(()=>delete globalThis.localStorage);
 return values;
}
test('历史仅保留最近十条，归并等价输入并保留最后写法，网页版不转换繁简',t=>{
 storage(t);
 for(let n=0;n<=10;n++)saveSearch('课程'+n);
 assert.equal(searchHistory().length,10);
 assert.equal(searchHistory().at(-1),'课程1');
 for(const term of ['金剛經',' Ａbc  讲解 ','金刚经','abc 讲解','  ','\u200B'])saveSearch(term);
 assert.deepEqual(searchHistory().slice(0,4),['abc 讲解','金刚经','金剛經','课程10']);
 assert.equal(searchHistory().length,10);
 clearSearchHistory();
 assert.deepEqual(searchHistory(),[]);
});
test('历史损坏或禁止本地存储时仍能搜索，不影响其他记录',t=>{
 const values=storage(t);
 values.set('zbfw.pwa.searchHistory','{}');
 values.set('zbfw.pwa.favorites','["keep"]');
 assert.deepEqual(searchHistory(),[]);
 saveSearch('测试');
 assert.deepEqual(searchHistory(),['测试']);
 clearSearchHistory();
 assert.equal(values.get('zbfw.pwa.favorites'),'["keep"]');
 delete globalThis.localStorage;
 assert.equal(saveSearch('金刚经'),false);
 assert.deepEqual(searchHistory(),[]);
});
