import {coursePlan,relatedCourses,shareStartSeconds,shareLink,sharedTarget,validPath,mediaURL,coverSourcePath,searchCourses,limitSearchText,normalizeQuery,timeText,manualCompletion,playbackProgress,recentEntries,nativeAppLink,nativeCourseLink,completed} from './core.mjs';
import {encodeBackup,decodeBackup} from './backup.mjs';
import {studySnapshot,restoreStudy} from './storage.mjs';
import {read,write,searchHistory,saveSearch,clearSearchHistory,legacyRecords,loadFavorites,saveFavorite,hasFavoriteUpdate,acknowledgeFavorite,episodeProgress,seriesHistory,
 recentProgress,hideRecent,saveProgress,loadSeriesPosition,seriesPosition} from './storage.mjs';
import {loadAppNotice,loadCatalog,currentOrigin,ensureOrigin,restoreCatalog} from './network.mjs';
import {version} from './assets/version.mjs';
import {homeSelection,homeHistory,studyCandidates,studyList,updateTime} from './home.mjs';
import {courseWaveform} from './waveform.mjs';
import {palette,icons} from './assets/design.mjs';
const $=s=>document.querySelector(s),main=$('#content'),audio=$('#audio');
const siteDomain=/^web\.(zhibeifw\.(?:com|org|app))$/.exec(location.hostname)?.[1];
if(siteDomain){
 $('#footer-privacy').hostname=siteDomain;
 $('.header-download').hostname=siteDomain;
}
$('#copyright-year').textContent=new Date().getFullYear();
const wave=courseWaveform(audio,syncPlaybackUI);
let balanceAudio=read('audio.balance',false)===true;
wave.configure(balanceAudio);
const seekInput = $('#seek');
const playerDetails = seekInput.closest('.player-details');
const sleepButton = $('#sleep');
// 键盘定位及页面底部为实际播放器高度留出空间，包括大字号。
const playerBar=$('#player');
new ResizeObserver(()=>{
 const height=playerBar.hidden?0:window.innerHeight-playerBar.getBoundingClientRect().top;
 document.documentElement.style.setProperty('--playback-space',Math.ceil(height)+'px');
}).observe(playerBar);
const speedInput = $('#speed');
let catalog=null,current=null,context='series',positionReady=false,pendingPosition=0,saveTime=0,waiting=false,reverse=false,stale=false;
let favorites=new Map(), progress=new Map(), memoryOnly=false;
const libraryChannel=typeof BroadcastChannel==='function'?new BroadcastChannel('zbfw-library'):null;
function libraryChanged(name){
 if(libraryChannel)libraryChannel.postMessage(name);
 else write('libraryChanged',[name,Date.now()]);
}
async function restoreLibrary(){
 try{favorites=await loadFavorites();}
 catch{
  // 升级受阻时只读旧副本，禁止用残缺的内存数据覆盖已存资料。
  memoryOnly=true;
  ({favorites,progress}=legacyRecords());
  notice('本地资料库暂不可用，请关闭其他网页版窗口后重新打开');
 }
}
let noticeTimer, lastSavedPosition;
let startedPlaying = false, revealOnPlay = true;
let stopAfterEpisode = false;
let checkingRoute = false, aboutRouteResult = '', initialRouteResult = '';
function notice(text){$('#notice').textContent=text;$('#notice').hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('#notice').hidden=true,5000);}
async function persist(id,action){
 const sid=progress.get(id)?.seriesId;
 if(action&&sid)homePositions.set(sid,seriesPosition(homePositions.get(sid),sid,id,action));
 try{
  if(memoryOnly)throw Error();
  await saveProgress(id,progress.get(id),action);
  libraryChanged('progress');
 }catch{notice('浏览器暂时无法保存收听记录');}
}
function el(tag,attrs={},...children){const node=document.createElement(tag);for(const [key,value] of Object.entries(attrs)){if(value==null)continue;if(key==='class')node.className=value;else if(key==='text')node.textContent=value;else if(key.startsWith('on'))node.addEventListener(key.slice(2),value);else node.setAttribute(key,String(value));}for(const c of children.flat())if(c!=null)node.append(c instanceof Node?c:document.createTextNode(String(c)));return node;}
function icon(name){const node=el('i',{'aria-hidden':'true'});node.style.setProperty('--icon',`url("./assets/${name}_24px.svg")`);return node;}
function setIcon(node,name){node.replaceChildren(icon(name));}
const appNoticeRegion=el('aside',{class:'app-notice','aria-label':'公告',hidden:''});
const dismissedAppNotices=new Set();
const appNoticePreference=key=>'appNotice.dismissed.'+key;
function layoutAppNotice(){
 if(appNoticeRegion.hidden)return;
 const content=appNoticeRegion.firstElementChild;
 if(/[\r\n]/.test(content.textContent)){
  appNoticeRegion.classList.remove('is-compact');
  return;
 }
 appNoticeRegion.classList.add('is-compact');
 appNoticeRegion.classList.toggle('is-compact',content.scrollWidth<=content.clientWidth);
}
new ResizeObserver(layoutAppNotice).observe(appNoticeRegion);
let appNoticeRequest, displayedNotice;
function refreshHomeNotice(){
 if(!document.hidden && getRoute()[0]==='home')refreshAppNotice();
}
function refreshAppNotice(){
 if(appNoticeRequest)return;
 appNoticeRequest=loadAppNotice().then(value=>{
  if(!value || dismissedAppNotices.has(value.dismissalKey) || read(appNoticePreference(value.dismissalKey),false)){
   appNoticeRegion.hidden=true;
   appNoticeRegion.replaceChildren();
   displayedNotice=null;
   return;
  }
  if(displayedNotice?.dismissalKey===value.dismissalKey && displayedNotice.message===value.message &&
     displayedNotice.link?.url===value.link?.url && displayedNotice.link?.label===value.link?.label)return;
  displayedNotice=value;
  const link=value.link && el('a',{href:value.link.url,target:'_blank',rel:'noopener noreferrer'},value.link.label);
  const close=el('button',{type:'button','aria-label':'关闭公告',onclick:()=>{
   dismissedAppNotices.add(value.dismissalKey);
   write(appNoticePreference(value.dismissalKey),true);
   displayedNotice=null;
   appNoticeRegion.hidden=true;
   appNoticeRegion.replaceChildren();
  }},icon('close'));
  appNoticeRegion.replaceChildren(el('p',{class:'app-notice-content'},el('span',{},value.message),link && ' ',link),close);
  appNoticeRegion.hidden=false;
  layoutAppNotice();
 }).finally(()=>{appNoticeRequest=null;});
}
for(const i of document.querySelectorAll('[data-icon]'))i.style.setProperty('--icon',`url("./assets/${i.dataset.icon}_24px.svg")`);
const route=(type,id='')=>'#'+type+(id?'/'+encodeURIComponent(id):'');
function getRoute(){const [type='home',...parts]=location.hash.slice(1).split('/');try{return [type||'home',decodeURIComponent(type==='series'?parts.join('/').split('?')[0]:parts.join('/'))];}catch{return ['home',''];}}
const findSeries=id=>catalog?.series.find(s=>s.id===id);
// 一次按需匹配当前页的单集，避免每行从头扫描目录。
function recentEpisodes(entries){
 const wanted=new Set(entries.map(([id])=>id)),matches=new Map();
 for(const s of catalog.series){
  if(!wanted.size)break;
  for(const e of s.episodes){
   if(wanted.delete(e.id))matches.set(e.id,{s,e});
  }
 }
 return matches;
}
const coverObserver = new ResizeObserver(entries => {
 for (const {target, contentRect} of entries) updateCover(target, contentRect.width);
});
const visibleCovers = new WeakSet();
const coversAwaitingConnection = new WeakSet();
let coverReconnectVersion = 0;
const coverVisibility = new IntersectionObserver(entries => {
 for (const {target, isIntersecting} of entries) {
  if (isIntersecting) {
   visibleCovers.add(target);
   retryCover(target);
  } else visibleCovers.delete(target);
 }
});
function retryCover(image) {
 if (navigator.onLine && image.isConnected && visibleCovers.has(image) && coversAwaitingConnection.has(image)) {
  updateCover(image, image.getBoundingClientRect().width, true);
 }
}
function watchCoverDensity() {
 matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', () => {
  for (const image of document.querySelectorAll('img[data-cover-path]')) {
   updateCover(image, image.getBoundingClientRect().width);
  }
  watchCoverDensity();
 }, {once:true});
}
watchCoverDensity();
function setCoverImage(image,path){
 const origin = currentOrigin();
 if (image.dataset.coverPath === path && image.dataset.coverOrigin === origin) return;
 image.dataset.coverPath = path;
 image.dataset.coverOrigin = origin;
 delete image.dataset.coverSrc;
 coversAwaitingConnection.delete(image);
 image.onerror = null;
 image.removeAttribute('src');
 coverObserver.observe(image);
 coverVisibility.observe(image);
 if (image.isConnected) updateCover(image, image.getBoundingClientRect().width);
}
function updateCover(image, width, afterReconnect = false) {
 const {coverPath: path, coverOrigin: origin} = image.dataset;
 if (width <= 0 || !validPath(path)) return;
 const source = coverSourcePath(path, Math.floor(width * window.devicePixelRatio));
 const original = mediaURL(origin, path);
 const src = source === path ? original : mediaURL(origin, source) + '?zbfw-cover';
 if (!afterReconnect && image.dataset.coverSrc === src) return;
 coversAwaitingConnection.delete(image);
 const startedOnline = navigator.onLine;
 const version = coverReconnectVersion;
 image.dataset.coverSrc = src;
 image.style.visibility='';
 image.onerror=()=>{
  if (image.getAttribute('src') === src && src !== original) {
   image.src = original;
   return;
  }
  if(image.hasAttribute('crossorigin')){
   image.removeAttribute('crossorigin');
   image.src=original;
   return;
  }
  image.removeAttribute('src');
  image.style.visibility='hidden';
  if (!afterReconnect && (!startedOnline || !navigator.onLine || coverReconnectVersion !== version)) {
   coversAwaitingConnection.add(image);
   retryCover(image);
  }
 };
 image.crossOrigin='anonymous';
 image.src=src;
}
function cover(s,loading='lazy'){
 if(!validPath(s.coverPath))return el('span',{class:'cover'});
 const image=el('img',{class:'cover',alt:'',loading,decoding:'async'});
 setCoverImage(image,s.coverPath);
 return image;
}
const courseStatus=s=>s.status==='completed'?'已完结':'更新中';
function card(s, detail, title=s.title){
 return el('a',{class:'card',href:route('series',s.id)},cover(s),el('strong',{},title),detail?el('small',{},detail):null);
}
// 鼠标按住封面横拖时滚动整行。触屏、触控板和键盘仍走浏览器原生滚动。
function enableShelfDrag(shelf){
 let press=null,dragged=false;
 shelf.addEventListener('pointerdown',e=>{
  if(!e.isPrimary || e.button!==0)return;
  dragged=false;
  if(e.pointerType!=='mouse'){
   shelf.classList.remove('mouse-scroll');
   return;
  }
  if(shelf.scrollWidth<=shelf.clientWidth+1 || e.target.closest('button,input,[popover]'))return;
  press={id:e.pointerId,x:e.clientX,y:e.clientY,left:shelf.scrollLeft};
  e.target.setPointerCapture(e.pointerId);
 });
 shelf.addEventListener('dragstart',e=>{if(press)e.preventDefault();});
 shelf.addEventListener('pointermove',e=>{
  if(press?.id!==e.pointerId || !(e.buttons&1))return;
  const dx=e.clientX-press.x;
  if(!dragged){
   if(Math.abs(dx)<6 || Math.abs(dx)<=Math.abs(e.clientY-press.y))return;
   dragged=true;
   // 松手后也不吸附回原卡片，下一次触摸时再恢复吸附。
   shelf.classList.add('dragging','mouse-scroll');
  }
  shelf.scrollLeft=press.left-dx;
 });
 function release(e){
  if(press?.id!==e.pointerId)return;
  press=null;
  shelf.classList.remove('dragging');
 }
 for(const event of ['pointerup','pointercancel','lostpointercapture'])shelf.addEventListener(event,release);
 // 拖动松手也可能触发链接的 click。键盘激活的 detail 为 0，始终放行。
 shelf.addEventListener('click',e=>{
  if(!dragged || !e.detail)return;
  dragged=false;
  e.preventDefault();
  e.stopPropagation();
 },true);
}
function section(name,items,layout='',href){
 if(!items.length)return null;
 const shelf=el('div',{class:'shelf '+layout},items);
 enableShelfDrag(shelf);
 const heading=href?el('a',{class:'section-link',href},name,icon('chevron_right')):name;
 const controls=el('div',{class:'shelf-controls',hidden:true});
 for(const [direction,label] of [[-1,'向左翻页'],[1,'向右翻页']]){
  controls.append(el('button',{'aria-label':name+'，'+label,title:label,onclick:()=>{
   const gap=parseFloat(getComputedStyle(shelf).columnGap);
   const step=shelf.firstElementChild.getBoundingClientRect().width+gap;
   const count=Math.max(1,Math.floor((shelf.clientWidth+gap+1)/step));
   shelf.scrollBy({left:direction*count*step,
    behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }},icon('chevron_right')));
 }
 const update=()=>{
  controls.hidden=shelf.scrollWidth<=shelf.clientWidth+1;
  controls.firstChild.disabled=shelf.scrollLeft<1;
  controls.lastChild.disabled=shelf.scrollLeft+shelf.clientWidth>=shelf.scrollWidth-1;
 };
 shelf.addEventListener('scroll',update,{passive:true});
 shelfObserver.observe(shelf);
 shelf.updatesControls=update;
 return el('section',{class:'section'},el('div',{class:'section-head'},el('h2',{},heading),controls),shelf);
}
const shelfObserver=new ResizeObserver(entries=>{
 for(const {target} of entries)target.updatesControls();
});

function empty(title,detail='',symbol='library_books'){return el('div',{class:'empty'},icon(symbol),el('h2',{},title),el('p',{},detail));}
function pageTitle(title,action){main.append(el('div',{class:'page-head'},el('h1',{},title),action));document.title=title+' · 智悲佛网';}
function replayable(record){return !!record?.completed&&!record.position;}
function playbackLabel(e) {
 const saved = progress.get(e.id);
 const duration = (current?.e.id === e.id && Number.isFinite(audio.duration) ? audio.duration : 0) || saved?.duration || e.duration;
 if (replayable(saved)) return !duration ? '已听完' : Math.max(1, Math.round(duration / 60)) + ' 分钟';
 if (!duration) return '播放';
 const position = current?.e.id===e.id && positionReady ? audio.currentTime : saved?.position;
 return position > 0 ? '剩 ' + timeText(Math.max(0, duration-position)) : Math.max(1, Math.round(duration/60))+' 分钟';
}
function updateCurrentEpisodeTime() {
 if (!current) return;
 const {e} = current;
 const row = main.querySelector(`[data-row="${e.id}"]`);
 const label = row?.querySelector('small span');
 if (!label) return;
 const text = (row.classList.contains('recent-row') ? e.title + ' · ' : '') + playbackLabel(e);
 if (label.textContent !== text) label.textContent = text;
}
const completionIcon = done => done ? 'lesson-unmark' : 'lesson-mark';
function openEpisodeShare(s,e){
 const dialog=$('#episode-share'),form=dialog.querySelector('form');
 const check=$('#share-start'),field=$('#share-time'),submit=form.querySelector('[type=submit]');
 const active=current?.s.id===s.id && current.e.id===e.id;
 const start=active?(positionReady?audio.currentTime:pendingPosition):0;
 const duration=e.duration || (active && Number.isFinite(audio.duration)?audio.duration:0);
 $('#share-title').textContent=s.title+' · '+e.title;
 check.checked=false;
 field.value=timeText(start).padStart(5,'0');
 function validate(){
  field.disabled=!check.checked;
  const second=check.checked?shareStartSeconds(field.value,duration):null;
  const invalid=check.checked && second===null;
  field.setAttribute('aria-invalid',String(invalid));
  if(invalid)field.setAttribute('aria-describedby','share-warning');
  else field.removeAttribute('aria-describedby');
  $('#share-warning').hidden=!invalid;
  submit.disabled=invalid;
  return second;
 }
 check.onchange=field.oninput=validate;
 $('#share-cancel').onclick=()=>dialog.close();
 form.onsubmit=event=>{
  event.preventDefault();
  const second=validate();
  if(submit.disabled)return;
  dialog.close();
  shareCourse(s,e,second);
 };
 validate();
 dialog.showModal();
}
async function shareCourse(s,e,second){
 const url=shareLink(location.href,s.id,e?.id,second);
 const title=[s.title,e?.title,second==null?null:timeText(second)].filter(Boolean).join(' · ');
 if(navigator.share){
  try{await navigator.share({title,url});return;}
  catch(error){if(error.name==='AbortError')return;}
 }
 try{await navigator.clipboard.writeText(url);notice('链接已复制');}
 catch{window.prompt('复制分享链接',url);}
}
function openAppSymbol(){
 const arrow=document.createElementNS('http://www.w3.org/2000/svg','svg');
 arrow.setAttribute('viewBox','0 0 16 16');
 arrow.setAttribute('aria-hidden','true');
 arrow.innerHTML='<path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" d="M3 13 13 3M4.5 3H13v8.5"/>';
 return arrow;
}
function shareSymbol(){
 const shape=document.createElementNS('http://www.w3.org/2000/svg','svg');
 shape.setAttribute('viewBox','0 0 24 24');
 shape.setAttribute('aria-hidden','true');
 shape.innerHTML='<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" d="M12 15V2M7 7l5-5 5 5M7 10H4v11h16V10h-3"/>';
 return shape;
}
function episodeActions(s,e){
 const done=!!progress.get(e.id)?.completed;
 const label=done?'标记为未听完':'标记为已听完';
 const trigger=el('button',{class:'episode-options','aria-label':e.title+'，更多操作','aria-expanded':false},icon('more_horiz'));
 function close(){trigger.popoverTargetElement.hidePopover();trigger.focus({preventScroll:true});}
 const mark=el('button',{class:'row-action','aria-label':label+' '+e.title,'aria-pressed':done,title:label,onclick:async()=>{
  const study=trigger.closest('.study-card')?.dataset.study;
  const scope=trigger.closest('.updates')?'.updates ':'';
  close();await markCompleted(s,e,!progress.get(e.id)?.completed);
  const target=study?'[data-study="'+CSS.escape(study)+'"]':scope+'[data-row="'+CSS.escape(e.id)+'"]';
  main.querySelector(target+' .episode-options')?.focus({preventScroll:true});
 }},icon(completionIcon(done)),label);
 const share=el('button',{onclick:()=>{close();openEpisodeShare(s,e);}},shareSymbol(),'分享本集');
 return rowOptions(trigger,e.title,mark,share);
}
function rowOptions(trigger,title,first,last){
 const menu=el('div',{class:'episode-menu',popover:'auto',role:'group','aria-label':title},first,last);
 function close(){menu.hidePopover();trigger.focus({preventScroll:true});}
 trigger.popoverTargetElement=menu;
 menu.addEventListener('toggle',()=>{
  const open=menu.matches(':popover-open');
  trigger.setAttribute('aria-expanded',open);
  if(!open)return;
  const b=trigger.getBoundingClientRect();
  menu.style.left=Math.max(0,b.right-menu.offsetWidth)+'px';
  menu.style.top=Math.max(0,b.bottom+menu.offsetHeight>innerHeight?b.top-menu.offsetHeight:b.bottom)+'px';
  first.focus({preventScroll:true});
 });
 menu.addEventListener('keydown',event=>{
  if(event.key==='Escape'){event.preventDefault();close();}
  if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();(event.key==='ArrowDown'?last:first).focus();}
 });
 return [trigger,menu];
}
// 打开时浏览器可能先把触发按钮滚入视口。等菜单按按钮定位后，再响应后续滚动。
window.addEventListener('scroll',()=>main.querySelector('.episode-options[aria-expanded=true] + .episode-menu:popover-open')?.hidePopover(),true);
function episodeRow(s,e,recent=false,unavailable=false){
 const time=el('small',{},recent?null:icon('refresh'),el('span',{},(recent?e.title+' · ':'')+playbackLabel(e)));
 const mainButton=el('button',{class:'episode-main','data-episode':e.id,onclick:()=>unavailable?notice(findSeries(s.id)?'这一集已下架':'这门课已下架'):play(s,e,recent?'single':'series')},icon('play_arrow_fill1'),recent?cover(s):null,el('span',{class:'episode-title'},el('strong',{},recent?s.title:e.title),time));
 let action;
 if(recent && !findSeries(s.id))action=null;
 else if(recent)action=el('a',{class:'row-action',href:route('series',s.id),'aria-label':'前往课程 '+s.title,title:'前往课程'},icon('arrow_circle_right'));
 else action=episodeActions(s,e);
 return el('li',{class:recent?'episode recent-row':'episode track','data-row':e.id},mainButton,action);
}
function savedCourseTitle(id){
 const favoriteTitle=favorites.get(id)?.title?.trim();
 if(favoriteTitle)return favoriteTitle;
 let latest;
 for(const entry of progress.values()){
  if(entry.seriesId===id && entry.seriesTitle?.trim() && (!latest || (entry.modified??0)>(latest.modified??0)))latest=entry;
 }
 return latest?.seriesTitle?.trim();
}
async function rememberFavoriteEpisodes(course,record,initialize=false){
 if(memoryOnly||!record||(!initialize&&!hasFavoriteUpdate(record,course)))return;
 const ids=course.episodes.map(e=>e.id);
 try{
  const seen=await acknowledgeFavorite(course.id,record.addedAt,ids,initialize);
  if(!seen)return;
  record.seenEpisodes=seen;
  if(!initialize)libraryChanged('favorites');
 }catch{notice('暂时无法保存收藏查看状态');}
}
async function initializeFavoriteUpdates(){
 if(!catalog||memoryOnly)return;
 const pending=[];
 for(const [id,record] of favorites){
  if(Array.isArray(record.seenEpisodes))continue;
  const course=findSeries(id);
  if(course)pending.push(rememberFavoriteEpisodes(course,record,true));
 }
 await Promise.all(pending);
}
async function toggleFavorite(id){
 const series=findSeries(id) ?? current?.s;
 const previous=favorites.get(id);
 const value = !previous && {title:series.title,coverPath:series.coverPath,addedAt:Date.now(),seenEpisodes:series.episodes.map(e=>e.id)};
 if(value) favorites.set(id,value);
 else favorites.delete(id);
 try{
  if(memoryOnly)throw Error();
  await saveFavorite(id,value);
  libraryChanged('favorites');
 }catch{
  if(!memoryOnly){
   if(previous)favorites.set(id,previous);
   else favorites.delete(id);
  }
  notice('浏览器暂时无法保存收藏');
 }
 navigator.storage?.persist?.().catch(()=>{});
 return render();
}
async function markCompleted(s,e,done){
 if (current?.e.id === e.id) {
  if (done) {
   audio.pause();
   pendingPosition = 0;
   audio.currentTime = 0;
  }
  lastSavedPosition = audio.currentTime;
 }
 progress.set(e.id,{...manualCompletion(progress.get(e.id),e.duration,done),updated:Date.now(),seriesTitle:s.title,episodeTitle:e.title,coverPath:s.coverPath,seriesId:s.id});
 persist(e.id,'finishReview');
 return render();
}
const toneCache=new Map();
function coverTone(image){
 const canvas=document.createElement('canvas');
 canvas.width=48;canvas.height=8;
 const ctx=canvas.getContext('2d');
 const w=image.naturalWidth,h=image.naturalHeight;
 ctx.drawImage(image,0,h*.75,w,h*.25,0,0,48,8);
 const bytes=ctx.getImageData(0,0,48,8).data;
 // 同色系聚合。忽略透明像素，弱化黑边、白字带来的偏色。
 const groups=new Map(),sum=[0,0,0];let total=0,best;
 for(let i=0;i<bytes.length;i+=4){
  if(bytes[i+3]<128)continue;
  const r=bytes[i],g=bytes[i+1],b=bytes[i+2];
  const hi=Math.max(r,g,b),lo=Math.min(r,g,b);
  const weight=(hi<20 || lo>225) ? 0.1 : 1;
  const key=(r>>5)*64+(g>>5)*8+(b>>5);
  const group=groups.get(key)??{rgb:[0,0,0],weight:0};
  groups.set(key,group);
  for(let k=0;k<3;k++){group.rgb[k]+=weight*bytes[i+k];sum[k]+=weight*bytes[i+k]}
  total+=weight;group.weight+=weight;
  if(!best||group.weight>best.weight)best=group;
 }
 if(!best)return null;
 const rgb=sum.map((v,i)=>0.9*best.rgb[i]/best.weight+0.1*v/total);
 // 留出亮度余量，让半透明的更新时间与播放胶囊内文字在浅色封面上也清楚。
 const peak=Math.max(...rgb);
 const scale=Math.min(0.84,52/Math.max(1,peak));
 return '#'+rgb.map(v=>Math.round(12+scale*v).toString(16).padStart(2,'0')).join('');
}
function setCardTone(card,image,path){
 if(!(image instanceof HTMLImageElement))return;
 const apply=async()=>{
  let tone=toneCache.get(path);
  if(!tone){
   try{
    await image.decode();
    tone=coverTone(image);
    if(!tone){
     // WebKit 在首次绘制前偶尔会读到全透明的采样。
     await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
     tone=coverTone(image);
    }
   }catch{return}
   if(!tone)return;
   toneCache.set(path,tone);
  }
  card.style.setProperty('--tone',tone);
 };
 if(toneCache.has(path)||image.naturalWidth)apply();
 else image.addEventListener('load',apply,{once:true});
}

let homePositions=new Map(),studyCourses=[];
function homePlay(s,e,resume=false){
 const b=el('button',{class:'home-play',type:'button',onclick:()=>play(s,e,'series')});
 b.item={s,e,resume};return b;
}
function homeState(){
 for(const b of main.querySelectorAll('.home-play')){
  const {s,e,resume}=b.item,active=e.id===current?.e.id && !failedSource&&!audio.error&&!audio.ended;
  const on=active&&!audio.paused,live=active&&startedPlaying&&positionReady;
  const saved=progress.get(e.id);
  const dur=live&&Number.isFinite(audio.duration)?audio.duration:e.duration;
  const pos=live?audio.currentTime:saved?.position||0;
  const indicator=on&&!waiting?wave.indicator(resume?'episode':'course'):null;
  const meter=(pos>0||on)&&dur>0;
  const label=saved?.completed&&!pos&&!on?'已听完':Math.max(1,Math.ceil((dur-pos)/60))+'分钟';
  const key=[label,meter,on,!!indicator].join('/');
  if(b.dataset.view!==key){
   b.dataset.view=key;b.setAttribute('aria-label',(on?'暂停':'播放')+s.title+' '+e.title+'，'+label);
   b.replaceChildren(el('span',{class:'home-pill'},indicator||icon(on?'pause_fill1':'play_arrow_fill1'),meter?el('progress',{max:1,'aria-hidden':'true'}):null,label));
  }
  if(meter)b.querySelector('progress').value=Math.max(0,Math.min(1,pos/dur));
 }
}
function homeUpdate(s){
 const when=updateTime(s.updatedAt),e=s.episodes.at(-1);
 const href=route('series',s.id);
 return el('article',{class:'update-card','data-row':e.id},
  el('a',{class:'update-art',href,'aria-label':'前往课程 '+s.title},cover(s)),
  el('div',{class:'update-info'},
   el('a',{href},el('span',{class:'update-heading'},el('strong',{title:s.title},s.title),
    when?el('time',{datetime:new Date(s.updatedAt*1000).toISOString()},when):null),
    el('small',{},e.title)),
   el('div',{class:'update-actions'},homePlay(s,e),...episodeActions(s,e))));
}
function homeResume({course:s,episode:e,count}){
 const link=el('a',{class:'study-art',href:route('series',s.id)},cover(s),
  el('div',{class:'study-info'},el('span',{},'已听完 '+count+'/'+s.episodes.length),el('strong',{},s.title),el('span',{},e.title)));
 return el('article',{class:'study-card','data-study':s.id,'data-row':e.id},link,
  el('div',{class:'home-actions'},homePlay(s,e,true),...episodeActions(s,e)));

}

function currentPlan(s,history){
  const id=s.id;
  const active=current?.s.id===id&&!audio.ended&&!replayable(progress.get(current.e.id))?current.e.id:null;
  const plan=coursePlan(s.episodes,progress,history,active);
  return plan;
}
function courseButton(s,history,pick=false,plan=currentPlan(s,history())){
 const id=s.id;
 const display=title=>pick?title.replace('收听','播放'):title;
 const title=display(plan.title);
 const button=el('button',{class:'course-play','data-course':id,'data-title':title,onclick:()=>{
   const plan=currentPlan(s,history());
   if(!plan.episode)return;
   if(current?.s.id===id&&!audio.ended&&!failedSource&&!audio.error&&
      (!audio.paused||current.e.id===plan.episode.id&&!replayable(progress.get(plan.episode.id)))){
    context='series';toggle();return;
   }
   startEpisode(s,plan.episode,'series');
 }},icon('play_arrow_fill1'),title);
 button.disabled=!plan.episode;
 if(pick){
  button.dataset.name=s.title;
  button.setAttribute('aria-label',title+' '+s.title);
  button.idleTitle=()=>display(currentPlan(s,history()).title);
 }
 return button;
}
function popularCard(course){
 const title=course.title;
 const category=catalog.categories.find(c=>c.id===course.categoryId)?.name;
 const link=el('a',{class:'pick-link',href:route('series',course.id)},cover(course),
  el('span',{class:'pick-caption'},category?el('small',{},category):null,el('strong',{},title)));
 const trigger=el('button',{class:'episode-options','aria-label':title+'，更多操作','aria-expanded':false},icon('more_horiz'));
 const close=()=>{trigger.popoverTargetElement.hidePopover();trigger.focus({preventScroll:true});};
 const saved=favorites.has(course.id);
 const favorite=el('button',{onclick:async()=>{
  close();
  await toggleFavorite(course.id);
  const shelf=main.querySelector('.picks');
  if(!shelf)return;
  shelf.querySelector('[data-pick="'+CSS.escape(course.id)+'"] .episode-options')?.focus({preventScroll:true});
 }},icon(saved?'bookmark_fill1':'bookmark'),saved?'取消收藏':'收藏');
 const share=el('button',{onclick:()=>{close();shareCourse(course);}},shareSymbol(),'分享');
 const playButton=courseButton(course,()=>homePositions.get(course.id),true);
 const actions=el('div',{class:'pick-actions'},playButton,...rowOptions(trigger,title,favorite,share));
 const card=el('article',{class:'pick-card','data-pick':course.id},link,actions);
 setCardTone(card,link.querySelector('img'),course.coverPath);
 return card;
}


function studySection(){
 const active=current&&!audio.ended&&!replayable(progress.get(current.e.id))?current.e.id:null;
 const rows=studyList(studyCourses,progress,homePositions,active);
 const layout=rows.length===1?' single':'';
 return section('继续播放',rows.map(homeResume),'studies'+layout);
}
function refreshStudies(s){
 if(document.body.dataset.page!=='home')return;
 studyCourses=[s,...studyCourses.filter(course=>course.id!==s.id)];
 const old=main.querySelector('.studies');
 const next=studySection();
 if(old){
  const focus=document.activeElement.closest('.study-card')?.dataset.study;
  const left=old.scrollLeft;
  shelfObserver.unobserve(old);
  releaseCovers(old);
  if(!next){old.closest('section').remove();return;}
  old.closest('section').replaceWith(next);
  next.querySelector('.studies').scrollLeft=left;
  if(focus)next.querySelector('[data-study="'+CSS.escape(focus)+'"] .home-play')?.focus({preventScroll:true});
 }else if(next){
  appNoticeRegion.after(next);
 }
}
function releaseCovers(root){
 for(const image of root.querySelectorAll('img[data-cover-path]')){
  coverObserver.unobserve(image);
  coverVisibility.unobserve(image);
 }
}
function sidebarSection(type){
 if(type==='category')return 'categories';
 if(type!=='series')return type;
 // 同一门课可以从不同栏目进入。来源随当前历史条目保存，不写进分享链接。
 if(history.state?.seriesSection)return history.state.seriesSection;
 const section=$('#sidebar [data-nav][aria-current="page"]')?.dataset.nav??'home';
 history.replaceState({...history.state,seriesSection:section},'');
 return section;
}

let renderVersion=0;
async function render(){
 const [type,id]=getRoute();
 const course=type==='series'?findSeries(id):null;
 const appLink=course?nativeCourseLink(id,location.href,navigator.userAgent):nativeAppLink(location.href,navigator.userAgent);
 const sidebarApp=$('.sidebar-open-app');
 sidebarApp.hidden=!appLink;
 if(appLink)sidebarApp.href=appLink;
 else sidebarApp.removeAttribute('href');
 if(!catalog)return;
 const revision=++renderVersion;
 const activeSection=sidebarSection(type);
 const home=type==='home'?homeSelection(catalog):null;
 let entries,savedPosition,loadedHome;
 // 只载入当前页面需要的记录，主页无需读取整个收听历史。
 if(!memoryOnly && ['home','series','recent','favorites'].includes(type)){
  try{
   let rows=[];
   if(home){
    loadedHome=await homeHistory(catalog,home);
    if(revision!==renderVersion)return;
    homePositions=loadedHome.positions;
    studyCourses=loadedHome.courses;
    rows=loadedHome.records.values();
   }else if(type==='recent'){
    rows=await recentProgress();
    entries=rows.map(row=>[row.episodeId,row]);
   }else if(type==='series'){
    savedPosition=await loadSeriesPosition(id);
    rows=course?await episodeProgress(course.episodes.map(e=>e.id)):await seriesHistory(id);
   }else{
    const missing=[...favorites].filter(([key,f])=>!f.title&&!findSeries(key));
    rows=(await Promise.all(missing.map(([key])=>seriesHistory(key)))).flat();
   }
   if(revision!==renderVersion)return;
   for(const row of rows)progress.set(row.episodeId,row);
  }catch{
   if(revision!==renderVersion)return;
   notice('暂时无法读取本地收听记录');
  }
 }
 if(home&&!loadedHome){
  studyCourses=studyCandidates(catalog.series,recentEntries(progress).map(([episodeId,p])=>({...p,episodeId})));
 }
 const scrolls=new Map();
 if(home&&document.body.dataset.page==='home'){
  for(const shelf of main.querySelectorAll('.shelf'))scrolls.set(shelf.previousElementSibling.querySelector('h2').textContent,shelf.scrollLeft);
 }
 shelfObserver.disconnect();
 releaseCovers(main);
 const opened=main.querySelector('.episode-menu:popover-open')?.closest('[data-row]')?.dataset.row;
 main.replaceChildren();
 document.body.dataset.page=type;
 for(const a of document.querySelectorAll('[data-nav]')){if(a.dataset.nav===activeSection)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
 if(type==='home'){
  pageTitle('主页');
  updateCatalogWarning();
  main.append(appNoticeRegion);
  const ongoing=home.updates.map(homeUpdate);
  const picks=home.picks.map(popularCard);
  main.append(...[studySection(),section('新课程',ongoing,'featured updates'),section('本周热门',picks,'picks')].filter(Boolean));
  const tiles=[];
  for(const c of catalog.categories){
   const list=catalog.series.filter(s=>s.categoryId===c.id&&s.episodes.length).slice(0,10);
   if(!list.length)continue;
   main.append(section(c.name,list.map(s=>card(s,'')),'',route('category',c.id)));
   tiles.push(categoryTile(c));
  }
  if(tiles.length)main.append(section('浏览分类',tiles,'browse'));
  for(const shelf of main.querySelectorAll('.shelf')){
   const left=scrolls.get(shelf.previousElementSibling.querySelector('h2').textContent);
   if(left)shelf.scrollLeft=left;
  }
 }else if(type==='categories'){
  pageTitle('分类');const order=catalog.categoryOrder;const cats=[...catalog.categories].sort((a,b)=>(order.includes(a.id)?order.indexOf(a.id):999)-(order.includes(b.id)?order.indexOf(b.id):999));
  main.append(el('div',{class:'categories'},cats.map(categoryTile)));
 }else if(type==='category'){
  const c=catalog.categories.find(c=>c.id===id);main.append(el('a',{class:'crumb',href:'#categories'},icon('arrow_back'),'分类'));pageTitle(c?.name??'分类');const list=catalog.series.filter(s=>s.categoryId===id);main.append(list.length?el('div',{class:'grid'},list.map(s=>card(s,courseStatus(s)))):empty('暂无课程'));
 }else if(type==='series'){
  const s=course;
  if(!s){
   const title=savedCourseTitle(id);
   const state=empty(title || '这门课已下架',title?'已下架':'','menu_book');
   if(favorites.has(id))state.append(el('button',{onclick:()=>toggleFavorite(id)},'取消收藏'));
   main.append(state);document.title=(title || '这门课已下架')+' · 智悲佛网';return;
  }
  const c=catalog.categories.find(c=>c.id===s.categoryId);
  const isFavorite=favorites.has(id);
  if(!document.hidden)rememberFavoriteEpisodes(s,favorites.get(id));
  const info=el('div',{class:'series-info'},el('h1',{},s.title),
   el('p',{class:'album-meta'},el('a',{href:route('category',s.categoryId)},c?.name),
    (s.episodes.length?' · 共 '+s.episodes.length+' 节课':'')+' · '+courseStatus(s)));
  if(s.description)info.append(el('details',{class:'introduction'},el('summary',{},'课程简介'),el('p',{class:'description'},s.description)));
  const plan=currentPlan(s,savedPosition);
  const tools=el('div',{class:'course-tools',role:'group','aria-label':'课程操作'},
   el('button',{'aria-label':'排序','aria-pressed':reverse,title:reverse?'从旧到新排序':'从新到旧排序',onclick:()=>{reverse=!reverse;render();}},icon('swap_vert')),
   el('button',{'aria-label':'分享课程 '+s.title,title:'分享课程',onclick:()=>shareCourse(s)},shareSymbol()));
  const primary=courseButton(s,()=>savedPosition,false,plan);
  const favorite=el('button',{'aria-pressed':isFavorite,'aria-label':isFavorite?'取消收藏':'收藏',onclick:()=>toggleFavorite(id)},icon(isFavorite?'bookmark_fill1':'bookmark'));
  const toolbar=el('div',{class:'course-toolbar'},
   appLink&&el('a',{class:'course-open-app',href:appLink},'在 App 中打开',openAppSymbol()),tools);
  info.append(el('div',{class:'course-primary'},primary,favorite));
  const target=sharedTarget(location.hash,s);
  if(target){
   const {episode,second}=target;
   const label=second==null?'播放 '+episode.title:episode.title+' · 从 '+timeText(second)+' 播放';
   info.append(el('div',{class:'actions'},el('button',{class:'filled',onclick:()=>startEpisode(s,episode,'series',second)},icon('play_arrow_fill1'),el('span',{class:'shared-title'},label))));
  }else if(target===false)info.append(el('p',{role:'status'},'分享的单集或时间点不可用，请从列表中选择。'));
  main.append(toolbar,el('section',{class:'series-heading'},cover(s,'eager'),info),
   el('div',{class:'section-head track-head'},el('h2',{},'全部课程'),plan.count?el('span',{class:'course-count'},'已听完 '+plan.count+'/'+s.episodes.length):null),
   el('ul',{class:'episode-list'},(reverse?[...s.episodes].reverse():s.episodes).map(e=>episodeRow(s,e))));
  const related=relatedCourses(catalog.series,s);
  if(c&&related.length)main.append(section(`更多来自“${c.name}”的内容`,related.map(item=>card(item,'')),'related'));
  document.title=s.title+' · 智悲佛网';
 }else if(type==='recent'){
  entries??=recentEntries(progress);
  const episodes=recentEpisodes(entries);
  pageTitle('最近播放',entries.length?el('button',{class:'danger',onclick:clearRecent},icon('delete'),' 清空'):null);
  main.append(entries.length?el('p',{class:'muted'},`${entries.length} 条记录`):empty('暂无收听记录','','history'));
  main.append(el('ul',{class:'episode-list'},entries.map(([id,p])=>{
   const episode=episodes.get(id);
   if(episode)return episodeRow(episode.s,episode.e,true);
   const series=findSeries(p.seriesId) ?? {id:p.seriesId,title:p.seriesTitle || id,coverPath:p.coverPath};
   return episodeRow(series,{id,title:p.episodeTitle || id,duration:p.duration},true,true);
  } )));
 }else if(type==='favorites'){
  pageTitle('收藏');
  const cards=[...favorites].sort((a,b)=>(b[1].addedAt??0)-(a[1].addedAt??0)).map(([id,record])=>{
   const series=findSeries(id);
   if(series){
    const status=courseStatus(series);
    return card(series,hasFavoriteUpdate(record,series)
     ?[el('span',{class:'favorite-update',role:'img','aria-label':'有更新'}),status]:status);
   }
   const title=savedCourseTitle(id) || '已下架的课程';
   return el('div',{class:'unavailable'},card({id,title,coverPath:record.coverPath},'已下架'),
    el('button',{onclick:()=>toggleFavorite(id),'aria-label':'取消收藏 '+title},'取消收藏'));
  });
  if(cards.length)main.append(el('p',{class:'muted'},cards.length+' 门课'));
  main.append(cards.length?el('div',{class:'grid'},cards):empty('暂无收藏','','bookmark'));
 }else if(type==='search'){
  pageTitle('搜索');
  // 兼容旧的 #search/关键词 链接，新搜索不把词写进地址栏。
  const query=limitSearchText(id || history.state?.searchQuery || '');
  function submit(value){
   const term=limitSearchText(value.trim());
   if(!normalizeQuery(term))return;
   saveSearch(term);
   history.replaceState({searchQuery:term},'',route('search'));
   render();
   main.focus({preventScroll:true});
  }
  const input=el('input',{type:'search',autocomplete:'off',placeholder:'课程名','aria-label':'课程名',value:query});
  input.addEventListener('input',event=>{
   if(event.isComposing)return;
   const limited=limitSearchText(input.value);
   if(input.value!==limited)input.value=limited;
   if(query && !input.value){
    history.replaceState(null,'',route('search'));
    render();
    main.querySelector('input[type="search"]').focus();
   }
  });
  main.append(el('form',{class:'search-form',role:'search',onsubmit:event=>{
   event.preventDefault();submit(input.value);
  }},input,el('button',{class:'filled',type:'submit'},'搜索')));
  if(query){const [results,matched]=searchCourses(catalog.series,query);if(results.length && matched!==normalizeQuery(query))main.append(el('p',{class:'muted'},`已显示“${matched}”的结果`));main.append(results.length?el('div',{class:'grid'},results.map(s=>{
   const link=card(s,courseStatus(s));
   link.addEventListener('click',()=>saveSearch(query));
   return link;
  })):empty('未找到相关内容','','search'));}
  else renderSearchHistory(submit);
 }else if(type==='about')renderAbout();
 else{location.hash='#home';return;}
 if(opened&&type==='series')main.querySelector('[data-row="'+CSS.escape(opened)+'"] .episode-menu')?.showPopover();
 syncPlaybackUI();
}
function categoryTile(c){
 const link=el('a',{class:'category',href:route('category',c.id)},
  icon(icons[categoryIcon(c)]?.material||'menu_book'),el('span',{},c.name));
 link.style.backgroundColor=categoryColor(c);
 return link;
}
function categoryHash(id, salt=0){
 let value=0x811c9dc5 ^ salt;
 for(let i=0;i<id.length;i++)value=Math.imul(value^id.charCodeAt(i),0x01000193);
 return value>>>0;
}
const randomCategoryIcons=['school-outline','shield-checkmark-outline','planet-outline','infinite-outline','bulb-outline','flower-outline','book-outline','leaf-outline','accessibility-outline','flame-outline','library-outline','chatbubble-ellipses-outline','sunny-outline','moon-outline','star-outline','heart-outline','cloudy-outline','water-outline'];
function categoryIcon(c){return c.icon==='random'?randomCategoryIcons[categoryHash(c.id,0x5a)%randomCategoryIcons.length]:c.icon;}
function categoryColor(c){const names=['orange','blue','purple','pink','teal','olive','green','brown','red','amber','magenta','indigo','slate','forest','cocoa','cyan','wine','charcoal'];const values=[...palette.colors,...palette.categoryExtraColors];return values[names.indexOf(c.color)]??palette.colors[categoryHash(c.id)%palette.colors.length];}
let clearingCache=false, cacheResult='';
async function clearCache(){
 if(clearingCache)return;
 clearingCache=true;
 toneCache.clear();
 updateSettingsFeedback();
 try{
  if(window.caches){
   const scope=new URL('./',location.href).href;
   await Promise.all(['zbfw-icons:', 'zbfw-covers:'].map(prefix=>caches.delete(prefix + scope)));
   navigator.serviceWorker?.controller?.postMessage('clear-cover-availability');
  }
  cacheResult='已清除';
 }catch{cacheResult='清除失败';}
 finally{clearingCache=false;updateSettingsFeedback();}
}
function balanceOption(){
 const input=el('input',{type:'checkbox',role:'switch',id:'audio-balance'});
 if('switch' in input)input.switch=true;
 input.checked=balanceAudio;
 input.disabled=!window.AudioContext;
 input.addEventListener('change',()=>{
  balanceAudio=input.checked;
  write('audio.balance',balanceAudio);
  wave.configure(balanceAudio);
 });
 return el('label',{class:'setting-row'},icon('music_note'),'音量均衡',input);
}
function renderAbout(){
 pageTitle('关于');const settings=el('div',{class:'settings'});
 const group=(name,rows)=>el('section',{class:'setting-group'},el('h2',{},name),rows);
 settings.append(group('设置',[
  balanceOption(),
  el('button',{class:'setting-row',onclick:exportStudy},icon('arrow_downward'),'备份数据'),
  el('button',{class:'setting-row',onclick:importStudy},icon('arrow_upward'),'恢复数据'),
  el('button',{id:'clear-cache',class:'setting-row',onclick:clearCache},icon('delete'),'清除缓存',
    el('span',{class:'muted','aria-live':'polite'},clearingCache?'正在清除…':cacheResult)),
  el('button',{id:'check-route',class:'setting-row',onclick:checkRoute},icon('refresh'),'刷新网络线路',
    el('span',{class:'muted','aria-live':'polite'},checkingRoute?'正在检测…':aboutRouteResult)),
 ]),group('关于',[
  el('a',{class:'setting-row',href:'mailto:hello@zhibeifw.com'},icon('chat'),'联系',el('span',{class:'muted'},'hello@zhibeifw.com')),
  el('a',{class:'setting-row',href:'https://zhibeifw.com/privacy',target:'_blank',rel:'noopener'},icon('verified_user'),'隐私政策'),
  el('a',{class:'setting-row',href:'https://github.com/zhibeifw',target:'_blank',rel:'noopener'},icon('public'),'源代码'),
 ]),el('div',{class:'signature'},'智悲佛网',el('br'),'网页版 '+version));
 main.append(settings);
 updateSettingsFeedback();
}
function renderSearchHistory(submit){
 const terms=searchHistory();
 if(!terms.length){main.append(empty('输入课程名搜索','','search'));return;}
 function confirmClear(){
  const dialog=$('#confirm');
  $('#confirm-title').textContent='清空搜索历史？';
  $('#confirm-text').textContent='将移除此浏览器中本站的全部搜索记录。';
  dialog.returnValue='cancel';
  dialog.showModal();
  dialog.addEventListener('close',()=>{
   if(dialog.returnValue!=='ok')return;
   if(!clearSearchHistory()){notice('暂时无法清空搜索历史');return;}
   render();
   main.querySelector('input[type="search"]')?.focus();
  },{once:true});
 }
 main.append(el('section',{class:'search-history','aria-label':'搜索历史'},
  el('div',{class:'history-heading'},el('h2',{},'搜索历史'),
   el('button',{class:'danger',onclick:confirmClear,'aria-label':'清空搜索历史',title:'清空搜索历史'},icon('delete'))),
  el('div',{class:'history-terms'},terms.map(term=>el('button',{class:'term',onclick:()=>submit(term)},term)))));
}
function clearRecent(){
 const d=$('#confirm');
 $('#confirm-title').textContent='清空最近列表？';
 $('#confirm-text').textContent='列表中的记录会被移除。各课程的收听进度、已听完标记不受影响。';
 d.returnValue='cancel';
 d.showModal();
 d.addEventListener('close',async()=>{
  if(d.returnValue!=='ok')return;
  try{
   const at=Date.now();
   if(!memoryOnly)await hideRecent(at);
   for(const p of progress.values())if(!p.hidden){p.hidden=true;p.visibilityAt=at;}
   if(!memoryOnly)libraryChanged('clear');
   render();
  }catch{notice('暂时无法清空最近播放');}
 },{once:true});
}
function updateSettingsFeedback(){
 const routeButton=$('#check-route'),cacheButton=$('#clear-cache');
 if(routeButton){
  routeButton.setAttribute('aria-disabled',String(checkingRoute));
  routeButton.querySelector('span').textContent=checkingRoute?'正在检测…':catalog?aboutRouteResult:initialRouteResult;
 }
 if(cacheButton){
  cacheButton.setAttribute('aria-disabled',String(clearingCache));
  cacheButton.querySelector('span').textContent=clearingCache?'正在清除…':cacheResult;
 }
 const retry=$('#initial-retry');
 if(retry)retry.disabled=checkingRoute;
}
async function checkRoute(){
 if(checkingRoute)return;
 const initial=!catalog;
 checkingRoute=true;
 updateSettingsFeedback();
 try{
  const result=await refresh(true,true);
  if(initial)initialRouteResult=result;else aboutRouteResult=result;
 }finally{
  checkingRoute=false;
  updateSettingsFeedback();
 }
}
function renderInitialFailure(){
 main.replaceChildren(empty('暂时无法连接'),el('button',{id:'initial-retry',class:'filled',onclick:()=>refresh(true)},'重试'),
  el('button',{id:'check-route',onclick:checkRoute},'刷新网络线路 ',el('span',{'aria-live':'polite'})));
 updateSettingsFeedback();
}
function updateCatalogWarning(){
 if(getRoute()[0]!=='home')return;
 const warning=main.querySelector('#catalog-warning');
 if(!stale || !navigator.onLine){warning?.remove();return;}
 if(!warning)main.querySelector('.page-head')?.after(el('p',{id:'catalog-warning',class:'muted'},
  '无法更新，显示的是上一次更新的内容',el('button',{onclick:()=>refresh(true)},'重试')));
}
async function refresh(force=false,reroute=false){
 try{
  if(!reroute)refreshHomeNotice();
  const result=await loadCatalog(force,reroute,attempt=>{
   main.replaceChildren(el('div',{class:'empty','aria-live':'polite'},
    el('progress',{'aria-label':'加载中…'}),el('h2',{},'正在准备内容…'),el('p',{},'第一次使用需要联网，请稍候'),
    attempt>1?el('p',{},'正在重新连接（第 '+attempt+' 次）'):null));
  });
  if(reroute && result.routeResult!=='暂时无法连接')refreshHomeNotice();
  if(catalog!==result.catalog){
   const enteringApp=!catalog && result.catalog;
   catalog=result.catalog;stale=result.stale;
   await initializeFavoriteUpdates();
   if(enteringApp || getRoute()[0]!=='about')render();
  }else if(stale!==result.stale){
   stale=result.stale;
   updateCatalogWarning();
  }
  return result.routeResult;
 }catch(error){
  if(!catalog)renderInitialFailure();
  return '暂时无法连接';
 }
}
function save(){
 if(!current || !startedPlaying || !positionReady || audio.error || !Number.isFinite(audio.currentTime)) return;
 if(lastSavedPosition===audio.currentTime) return;
 lastSavedPosition=audio.currentTime;
 const {e} = current;
 const old = progress.get(e.id);
 const duration = Number.isFinite(audio.duration) ? audio.duration : old?.duration || e.duration;
 const record = playbackProgress(old, audio.currentTime, duration, Date.now());
 record.updated=record.modified;
 progress.set(e.id,record);
 persist(e.id,current.reviewing&&completed(audio.currentTime,duration)?'finishReview':undefined);
 saveTime=record.modified;
 if(replayable(old)!==replayable(record)){
  syncPlaybackUI();
  if(['home','series'].includes(getRoute()[0]))render();
 }
}
function play(s,e,ctx='series'){
 if(!e)return;
 if(current?.e.id===e.id){context=ctx;toggle();return;}
 startEpisode(s,e,ctx);
}
let playbackRequest=0;
async function startEpisode(s,e,ctx,start=null){
 const request=++playbackRequest;
 let origin;
 try{
  const route=ensureOrigin();
  origin=typeof route==='string'?route:await route;
 }catch{
  if(request===playbackRequest)notice('暂时无法连接');
  return;
 }
 if(request!==playbackRequest)return;
 stopStallWatch();
 if(playbackDialog.open)playbackDialog.close();
 failedSource=false;
 save();audio.pause();current={s,e};context=ctx;positionReady=false;waiting=true;lastSavedPosition=undefined;
 const saved=progress.get(e.id);pendingPosition=start??(saved?.position||0);
 startedPlaying=false;
 revealOnPlay=true;
 audio.defaultPlaybackRate=Number(speedInput.value);
 audio.src=mediaURL(origin,e.audioPath);
 $('#player').hidden=false;$('#toggle').disabled=false;$('#now-title').textContent=s.title;$('#now-episode').textContent=e.title;setCoverImage($('#now-cover'),s.coverPath);$('#now-link').href=route('series',s.id);
 updateMediaSession();startAudio();syncPlaybackUI();navigator.storage?.persist?.().catch(()=>{});
}
let stallWatch, failedSource=false;
const playbackDialog = $('#playback-error');
function stopStallWatch(){
 if(!stallWatch)return;
 clearTimeout(stallWatch.probe);
 clearTimeout(stallWatch.deadline);
 stallWatch.controller.abort();
 stallWatch=null;
}
async function audioRemoved(url,signal){
 try{
  const response=await fetch(url,{method:'HEAD',credentials:'omit',cache:'no-store',
   signal:AbortSignal.any([signal,AbortSignal.timeout(5000)])});
  return response.status===404 || response.status===410;
 }catch{return false;}
}
function showPlaybackFailure(removed){
 if(failedSource || !current)return;
 failedSource=true;
 stopStallWatch();
 audio.pause();
 waiting=false;
 syncPlaybackUI();
 $('#playback-message').textContent=removed?'这一集已下架':'网络异常，请检查网络后重试';
 $('#playback-retry').hidden=removed;
 $('#playback-close').textContent=removed?'好':'关闭';
 if(!playbackDialog.open)playbackDialog.showModal();
}
function watchStall(){
 if(stallWatch || failedSource || !current || audio.paused)return;
 const watch={controller:new AbortController()};
 const url=audio.currentSrc || audio.src;
 stallWatch=watch;
 watch.probe=setTimeout(async()=>{
  if(await audioRemoved(url,watch.controller.signal) && stallWatch===watch)showPlaybackFailure(true);
 },5000);
 watch.deadline=setTimeout(()=>{if(stallWatch===watch)showPlaybackFailure(false);},30000);
}
async function mediaError(){
 if(!current || !audio.error || failedSource)return;
 const request=playbackRequest;
 const removed=await audioRemoved(audio.currentSrc || audio.src,AbortSignal.timeout(5000));
 if(request===playbackRequest && audio.error)showPlaybackFailure(removed);
}
$('#playback-retry').onclick=()=>{
 playbackDialog.close();
 if(current)startEpisode(current.s,current.e,context,startedPlaying?null:pendingPosition);
};
function startAudio(){
 wave.start();
 const request=playbackRequest;
 audio.play().catch(error=>{
  if(request!==playbackRequest || error.name==='AbortError' || audio.error)return;
  if(error.name==='NotAllowedError'){
   waiting=false;
   notice('请点播放按钮开始收听');
   syncPlaybackUI();
  }else showPlaybackFailure(false);
 });
}
function toggle(){
 playbackRequest++;
 if(!current)return;
 const record=progress.get(current.e.id);
 if(failedSource || audio.error || audio.ended || (audio.paused && replayable(record))){
  startEpisode(current.s,current.e,context,!startedPlaying && (failedSource || audio.error)?pendingPosition:null);
 }else if(!audio.paused){
  audio.pause();
 }else{
  revealOnPlay=true;
  waiting=audio.readyState<3;
  startAudio();
 }
 syncPlaybackUI();
}
function syncPlaybackUI(){const on=!!current&&!audio.paused&&!audio.ended&&!audio.error;
 updateCurrentEpisodeTime();
 const rowWave=on && !waiting ? wave.indicator('episode') : null;
 let waveButton;
 for (const btn of document.querySelectorAll('[data-episode]')) {
  const id = btn.dataset.episode, row = btn.closest('.episode');
  const recent = row.classList.contains('recent-row');
  const playing = id === current?.e.id && on;
  const replay = replayable(progress.get(id));
  row.classList.toggle('completed', replay);
  row.classList.toggle('active', id === current?.e.id);
  if(playing && !recent && rowWave)waveButton=btn;
  else btn.firstChild.replaceWith(playing && waiting ? el('span',{class:'loading','aria-label':'加载中'}) : icon(playing ? 'pause_fill1' : recent && replay ? 'refresh' : 'play_arrow_fill1'));
  btn.setAttribute('aria-label', (playing ? '暂停 ' : replay ? '重新播放 ' : '播放 ') + [btn.querySelector('strong')?.textContent,btn.querySelector('small')?.textContent].join('，'));
 }
 // 先恢复上一集的图标，再把声波移到当前集，避免倒序切集时移走标题。
 if(waveButton && waveButton.firstChild!==rowWave)waveButton.firstChild.replaceWith(rowWave);
 if(current){
  const done=!!progress.get(current.e.id)?.completed;
  const label=done?'标记为未听完':'标记为已听完';
  for(const action of main.querySelectorAll(`[data-row="${CSS.escape(current.e.id)}"] button.row-action`)){
   action.setAttribute('aria-pressed',String(done));
   action.setAttribute('aria-label',label+' '+current.e.title);
   action.title=label;
   action.replaceChildren(icon(completionIcon(done)),label);
  }
  $('#player-mark').replaceChildren(icon(completionIcon(done)),label);
  const favorite=favorites.has(current.s.id);
  $('#player-favorite').replaceChildren(icon(favorite?'bookmark_fill1':'bookmark'),favorite?'取消收藏':'收藏这门课');
  $('#player-series').href=route('series',current.s.id);
 }
 $('#toggle').setAttribute('aria-label',on?'暂停':'播放');if(on&&waiting)$('#toggle').replaceChildren(el('span',{class:'loading','aria-label':'加载中'}));else setIcon($('#toggle'),on?'pause_fill1':'play_arrow_fill1');
 if('mediaSession'in navigator)navigator.mediaSession.playbackState=on?'playing':'paused';updateSeek();
}
function canSeek(){
 return positionReady && audio.readyState>=HTMLMediaElement.HAVE_CURRENT_DATA && !audio.seeking &&
  Number.isFinite(audio.currentTime) && Number.isFinite(audio.duration) && audio.duration>0;
}
function showSeekPosition(position, duration) {
 const elapsed = timeText(position);
 $('#elapsed').textContent = elapsed;
 $('#remaining').textContent = '−' + timeText(Math.max(0, duration - position));
 const percent = duration > 0 ? Math.min(100, Math.max(0, position / duration * 100)) : 0;
 seekInput.style.setProperty('--seek-progress', percent + '%');
 seekInput.setAttribute('aria-valuetext', '已播放 '+elapsed+'，剩余 '+timeText(duration-position));
}
// 进度直接跟随播放栏的媒体时钟，拖动或切集时不重建按钮、不抢焦点。
function updateCourseProgress(position,duration){
 for(const button of main.querySelectorAll('.course-play')){
  if(button.dataset.course===current?.s.id||button.classList.contains('is-progress')||button.firstChild.matches('.loading'))syncCourseButton(button,position,duration);
 }
}
function syncCourseButton(button,position,duration){
 const loading=current?.s.id===button.dataset.course&&waiting&&!audio.paused&&!audio.ended&&!audio.error&&!failedSource;
 const spinning=button.firstChild.matches('.loading');
 if(loading){
  // 首次加载还没有时长。再次缓冲时只替换声波，保留已有进度。
  if(!spinning){
   button.firstChild.replaceWith(el('span',{class:'loading','aria-hidden':'true'}));
   button.setAttribute('aria-label','正在加载，点按暂停'+(button.dataset.name?' '+button.dataset.name:''));
  }
  return;
 }
 const live=current?.s.id===button.dataset.course&&startedPlaying&&positionReady&&!audio.ended&&
  !audio.error&&!failedSource&&Number.isFinite(position)&&Number.isFinite(duration)&&duration>0&&
  (!audio.paused||!replayable(progress.get(current.e.id)));
 if(!live){
  if(spinning||button.classList.contains('is-progress')){
   button.classList.remove('is-progress');
   if(button.idleTitle){
    button.dataset.title=button.idleTitle();
    button.setAttribute('aria-label',button.dataset.title+' '+button.dataset.name);
   }else button.removeAttribute('aria-label');
   button.replaceChildren(icon('play_arrow_fill1'),button.dataset.title);
  }
  return;
 }
 if(!button.classList.contains('is-progress')){
  button.classList.add('is-progress');
  button.replaceChildren(icon('play_arrow_fill1'),el('progress',{max:1,'aria-hidden':'true'}),el('span'));
 }
 const minutes=Math.max(1,Math.ceil((duration-position)/60))+'分钟';
 const label=(audio.paused?'继续收听':'暂停')+(button.dataset.name?' '+button.dataset.name:'')+'，剩余'+minutes;
 const indicator=!audio.paused && !waiting ? wave.indicator(button.dataset.name?'pick':'course') : null;
 if(button.getAttribute('aria-label')!==label || button.firstChild.matches('.course-wave')!==!!indicator){
  button.setAttribute('aria-label',label);
  if(button.firstChild!==indicator)button.firstChild.replaceWith(indicator || icon(audio.paused?'play_arrow_fill1':'pause_fill1'));
  button.lastChild.textContent=minutes;
 }
 button.querySelector('progress').value=Math.min(1,Math.max(0,position/duration));
}
function updateSeek(){
 homeState();
 if(!current)return;
 const duration=Number.isFinite(audio.duration)?audio.duration:progress.get(current.e.id)?.duration||0;
 const position=positionReady && Number.isFinite(audio.currentTime)?audio.currentTime:pendingPosition;
 updateCourseProgress(position,duration);
 seekInput.max=String(duration||1);
 if(!scrubbing)seekInput.value=String(position);
 showSeekPosition(scrubbing?seekInput.valueAsNumber:position,duration);
 const disabled=!canSeek();
 seekInput.disabled=disabled;$('#forward').disabled=disabled;$('#backward').disabled=disabled;
 updateSeekHighlight();
 if('mediaSession'in navigator&&navigator.mediaSession.setPositionState&&Number.isFinite(audio.duration)&&audio.duration>0){try{navigator.mediaSession.setPositionState({duration:audio.duration,position:Math.min(audio.currentTime,audio.duration),playbackRate:audio.playbackRate});}catch{}}
}
function seek(position){if(!canSeek()||!Number.isFinite(position))return;audio.currentTime=Math.max(0,Math.min(position,audio.duration));save();updateSeek();}
function skipBackward(){seek(audio.currentTime-15);}
function skipForward(){seek(audio.currentTime+30);}
function updateMediaSession(){
 if(!('mediaSession'in navigator)||!current)return;
 const {s,e}=current;
 if('MediaMetadata'in window)navigator.mediaSession.metadata=new MediaMetadata({title:e.title,artist:'索达吉堪布',album:s.title,artwork:[{src:mediaURL(currentOrigin(),s.coverPath)}]});
 const handlers={
  play:()=>{if(audio.paused||audio.error)toggle();},pause:()=>audio.pause(),
  seekbackward:skipBackward,seekforward:skipForward,seekto:d=>seek(d.seekTime),
  previoustrack:skipBackward,nexttrack:skipForward
 };
 for(const [name,handler]of Object.entries(handlers))try{navigator.mediaSession.setActionHandler(name,handler);}catch{}
}
audio.addEventListener('loadedmetadata',()=>{
 if(!current || audio.readyState<1)return;
 if(audio.playbackRate!==audio.defaultPlaybackRate)audio.playbackRate=audio.defaultPlaybackRate;
 if(pendingPosition>0 || !Number.isFinite(audio.currentTime)){
  audio.currentTime=Number.isFinite(audio.duration)?Math.min(pendingPosition,Math.max(0,audio.duration-1)):pendingPosition;
 }
 positionReady=true;
 updateSeek();
});
for(const event of ['loadeddata','seeking','seeked'])audio.addEventListener(event,updateSeek);
audio.addEventListener('playing',()=>{
 if(!current || audio.paused || failedSource)return;
 stopStallWatch();
 waiting=false;
 if(revealOnPlay){
  const {s,e}=current;
  const old=progress.get(e.id);
  if(!startedPlaying)current.reviewing=!!old?.completed;
  const playedAt=Date.now();
  progress.set(e.id,{...old,position:startedPlaying?audio.currentTime:pendingPosition,duration:old?.duration||e.duration,
   completed:!!old?.completed,modified:playedAt,updated:playedAt,visibilityAt:playedAt,hidden:false,seriesId:s.id,seriesTitle:s.title,episodeTitle:e.title,coverPath:s.coverPath});
  persist(e.id,current.reviewing?'review':'study');
  revealOnPlay=false;
  startedPlaying=true;
  if(getRoute()[0]==='home')refreshStudies(s);
  else if(['series','recent'].includes(getRoute()[0]))render();
 }
 syncPlaybackUI();
});
audio.addEventListener('waiting',()=>{watchStall();waiting=true;syncPlaybackUI();});
audio.addEventListener('pause',()=>{if(!audio.paused)return;stopStallWatch();save();waiting=false;syncPlaybackUI();});
audio.addEventListener('play',()=>{if(audio.readyState<3)watchStall();syncPlaybackUI();});
audio.addEventListener('timeupdate',()=>{
 updateSeek();
 updateCurrentEpisodeTime();
 if(Date.now()-saveTime>=5000)save();
});
audio.addEventListener('error',mediaError);
audio.addEventListener('ended',async()=>{
 if(!audio.ended || failedSource)return;
 stopStallWatch();
 save();
 if(stopAfterEpisode){
  setStopAfterEpisode(false);
 }else if(context==='series' && current){
  const {s,e}=current;
  const course=findSeries(s.id)??s;
  const request=playbackRequest;
  let state;
  if(!memoryOnly){
   try{
    const [saved,rows]=await Promise.all([loadSeriesPosition(s.id),episodeProgress(course.episodes.map(item=>item.id))]);
    if(request!==playbackRequest||!audio.ended)return;
    state=saved;
    for(const row of rows)if(row.episodeId!==e.id)progress.set(row.episodeId,row);
   }catch{notice('暂时无法读取本地收听记录');}
  }
  if(request!==playbackRequest||!audio.ended)return;
  const next=coursePlan(course.episodes,progress,state).nextUnfinished;
  if(next&&next.id!==e.id){play(course,next);return;}
 }
 syncPlaybackUI();
 render();
});
const more=$('#player-more');
$('#share-episode').prepend(shareSymbol());
$('#player-series').prepend(icon('arrow_circle_right'));
$('#player-mark').onclick=()=>{more.open=false;markCompleted(current.s,current.e,!progress.get(current.e.id)?.completed);};
$('#player-favorite').onclick=()=>{more.open=false;toggleFavorite(current.s.id);};
function closeMenu(){
 more.open=false;
 more.querySelector('summary').focus({preventScroll:true});
}
$('#share-episode').onclick=()=>{closeMenu();openEpisodeShare(current.s,current.e);};
$('#player-series').onclick=()=>{more.open=false;};
document.addEventListener('click',event=>{if(more.open && !more.contains(event.target))more.open=false;});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape' && more.open){more.open=false;more.querySelector('summary').focus();}
});
let scrubbing=false;
// 移动浏览器在松手后可能仍匹配 :hover，只跟随真实指针的进出。
let seekHover = false;
function updateSeekHighlight() {
 playerDetails.classList.toggle('seek-active', !seekInput.disabled &&
  (scrubbing || seekHover || seekInput.matches(':focus-visible')));
}
for (const event of ['pointerenter','pointermove'])
 seekInput.addEventListener(event,e=>{
  const over = e.pointerType!=='touch' && seekInput.matches(':hover');
  if (seekHover!==over) {seekHover=over;updateSeekHighlight();}
 });
