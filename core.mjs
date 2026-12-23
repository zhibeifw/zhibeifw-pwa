export const validId = v => typeof v === 'string' && v.length > 0 && v.length <= 100 && v === v.normalize('NFC') && /^[\p{L}\p{Nd}_-]+$/u.test(v);
export function nativeCourseLink(id, pageURL, userAgent) {
 if (!validId(id)) return null;
 return nativeLink(`series?id=${encodeURIComponent(id)}`,pageURL,userAgent);
}
export function nativeAppLink(pageURL,userAgent) {
 // Android 只注册了 series。省略 id 可以唤起应用，不指定课程。Windows 会拒绝无 id 的请求。
 if (/\bWindows NT\b/i.test(userAgent)) return null;
 return nativeLink('series',pageURL,userAgent);
}
function nativeLink(destination,pageURL,userAgent) {
 if (/\bAndroid\b/i.test(userAgent)) {
  if (/\b(?:Android TV|Google TV|AFT\w*)\b/i.test(userAgent)) return null;
  if (/\b(?:Chrome|Chromium)\//.test(userAgent)) {
   return `intent://${destination}#Intent;scheme=zhibeifw;S.browser_fallback_url=${encodeURIComponent(pageURL)};end`;
  }
  return `zhibeifw://${destination}`;
 }
 return /\b(?:iPhone|iPad|iPod|Macintosh|visionOS|Vision Pro|Windows NT)\b/i.test(userAgent) ? `zhibeifw://${destination}` : null;
}
export const validPath = v => typeof v === 'string' && v.length > 0 && v.length <= 300 && !/[\uD800-\uDFFF]/u.test(v) && !v.startsWith('/') && !v.includes('..') && !v.includes('//') && !/^[a-z][a-z\d+.-]*:/i.test(v) && !/[\\\x00-\x20\x7f?#%]/.test(v);
export const validOrigin = v => {try { const u = new URL(v);return u.protocol === 'https:' && u.origin === v && !u.username && !u.password;}catch{return false;}};
const title = v => typeof v === 'string' && v.trim().length > 0 && v.length <= 200;
export function parseAppNotice(config) {
  if (config?.enabled !== true || typeof config.message !== 'string') return null;
  const message = config.message.trim();
  if (!message || message.length > 180) return null;
  const label = typeof config.link?.label === 'string' ? config.link.label.trim() : '';
  const address = typeof config.link?.url === 'string' ? config.link.url.trim() : '';
  let link = null;
  if (label && label.length <= 32 && address.length <= 1000 && /^https:\/\/[^/?#@]+(?=[/?#]|$)/i.test(address) &&
      !/[\s\\\x00-\x1f\x7f]/.test(address)) {
    try {
      const url = new URL(address);
      if (url.protocol === 'https:' && url.hostname && !url.username && !url.password) link = {label, url:address};
    } catch {}
  }
  const id = typeof config.id === 'string' && config.id.length > 0 && config.id.length <= 64 &&
    !/[^A-Za-z0-9_-]/.test(config.id) ? config.id : null;
  return {dismissalKey:id ? 'id:' + id : 'message:' + message, message, link};
}

export function mediaURL(origin,path) {
 if(!validOrigin(origin) || !validPath(path)) throw Error('无效的资源地址');
 return origin + '/' + path.split('/').map(encodeURIComponent).join('/');
}
export function coverSourcePath(path, pixels) {
 const width = pixels <= 320 ? 320 : pixels <= 640 ? 640 : 0;
 return width ? path.replace(/\.[^./]+$/, extension => `-${width}${extension}`) : path;
}
export function parseCatalog(raw) {
 if(!Array.isArray(raw?.categories)) throw Error('课程目录格式无效');
 let rawSeries=0;
 const categories=[],series=[],catIds=new Set(),seriesIds=new Set(),episodeIds=new Set();
 for(const c of raw.categories) {
  if(!validId(c?.id)||!title(c.name)||catIds.has(c.id))continue;
  catIds.add(c.id);categories.push({id:c.id,name:c.name,icon:typeof c.icon==='string'?c.icon:'book-outline',color:typeof c.color==='string'?c.color:''});
  for(const s of Array.isArray(c.series)?c.series:[]) {
   rawSeries++;
   if(!validId(s?.id)||seriesIds.has(s.id)||!title(s.title)||!validPath(s.coverPath)||!['ongoing','completed'].includes(s.status))continue;
   seriesIds.add(s.id);
   const episodes=[];
   for(const e of Array.isArray(s.episodes)?s.episodes:[]) {
    if(!validId(e?.id)||episodeIds.has(e.id)||!title(e.title)||!validPath(e.audioPath))continue;
    episodeIds.add(e.id);episodes.push({id:e.id,title:e.title,audioPath:e.audioPath,duration:Number.isFinite(e.duration)&&e.duration>0&&e.duration<=86400?Math.round(e.duration):0});
   }
   series.push({id:s.id,title:s.title,categoryId:c.id,coverPath:s.coverPath,status:s.status,description:typeof s.description==='string'?s.description.slice(0,5000):'',updatedAt:Number.isInteger(s.updatedAt) && s.updatedAt > 0 && s.updatedAt < 1e11 ? s.updatedAt : 0,episodes});
  }
 }
 if(!categories.length||(rawSeries>0&&!series.length))throw Error('课程目录为空');
 const featured=(Array.isArray(raw.featured)?raw.featured:[]).filter(f=>title(f?.title)&&seriesIds.has(f.seriesId)).slice(0,50);
 const categoryOrder=[...new Set((Array.isArray(raw.categoryOrder)?raw.categoryOrder:[]).filter(id=>catIds.has(id)))];
 return {categories,series,featured,categoryOrder};
}
export const completed=(position,duration)=>duration>0&&(duration<=30?position/duration>=.95:duration-position<=30);
export const limitSearchText = value => Array.from(value).slice(0, 30).join('');
export function normalizeQuery(value) {
 return value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/gu, '')
   .normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ');
}
export function searchCourses(series, query) {
 const characters = Array.from(normalizeQuery(limitSearchText(query)));
 const full = characters.join('');
 const titles = series.map(course => normalizeQuery(course.title));
 const minimum = Math.min(2, characters.length);
 while (characters.length && characters.length >= minimum) {
  const prefix = characters.join('');
  const hits = series.map((course,index) => ({course,title:titles[index]}))
   .filter(item => item.title.includes(prefix))
   .sort((a,b) => Number(b.title.startsWith(prefix)) - Number(a.title.startsWith(prefix)))
   .slice(0,500).map(item => item.course);
  if (hits.length) return [hits, prefix];
  characters.pop();
 }
 return [[], full];
}
export const timeText = n => {n=Math.max(0,Math.floor(n||0));return `${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}`;};

export function manualCompletion(previous, duration, done) {
  return {
    ...previous, position: 0, duration: previous?.duration || duration,
    completed: done, modified: previous?.modified ?? 0, hidden: previous?.hidden ?? true
  };
}

export function playbackProgress(previous, position, duration, modified) {
  const done = completed(position, duration);
  return {
    ...previous, position: done ? 0 : position, duration, completed: !!previous?.completed || done, modified,
    hidden: previous?.hidden ?? false
  };
}

export function recentEntries(progress) {
  return [...progress]
    .filter(([,record]) => !record.hidden)
    .sort((a,b) => b[1].modified - a[1].modified)
    .slice(0,500);
}

export function relatedCourses(series,current){
 const seen=new Set([current.id]),result=[];
 for(const s of series){
  if(s.categoryId!==current.categoryId||!s.episodes.length||seen.has(s.id))continue;
  seen.add(s.id);
  result.push(s);
  if(result.length===10)break;
 }
 return result;
}

export function newCourses(series) {
 return series.filter(course => course.status === 'ongoing')
   .sort((a, b) => b.updatedAt - a.updatedAt)
   .slice(0, 10);
}

export function shareStartSeconds(text,duration){
 const match=/^([0-9]{1,4}):([0-5][0-9])$/.exec(text.trim().replace('：',':'));
 if(!match)return null;
 const total=Number(match[1])*60+Number(match[2]);
 return total<86400 && (!duration || total<duration)?total:null;
}

export function shareLink(page,series,episode,second){
 const url=new URL('/',page);
 if(!validId(series) || (episode!=null && !validId(episode)))throw new TypeError('课程编号无效');
 let hash='series/'+encodeURIComponent(series);
 if(episode!=null){
  hash+='?episode='+encodeURIComponent(episode);
  if(Number.isFinite(second) && second>=0)hash+='&t='+Math.floor(second);
 }
 url.hash=hash;
 return url.href;
}

// null 为普通课程，false 表示分享的目标已不可用。
export function sharedTarget(hash,course){
 const split=hash.indexOf('?');
 if(split<0)return null;
 try{
  if(decodeURIComponent(hash.slice(0,split))!=='#series/'+course.id)return false;
 }catch{return false;}
 const args=new URLSearchParams(hash.slice(split+1));
 const episode=course.episodes.find(e=>e.id===args.get('episode'));
 if(!episode || args.getAll('episode').length!==1 || args.getAll('t').length>1)return false;
 const raw=args.get('t');
 if(raw==null)return {episode,second:null};
 if(!/^\d{1,5}$/.test(raw) || Number(raw)>=(episode.duration||86400))return false;
 return {episode,second:Number(raw)};
}

export function coursePlan(episodes,progress,state,activeId){
 let count=0,latest,first,anchor,review,current;
 for(const e of episodes){
  const p=progress.get(e.id);
  if(p?.completed)count++;else first??=e;
  if(p?.modified && (!latest||p.modified>progress.get(latest.id).modified))latest=e;
  if(e.id===activeId)current=e;
  if(e.id===state?.reviewEpisodeId&&p?.completed&&p.position>0)review=e;
  if(e.id===state?.studyEpisodeId&&!p?.completed&&p?.position>0)anchor=e;
 }
 const resume=current??review??(latest&&progress.get(latest.id).position>0?latest:null);
 const nextUnfinished=anchor??first;
 return {count,nextUnfinished,episode:resume??nextUnfinished??episodes[0],
  title:!resume&&count&&count===episodes.length?'重新收听':resume||count||latest?'继续收听':'开始收听'};
}
