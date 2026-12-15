import {validId} from './core.mjs';
const PREFIX='zbfw.pwa.';
export function read(key,fallback){try{return JSON.parse(localStorage.getItem(PREFIX+key))??fallback;}catch{return fallback;}}
export function write(key,value){try{localStorage.setItem(PREFIX+key,JSON.stringify(value));return true;}catch{return false;}}

// 先读整表，再用逐条记录覆盖。只有数据库提交成功，才清理本次读到且未再改变的旧值。
export function legacyRecords(){
 const favorites=new Map(), progress=new Map(), imported=new Map();
 function parse(key,apply){
  const source=localStorage.getItem(key);
  if(source===null)return;
  let value;
  try{value=JSON.parse(source);}catch{return;}
  if(apply(value))imported.set(key,source);
 }
 function importList(list,apply){
  if(!Array.isArray(list))return false;
  let valid=true;
  for(const row of list)if(!apply(row))valid=false;
  return valid;
 }
 function put(id,value){
  if(!validId(id)||!Number.isFinite(value?.position)||value.position<0)return false;
  progress.set(id,value);
  return true;
 }
 function star(id,value){
  if(!validId(id))return false;
  if(value)favorites.set(id,value);
  else favorites.delete(id);
  return true;
 }
 try{
  parse(PREFIX+'favorites',list=>importList(list,id=>star(id,true)));
  parse(PREFIX+'progress',list=>importList(list,row=>Array.isArray(row)&&put(row[0],row[1])));
  for(let i=0;i<localStorage.length;i++){
   const key=localStorage.key(i);
   if(!key?.startsWith(PREFIX))continue;
   for(const [name,apply] of [['favorites',star],['progress',put]]){
    const prefix=PREFIX+name+'.';
    if(key.startsWith(prefix))parse(key,value=>apply(key.slice(prefix.length),value));
   }
  }
 }catch{/* 浏览器可能禁用本地存储。 */}
 return {favorites,progress,cleanup(){
  for(const [key,value] of imported){
   if(localStorage.getItem(key)===value)localStorage.removeItem(key);
  }
 }};
}

// 负时间让 getAll 直接按最近在前取前 500 条。隐藏记录没有索引键。
export function progressRow(episodeId,record){
 const row={...record,episodeId};
 if(record.hidden)delete row.recentKey;
 else row.recentKey=Number.isFinite(record.modified)&&record.modified?-record.modified:0;
 return row;
}

export function seriesPosition(previous,seriesId,episodeId,action){
 if(action==='study')return {seriesId,studyEpisodeId:episodeId};
 if(action==='review')return {...previous,seriesId,reviewEpisodeId:episodeId};
 if(previous?.reviewEpisodeId!==episodeId)return previous;
 const next={...previous};
 delete next.reviewEpisodeId;
 return next;
}

function upgrade(db){
 if(!db.objectStoreNames.contains('catalog'))db.createObjectStore('catalog');
 const favorites=db.createObjectStore('favorites',{keyPath:'seriesId'});
 const progress=db.createObjectStore('progress',{keyPath:'episodeId'});
 progress.createIndex('recent','recentKey');
 progress.createIndex('series','seriesId');
 const series=db.createObjectStore('series_progress',{keyPath:'seriesId'});
 const old=legacyRecords();
 for(const [seriesId,value] of old.favorites)favorites.put({...value,seriesId});
 const latest=new Map();
 for(const [id,row] of old.progress){
  progress.put(progressRow(id,row));
  if(validId(row.seriesId)&&row.modified>(latest.get(row.seriesId)?.modified??0))
   latest.set(row.seriesId,{id,modified:row.modified});
 }
 for(const [seriesId,{id}] of latest)series.put(seriesPosition(null,seriesId,id,'study'));
 return old.cleanup;
}