seekInput.addEventListener('pointerleave',()=>{seekHover=false;updateSeekHighlight();});
for (const event of ['focus','blur'])
 seekInput.addEventListener(event, updateSeekHighlight);
seekInput.addEventListener('pointerdown',()=>{scrubbing=true;updateSeekHighlight();});
window.addEventListener('pointerup',()=>{scrubbing=false;updateSeekHighlight();});
window.addEventListener('pointercancel',()=>{seekHover=false;scrubbing=false;updateSeek();});
$('#toggle').onclick=toggle;
$('#backward').onclick=skipBackward;
$('#forward').onclick=skipForward;
function setStopAfterEpisode(enabled){
 stopAfterEpisode=enabled;
 sleepButton.setAttribute('aria-pressed',String(enabled));
 sleepButton.title=enabled?'取消本集播完后停止':'本集播完后停止';
 setIcon(sleepButton,enabled?'bedtime_fill1':'bedtime');
}
sleepButton.onclick=()=>setStopAfterEpisode(!stopAfterEpisode);
seekInput.oninput=()=>showSeekPosition(seekInput.valueAsNumber, Number(seekInput.max));
seekInput.onchange=()=>seek(seekInput.valueAsNumber);
speedInput.addEventListener('pointerdown',()=>{speedInput.dataset.pointerFocus='';});
for (const event of ['keydown','blur'])
 speedInput.addEventListener(event,()=>{delete speedInput.dataset.pointerFocus;});
