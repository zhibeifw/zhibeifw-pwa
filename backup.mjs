import {validId,validPath} from './core.mjs';

export const backupLimit=16*1024*1024;
const text=new TextEncoder(),decode=new TextDecoder('utf-8',{fatal:true});
function requireValid(ok){if(!ok)throw Error('无效的备份文件');}
const time=t=>Number.isSafeInteger(t)&&t>=0&&t<=253402300799999;
const seconds=n=>Number.isFinite(n)&&n>=0&&n<=86400;
const title=s=>typeof s==='string'&&s.length<=200&&!/[\0\uD800-\uDFFF]/u.test(s);
const cover=s=>s===''||validPath(s);
function checked(data,legacy=false){
 requireValid(Array.isArray(data)&&data.length===3&&time(data[0]));
 const [,favorites,progress]=data;
 requireValid(Array.isArray(favorites)&&favorites.length<=10000&&Array.isArray(progress)&&progress.length<=50000);
 const ids=new Set(),anchors=new Set();
 for(const f of favorites){
  requireValid(Array.isArray(f)&&f.length===4&&validId(f[0])&&!ids.has(f[0])&&time(f[1])&&title(f[2])&&cover(f[3]));
  ids.add(f[0]);
 }
 ids.clear();
 for(const p of progress){
  requireValid(Array.isArray(p)&&p.length===(legacy?12:13)&&validId(p[0])&&validId(p[1])&&!ids.has(p[0])&&
   seconds(p[2])&&seconds(p[3])&&typeof p[4]==='boolean'&&typeof p[5]==='boolean'&&time(p[6])&&time(p[7])&&
   title(p[8])&&title(p[9])&&cover(p[10])&&typeof p[11]==='boolean'&&(!p[11]||!anchors.has(p[1])));
  if(legacy)p.push(p[6]);
  requireValid(time(p[12]));
  ids.add(p[0]);
  if(p[11])anchors.add(p[1]);
 }
 return data;
}
async function header(payload,version){
 const digest=await crypto.subtle.digest('SHA-256',payload);
 return 'ZBFW-BACKUP-'+version+'\n'+btoa(String.fromCharCode(...new Uint8Array(digest)))+'\n';
}
export async function encodeBackup(data){
 const bytes=text.encode(JSON.stringify(checked(data)));
 requireValid(bytes.length+59<=backupLimit);
 return new Blob([await header(bytes,2),bytes],{type:'application/octet-stream'});
}
export async function decodeBackup(file){
 requireValid(file.size>59&&file.size<=backupLimit);
 const bytes=new Uint8Array(await file.arrayBuffer()),payload=bytes.subarray(59);
 const legacy=bytes[12]===49;
 requireValid(decode.decode(bytes.subarray(0,59))===await header(payload,legacy?1:2));
 return checked(JSON.parse(decode.decode(payload)),legacy);
}

// 单集记录依次为 ID、课程、位置、时长、听完、隐藏、播放时间、修改时间、课名、集名、封面、主线、可见性时间。
export function combine(local,incoming){
 const stars=new Map(local[1].map(f=>[f[0],f]));
 for(const f of incoming[1])if((stars.get(f[0])?.[1]??-1)<f[1])stars.set(f[0],f);
 const rows=new Map(local[2].map(p=>[p[0],p]));
 const anchors=new Map(local[2].filter(p=>p[11]).map(p=>[p[1],p]));
 for(const p of incoming[2]){
  const old=rows.get(p[0]);
  if(p[11]&&(anchors.get(p[1])?.[6]??-1)<p[6])anchors.set(p[1],p);
  if(!old){rows.set(p[0],p);continue;}
  requireValid(old[1]===p[1]);
  const next=(p[7]>old[7]?p:old).slice();
  const visibility=p[12]>old[12]?p:old;
  next[5]=visibility[5];next[12]=visibility[12];next[6]=Math.max(p[6],old[6]);
  rows.set(p[0],next);
 }
 const result=Array.from(rows.values(),p=>{
  const row=p.slice();row[11]=anchors.get(p[1])?.[0]===p[0];return row;
 });
 return checked([local[0],[...stars.values()],result]);
}