let dbPromise;
function database(){
 if(dbPromise)return dbPromise;
 const opening=new Promise((resolve,reject)=>{
  const request=indexedDB.open('zhibeifw.db',2);
  let cleanup,blocked=false;
  request.onupgradeneeded=()=>{
   if(blocked){request.transaction.abort();return;}
   cleanup=upgrade(request.result);
  };
  request.onerror=()=>reject(request.error);
  request.onblocked=()=>{
   blocked=true;
   reject(new DOMException('请关闭旧版网页后重试','InvalidStateError'));
  };
  request.onsuccess=()=>{
   const db=request.result;
   if(dbPromise!==opening){db.close();return;}
   const forget=()=>{if(dbPromise===opening)dbPromise=undefined;};
   db.onclose=forget;
   db.onversionchange=()=>{forget();db.close();};
   try{cleanup?.();}catch{/* 升级已提交，无须重复导入。 */}
   resolve(db);
  };
 });
 dbPromise=opening;
 opening.catch(()=>{if(dbPromise===opening)dbPromise=undefined;});
 return opening;
}

// 同一事务内提交，失败时保留原有记录。等待事务本身完成后才通知其他页面。
function run(db,names,mode,operation){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(names,mode);
  tx.onabort=()=>reject(tx.error??new DOMException('保存已中止','AbortError'));
  try{
   const result=operation(tx);
   tx.oncomplete=()=>resolve(result?.result);
  }catch(error){tx.abort();reject(error);}
 });
}

async function transaction(names,mode,operation){
 for(let attempt=0;attempt<2;attempt++){
  try{return await run(await database(),names,mode,operation);}
  catch(error){
   if(attempt||['QuotaExceededError','SecurityError','NotSupportedError','VersionError'].includes(error.name))throw error;
  }
 }
}

export const cachedCatalog=()=>transaction('catalog','readonly',tx=>tx.objectStore('catalog').get('current')).catch(()=>null);
export const cacheCatalog=value=>transaction('catalog','readwrite',tx=>tx.objectStore('catalog').put(value,'current')).then(()=>true,()=>false);

export async function loadFavorites(){
 const rows=await transaction('favorites','readonly',tx=>tx.objectStore('favorites').getAll());
 return new Map(rows.map(row=>[row.seriesId,row]));
}
export function saveFavorite(seriesId,value){
 return transaction('favorites','readwrite',tx=>{
  const store=tx.objectStore('favorites');
  return value?store.put({...value,seriesId}):store.delete(seriesId);
 });
}

export function recentProgress(){
 return transaction('progress','readonly',tx=>tx.objectStore('progress').index('recent').getAll(null,500));
}
export async function episodeProgress(ids){
 // 按单集主键读取，也兼容早期仅手动标记、没有 seriesId 的记录。
 const requests=[];
 await transaction('progress','readonly',tx=>{
  const store=tx.objectStore('progress');
  requests.length=0;
  for(const id of ids)requests.push(store.get(id));
 });
 return requests.map(r=>r.result).filter(Boolean);
}
export function seriesHistory(id){
 return transaction('progress','readonly',tx=>tx.objectStore('progress').index('series').getAll(id));
}
export function loadSeriesPosition(seriesId){
 return transaction('series_progress','readonly',tx=>tx.objectStore('series_progress').get(seriesId));
}
export function saveProgress(id,record,action){
 const row=progressRow(id,record);
 return transaction(action?['progress','series_progress']:'progress','readwrite',tx=>{
  tx.objectStore('progress').put(row);
  if(!action)return;
  const series=tx.objectStore('series_progress');
  const request=series.get(row.seriesId);
  request.onsuccess=()=>{
   const state=seriesPosition(request.result,row.seriesId,id,action);
   if(state!==request.result)series.put(state);
  };
 });
}
export function hideRecent(){
 return transaction('progress','readwrite',tx=>{
  const request=tx.objectStore('progress').index('recent').openCursor();
  request.onsuccess=()=>{
   const cursor=request.result;
   if(!cursor)return;
   const row=cursor.value;
   cursor.update(progressRow(row.episodeId,{...row,hidden:true}));
   cursor.continue();
  };
 });
}