speedInput.onchange=()=>{
 audio.defaultPlaybackRate=audio.playbackRate=Number(speedInput.value);
 $('#speed-label').textContent=speedInput.value+'×';
 updateSeek();
};
$('.skip').onclick=e=>{e.preventDefault();main.focus();};
function setNavigation(open){
 document.body.classList.toggle('nav-open',open);
 main.inert=open;
 $('.site-footer').inert=open;
 playerBar.inert=open;
 $('.skip').inert=open;
 const button=$('#nav-toggle');
 button.setAttribute('aria-expanded',String(open));
 button.setAttribute('aria-label',open?'关闭导航':'打开导航');
 if(open)$('#sidebar nav a').focus({preventScroll:true});
}
new ResizeObserver(([entry])=>{
 if(!entry.contentRect.width && document.body.classList.contains('nav-open'))setNavigation(false);
}).observe($('#nav-toggle'));
$('#nav-toggle').onclick=()=>setNavigation(!document.body.classList.contains('nav-open'));
for (const area of document.querySelectorAll('#sidebar, .site-header'))
 area.addEventListener('click',event=>{
  if(event.target.closest('a') && document.body.classList.contains('nav-open')){
   setNavigation(false);
   main.focus({preventScroll:true});
  }
 });
document.addEventListener('keydown',event=>{
 if(event.key==='Escape' && document.body.classList.contains('nav-open')){
  setNavigation(false);
  $('#nav-toggle').focus();
 }
});
$('#sidebar [data-nav="search"]').addEventListener('click',event=>{
 if(location.hash==='#search' && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey){
  event.preventDefault();
  history.replaceState(null,'',route('search'));
  render();
  main.querySelector('input[type="search"]')?.focus();
 }
});
window.addEventListener('hashchange',()=>{setNavigation(false);reverse=false;render();refreshHomeNotice();window.scrollTo(0,0);main.focus({preventScroll:true});});
let reloadVersion=0;
async function reloadLibrary(name){
 if(name==='restore'){
  current=null;startedPlaying=false;positionReady=false;waiting=false;stopStallWatch();
  audio.pause();audio.removeAttribute('src');audio.load();playerBar.hidden=true;
  if('mediaSession' in navigator)navigator.mediaSession.metadata=null;
  progress.clear();homePositions.clear();studyCourses=[];
 }
 if(memoryOnly)return;
 const version=++reloadVersion;
 try{
  const id=current?.e.id;
  const [saved,rows]=await Promise.all([loadFavorites(),id?episodeProgress([id]):[]]);
  if(version!==reloadVersion)return;
  favorites=saved;
  if(name==='clear')for(const p of progress.values())p.hidden=true;
  if(rows.length)progress.set(id,rows[0]);
  if(['home','favorites','recent','series'].includes(getRoute()[0]))render();
  else syncPlaybackUI();
 }catch{notice('暂时无法读取本地资料库');}
}
window.addEventListener('pageshow',event=>{if(event.persisted){reloadLibrary();refreshHomeNotice();}});
if(libraryChannel)libraryChannel.onmessage=event=>reloadLibrary(event.data);
else window.addEventListener('storage',event=>{
 if(event.key==='zbfw.pwa.libraryChanged')reloadLibrary(read('libraryChanged',[])[0]);
});
window.addEventListener('pagehide',save);document.addEventListener('visibilitychange',()=>{
 if(document.hidden){save();return;}
 const [type,id]=getRoute();
 if(type==='series'&&findSeries(id))rememberFavoriteEpisodes(findSeries(id),favorites.get(id));
 refresh();
});
window.addEventListener('offline',()=>{updateCatalogWarning();notice('网络已断开，播放需要联网');});window.addEventListener('online',()=>{
 coverReconnectVersion++;
 for(const image of document.querySelectorAll('img[data-cover-path]'))retryCover(image);
 updateCatalogWarning();
 refresh(true);
});
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented || e.isComposing || e.keyCode===229 || e.ctrlKey || e.metaKey || e.altKey)return;
 const target=e.target;
 if(!(target instanceof HTMLElement) || target.isContentEditable || target.closest('input,textarea,select,[role=textbox],[role=slider]'))return;
 if(main.inert || more.open || $('dialog[open],.episode-options[aria-expanded=true]'))return;
 // 保留按钮、链接和菜单的系统激活键。网页不接管浏览器查找和历史导航。
 const background=target===document.body || target===main;
 if(!current)return;
 let action;
 if(!e.shiftKey && e.code==='Space' && background)action=toggle;
 if(e.shiftKey && e.key==='Enter' && background)action=()=>{location.hash=route('series',current.s.id);};
 if(e.shiftKey && e.key==='ArrowLeft' && canSeek())action=skipBackward;
 if(e.shiftKey && e.key==='ArrowRight' && canSeek())action=skipForward;
 if(!action)return;
 e.preventDefault();
 if(!e.repeat)action();
});
if('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js', {updateViaCache:'none'}).catch(()=>{});
[catalog]=await Promise.all([restoreCatalog(),restoreLibrary()]);
await initializeFavoriteUpdates();
render();
await refresh();

function studyPrompt(title,message,action,selectMode=false,danger=false){
 const replace=el('input',{type:'radio',name:'mode',value:'replace'});
 const merge=el('input',{type:'radio',name:'mode',value:'merge',checked:true});
 const dialog=el('dialog',{'aria-label':title},el('form',{method:'dialog'},
  el('h2',{},title),el('p',{},message),
  selectMode?el('div',{class:'restore-options'},
   el('label',{},merge,' 合并数据',el('small',{},'保留双方收藏，同一集保留较新的进度。')),
   el('label',{},replace,' 覆盖数据',el('small',{},'使用备份替换当前浏览器中的收藏和收听记录。'))):null,
  el('div',{class:'dialog-actions'},el('button',{value:'cancel',autofocus:true},'取消'),
   el('button',{value:'ok',class:danger?'danger':'filled'},action))));
 document.body.append(dialog);
 return new Promise(resolve=>{
  dialog.addEventListener('close',()=>{
   dialog.remove();
   resolve(dialog.returnValue==='ok'?(replace.checked?'replace':'merge'):null);
  },{once:true});
  dialog.showModal();
 });
}

async function exportStudy(){
 if(memoryOnly)return notice('浏览器暂时无法读取本地资料库');
 if(!await studyPrompt('备份数据','备份包含本站收藏、最近播放、已听完和续播位置，不含搜索历史和设置。文件未加密，请妥善保管。','保存备份'))return;
 try{
  save();
  const file=await encodeBackup(await studySnapshot(catalog));
  const url=URL.createObjectURL(file);
  const link=el('a',{href:url,download:'智悲佛网-'+new Date().toISOString().replace(/\D/g,'').slice(0,14)+'.zbfw'});
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
 }catch{notice('备份失败，请检查本地资料库和浏览器设置');}
}
function importStudy(){
 if(memoryOnly)return notice('浏览器暂时无法读取本地资料库');
 const input=el('input',{type:'file',accept:'.zbfw,application/octet-stream'});
 input.onchange=async()=>{
  const file=input.files[0];
  if(!file)return;
  let data;
  try{data=await decodeBackup(file);}
  catch{notice('无法读取备份，请检查文件是否完整或版本是否受支持。原数据已保留');return;}
  const mode=await studyPrompt('恢复数据','备份时间 '+new Date(data[0]).toLocaleString()+'。收藏 '+data[1].length+
   ' 门，收听记录 '+data[2].length+' 集。仅恢复可信文件，恢复时将停止播放。','继续',true);
  if(!mode)return;
  if(mode==='replace'&&!await studyPrompt('确认覆盖本机数据？',
   '将替换本站收藏、最近播放、已听完和续播位置。备份中没有的记录也会删除，无法撤销。搜索历史和设置不变。','覆盖并恢复',false,true))return;
  try{
   save();audio.pause();startedPlaying=false;
   await restoreStudy(catalog,data,mode==='replace');
  }catch{startedPlaying=!!current;notice('恢复失败，原数据已保留');return;}
  libraryChanged('restore');
  await reloadLibrary('restore');
  notice('数据已恢复');
 };
 input.click();
}
