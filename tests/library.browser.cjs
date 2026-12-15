// 在本地静态服务上运行。测试数据仅写入独立的临时浏览器上下文。
const {strict:assert}=require('node:assert');
const playwright=require('playwright');
const url=process.argv[2]||'http://localhost:4173/';
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
const course={id:'series',title:'测试课程',status:'ongoing',coverPath:'cover.jpg',
 episodes:[5,6,30,31].map(n=>({id:'e'+n,title:'第'+n+'课',audioPath:n+'.wav',duration:120}))};
const other={id:'other',title:'另一门课程',status:'ongoing',coverPath:'cover.jpg',
 episodes:[{id:'other1',title:'第1课',audioPath:'other.wav',duration:120}]};
const raw={categories:[{id:'c',name:'测试分类',series:[course,other]}]};
// 使用浏览器自身的音频解码和时钟。WebKit 的媒体请求可能不经过网络拦截器。
function useLocalAudio(){
 const bytes=new Uint8Array(44+8000*2*120),data=new DataView(bytes.buffer);
 const text=(offset,value)=>bytes.set(new TextEncoder().encode(value),offset);
 text(0,'RIFF');data.setUint32(4,bytes.length-8,true);text(8,'WAVEfmt ');
 data.setUint32(16,16,true);data.setUint16(20,1,true);data.setUint16(22,1,true);
 data.setUint32(24,8000,true);data.setUint32(28,16000,true);
 data.setUint16(32,2,true);data.setUint16(34,16,true);text(36,'data');data.setUint32(40,bytes.length-44,true);
 const src=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'src');
 Object.defineProperty(HTMLMediaElement.prototype,'src',{...src,set(value){
  src.set.call(this,value.endsWith('.wav')?URL.createObjectURL(new Blob([bytes],{type:'audio/wav'})):value);
 }});
}
async function seed(page){
 await page.goto(url+'health.txt');
 await page.evaluate(async raw=>{
  const cache=await caches.open('zbfw-covers:'+new URL('./',location.href));
  await cache.put('/cover-cache/cover.jpg',new Response('<svg xmlns="http://www.w3.org/2000/svg"/>',{headers:{'Content-Type':'image/svg+xml'}}));
  const record={origin:'https://zbfw.org',etag:'"v1"',raw};
  await new Promise((resolve,reject)=>{
   const request=indexedDB.open('zhibeifw.db',1);
   request.onupgradeneeded=()=>request.result.createObjectStore('catalog').put(record,'current');
   request.onsuccess=()=>{request.result.close();resolve();};
   request.onerror=()=>reject(request.error);
  });
  function set(key,value){localStorage.setItem('zbfw.pwa.'+key,JSON.stringify(value));}
  set('appNotice.dismissed.test',true);
  set('origin','https://zbfw.org');
  set('favorites',['old','gone']);
  set('favorites.old',false);
  set('favorites.series',{title:'测试课程',addedAt:44});
  set('progress',[['e30',{position:3}],['e5',{position:0,completed:true,modified:80,seriesId:'series'}]]);
  set('progress.e30',{seriesId:'series',modified:100,duration:120,position:25});
  set('progress.e31',{position:0,completed:true,hidden:true,modified:111});
  set('progress.gone1',{seriesId:'gone',seriesTitle:'旧课原名',hidden:true,position:10});
 },raw);
}
async function verifyUpgrade(page){
 // 主动中止所有升级尝试。旧用户数据及原目录必须保留，下一次打开再迁移。
 const result=await page.evaluate(async()=>{
  const put=IDBObjectStore.prototype.put;
  let attempts=0;
  IDBObjectStore.prototype.put=function(...args){
   const request=put.apply(this,args);
   if(this.name==='progress'&&this.transaction.mode==='versionchange'){
    request.onsuccess=()=>{attempts++;this.transaction.abort();};
   }
   return request;
  };
  const lib=await import('./storage.mjs');
  const failed=await lib.loadFavorites().then(()=>false,()=>true);
  IDBObjectStore.prototype.put=put;
  const db=await new Promise((resolve,reject)=>{
   const request=indexedDB.open('zhibeifw.db');
   request.onsuccess=()=>resolve(request.result);
   request.onerror=()=>reject(request.error);
  });
  const current=await new Promise(resolve=>{
   const request=db.transaction('catalog').objectStore('catalog').get('current');
   request.onsuccess=()=>resolve(request.result);
  });
  db.close();
  return [failed,attempts,db.version,current.raw.categories[0].id,
   JSON.parse(localStorage.getItem('zbfw.pwa.progress.e30')).position,
   JSON.parse(localStorage.getItem('zbfw.pwa.favorites.series')).addedAt];
 });
 assert.deepEqual(result,[true,2,1,'c',25,44]);
 console.log('upgrade rollback ok');
}
async function run(browser,checkGaps=false){
 const context=await browser.newContext();
 context.setDefaultTimeout(8000);
 const errors=[];
 context.on('page',page=>page.on('pageerror',error=>{errors.push(error.message);console.error(error);}));
 await context.addInitScript(useLocalAudio);
 // WebKit 启动 Service Worker 后，跨域请求可能不经过 Playwright 的拦截器。
 // 只为测试目录和线路配置提供固定数据，离线时让请求正常失败。
 if(browser.browserType().name()==='webkit')await context.addInitScript(catalog=>{
  const fetch=window.fetch.bind(window);
  window.fetch=async(input,options)=>{
   const target=new URL(input instanceof Request?input.url:input,location.href);
   if(target.protocol!=='https:')return fetch(input,options);
   if(!navigator.onLine)throw new TypeError('offline');
   if(target.pathname==='/index.json')return Response.json(catalog,{headers:{etag:'"v1"'}});
   if(target.pathname==='/domains.json')return Response.json({domains:['https://zbfw.org']});
   return Response.json({enabled:false});
  };
 },raw);
 await context.route('https://**/*',route=>{
  const request=route.request();
  const path=new URL(request.url()).pathname;
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
  if(request.method()==='OPTIONS')return route.fulfill({headers});
  if(path==='/domains.json')return route.fulfill({headers,json:{domains:['https://zbfw.org']}});
  if(path==='/index.json')return route.fulfill({headers:{...headers,etag:'"v1"'},json:raw});
  return route.fulfill({headers,json:{enabled:false}});
 });
 const page=await context.newPage();
 await seed(page);
 await verifyUpgrade(page);
 const go=async (p,hash)=>{await p.evaluate(value=>location.hash=value,hash);};
 const fav=p=>p.locator('.series-info button[aria-pressed]');
 const mark=(p,n)=>({click:async()=>{
  const row=p.locator('[data-row=e'+n+']');
  await row.locator('.episode-options').click();
  assert.match((await row.locator('.episode-menu button').allTextContents()).join(','),/^标记为(已|未)听完,分享本集$/);
  await row.locator('button.row-action').click();
 }});
 const waitMark=(p,n,on)=>p.locator('[data-row=e'+n+'] button.row-action[aria-pressed='+on+']').waitFor({state:'attached'});
 const waitFav=(p,on)=>p.locator('.series-info button[aria-pressed='+on+']').waitFor({state:'attached'});
 await page.goto(url+'#series/series');
 await waitFav(page,true);
 await waitMark(page,31,true);
 assert.deepEqual(await page.locator('.course-play').evaluate(button=>{
  const {width,height,x,y}=button.getBoundingClientRect(),style=getComputedStyle(button);
  const hit=button.contains(document.elementFromPoint(x+width/2,y-3));
  return [width,height,style.fontSize,style.fontWeight,hit];
 }),[175,36,'15px','700',true]);
 const expectedLink=await page.evaluate(async()=>
  (await import('./core.mjs')).nativeCourseLink('series',location.href,navigator.userAgent));
 const openApp=page.locator('.course-toolbar').getByRole('link',{name:'在 App 中打开',exact:true});
 const footer=page.getByRole('contentinfo');
 assert.deepEqual(await footer.locator('a').evaluateAll(links=>links.map(a=>[a.href,a.target])),[
  ['mailto:hello@zhibeifw.com',''],['tel:+16463891020',''],
  ['https://zhibeifw.com/privacy.html','_blank'],['https://status.zhibeifw.com/','_blank']
 ]);
 const download=page.getByRole('link',{name:'下载应用',exact:true});
 assert.equal(await download.getAttribute('href'),'https://zhibeifw.com/#downloads');
 assert.equal(await download.getAttribute('target'),'_blank');
 assert.equal(await page.locator('.site-header [data-nav=search]').count(),0);
 assert.deepEqual(await page.locator('#sidebar [data-nav]').evaluateAll(links=>links.slice(0,2).map(a=>a.dataset.nav)),['search','home']);
 const sidebarApp=page.locator('#sidebar .sidebar-open-app');
 assert.equal(await sidebarApp.getAttribute('href'),expectedLink);
 assert.equal(await sidebarApp.isVisible(),!!expectedLink);
 assert.ok(await sidebarApp.evaluate(a=>a.nextElementSibling.dataset.nav==='about' && !a.hasAttribute('aria-current')));
 assert.equal(await openApp.count(),expectedLink?1:0);
 if(expectedLink){
  assert.equal(await openApp.getAttribute('href'),expectedLink);
  assert.ok(await sidebarApp.evaluate(a=>
   getComputedStyle(a.querySelector('i')).backgroundColor===getComputedStyle(document.querySelector('.about-link i')).backgroundColor &&
   getComputedStyle(a.querySelector('svg')).stroke===getComputedStyle(a).color));
  const link=await openApp.boundingBox(),tools=await page.locator('.course-tools').boundingBox();
  assert.ok(link.x+link.width<=tools.x && Math.abs(link.y-tools.y)<1);
  assert.ok(link.y+link.height<=(await page.locator('.series-heading').boundingBox()).y);
 }
 assert.deepEqual(await page.locator('.course-tools button').evaluateAll(buttons =>
  buttons.map(button => button.getAttribute('aria-label'))),['排序','分享课程 测试课程']);
 assert.deepEqual(await page.locator('.course-primary button').evaluateAll(buttons =>
  buttons.map(button => button.getAttribute('aria-label') || button.textContent)),['继续收听','取消收藏']);
 assert.match(await page.locator('[data-episode=e30]').innerText(),/1:35/);
 assert.deepEqual(await page.evaluate(async()=>{
  const lib=await import('./storage.mjs');
  const keys=Object.keys(localStorage);
  return [(await lib.cachedCatalog()).raw.categories[0].id,(await lib.loadSeriesPosition('series')).studyEpisodeId,
   (await lib.recentProgress()).map(row=>row.episodeId),keys.some(key=>/\.(progress|favorites)/.test(key)),
   keys.includes('zbfw.pwa.appNotice.dismissed.test')];
 }),['c','e30',['e30','e5'],false,true]);
 await go(page,'favorites');
 await page.getByText('旧课原名',{exact:true}).waitFor();
 const generalLink=await page.evaluate(async()=>
  (await import('./core.mjs')).nativeAppLink(location.href,navigator.userAgent));
 assert.equal(await sidebarApp.getAttribute('href'),generalLink);
 assert.equal(await sidebarApp.isVisible(),!!generalLink);
 await go(page,'series/series');
 await waitFav(page,true);
 console.log('migration ok');
 const tab=await context.newPage();
 await tab.goto(url+'#series/series');
 await waitFav(tab,true);
 // 同时触发两次写入，避免自动化工具切换标签页时两次指针操作互相打断。
 await tab.locator('[data-row=e6] .episode-options').click();
 await tab.locator('[data-row=e6] button.row-action').waitFor();
 await Promise.all([fav(page).dispatchEvent('click'),tab.locator('[data-row=e6] button.row-action').dispatchEvent('click')]);
 await waitFav(tab,false);
 await waitMark(page,6,true);
 await mark(page,6).click();
 await waitMark(tab,6,false);
 await tab.close();
 console.log('multi-tab ok');
 const search=page.locator('#sidebar [data-nav=search]');
 await search.click();
 const field=page.getByRole('searchbox');
 await field.fill('测试课程');
 await field.press('Enter');
 await page.locator('main a.card[href="#series/series"]').click();
 await page.locator('[data-episode=e5]').waitFor();
 console.log('sidebar search ok');
 await page.locator('[data-episode=e5]').click();
 await page.waitForFunction(()=>!audio.paused && audio.currentTime>0.01);
 await page.evaluate(()=>{audio.currentTime=12;});
 await page.waitForFunction(()=>audio.currentTime>=12&&!audio.seeking);
 // 播放栏出现后，页脚最后一行仍可完整滚动到播放栏上方。
 await page.waitForFunction(()=>parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--playback-space'))>0);
 assert.ok(await footer.evaluate(f=>{
  window.scrollTo(0,document.documentElement.scrollHeight);
  const clear=f.querySelector('nav').getBoundingClientRect().bottom<=document.querySelector('#player').getBoundingClientRect().top;
  window.scrollTo(0,0);
  return clear;
 }));
 const primary=page.locator('.course-play');
 const rowWave=id=>page.locator('[data-episode="'+id+'"] > .course-wave');
 const activeRowWave=page.locator('.episode-main > .course-wave');
 // 从任一入口播放，同一课程的主键与当前集同时显示声波。
 const wave=primary.locator('.course-wave[aria-hidden="true"]');
 const checkPlaying=async id=>{
  await rowWave(id).waitFor();
  await wave.waitFor({timeout:4000});
  assert.equal(await activeRowWave.count(),1);
  assert.equal(await page.locator('#toggle').getAttribute('aria-label'),'暂停');
  assert.equal(await primary.locator('progress').count(),1);
 };
 await checkPlaying('e5');
 await page.waitForFunction(()=>document.querySelector('.course-play progress')?.value>=0.1);
 assert.ok(await page.evaluate(()=>!audio.paused&&audio.currentTime>=12));
 assert.equal(await primary.textContent(),'2分钟');
 assert.equal(await primary.getAttribute('aria-label'),'暂停，剩余2分钟');
 assert.equal(await wave.locator('span').count(),4);
 const liveSize=await primary.boundingBox();
 assert.deepEqual([liveSize.width,liveSize.height],[190,36]);
 await page.emulateMedia({reducedMotion:'reduce'});
 await wave.waitFor({state:'detached'});
 assert.equal(await activeRowWave.count(),0);
 assert.equal(await primary.getAttribute('aria-label'),'暂停，剩余2分钟');
 assert.equal(await page.evaluate(()=>audio.paused),false);
 await page.emulateMedia({reducedMotion:'no-preference'});
 await checkPlaying('e5');
 // 多标签页写入可能重建课程页。在同一次页面脚本执行中定位并读取当前按钮。
 const playBackground=()=>page.evaluate(()=>getComputedStyle(document.querySelector('.course-play')).backgroundColor);
 const background=await playBackground();
 assert.ok(background);
 await primary.hover();
 await page.locator('.course-play:hover').waitFor({state:'visible'});
 assert.equal(await playBackground(),background);
 await primary.click();
 await page.waitForFunction(()=>audio.paused && document.querySelector('#toggle').getAttribute('aria-label')==='播放');
 assert.equal(await primary.getAttribute('aria-label'),'继续收听，剩余2分钟');
 assert.equal(await wave.count(),0);
 assert.equal(await activeRowWave.count(),0);
 await primary.click();
 await page.waitForFunction(()=>!audio.paused && document.querySelector('#toggle').getAttribute('aria-label')==='暂停');
 assert.equal(new URL(page.url()).hash,'#series/series');
 await go(page,'series/other');
 await page.waitForFunction(()=>document.querySelector('.course-play')?.textContent==='开始收听');
 assert.equal(await primary.locator('progress').count(),0);
 assert.equal(await page.evaluate(()=>audio.paused),false);
 await go(page,'series/series');
 await primary.locator('progress').waitFor();
 await checkPlaying('e5');
 await page.locator('#toggle').click();
 await page.waitForFunction(()=>document.querySelector('.course-play')?.getAttribute('aria-label')==='继续收听，剩余2分钟');
 const menuToggle=page.locator('#player-more summary');
 const checkMenu=async(done,favorite)=>{
  await menuToggle.click();
  const items=page.locator('.player-menu > *');
  assert.deepEqual(await items.allTextContents(),[done?'标记为未听完':'标记为已听完',favorite?'取消收藏':'收藏这门课','分享本集','前往课程']);
  const icons=items.locator(':scope > :first-child[aria-hidden=true]');
  assert.deepEqual(await icons.evaluateAll(nodes=>nodes.map(n=>n.matches('svg')?'share':
   n.style.getPropertyValue('--icon').split('/').pop().split('_24px')[0])),
   [done?'lesson-unmark':'lesson-mark',favorite?'bookmark_fill1':'bookmark','share','arrow_circle_right']);
  assert.ok(await icons.evaluateAll(nodes=>nodes.every(n=>n.getBoundingClientRect().width===20&&n.getBoundingClientRect().height===20)));
 };
 await checkMenu(true,false);
 await page.locator('#player-favorite').click();
 await waitFav(page,true);
 await checkMenu(true,true);
 await page.locator('#player-favorite').click();
 await waitFav(page,false);
 await page.waitForFunction(async()=>{
  const lib=await import('./storage.mjs');
  const [row]=await lib.episodeProgress(['e5']);
  return row.position>=12&&row.completed&&(await lib.loadSeriesPosition('series')).reviewEpisodeId==='e5';
 });
 await page.reload();
 await waitMark(page,5,true);
 await page.locator('[data-episode=e5]').click();
 await page.waitForFunction(()=>!audio.paused&&audio.currentTime>=12);
 await page.evaluate(()=>{audio.currentTime=119.7;});
 await page.waitForFunction(()=>document.querySelector('#now-episode').textContent==='第30课'&&audio.currentTime>=25&&!audio.paused);
 await checkPlaying('e30');
 await page.locator('#toggle').click();
 await page.locator('#toggle').click();
 await checkPlaying('e30');
 await page.locator('#toggle').click();
 await checkMenu(false,false);
 await page.keyboard.press('Escape');
 console.log('resume and autoplay ok');
 if(checkGaps){
  // 目录为 5、6、30、31。完成 30 后补 6，再跨过 30 接 31。
  await mark(page,31).click();
  await waitMark(page,31,false);
  await page.locator('.course-play').click();
  await page.waitForFunction(()=>!audio.paused&&audio.currentTime>=25);
  for(const [title,id] of [['第6课','e6'],['第31课','e31']]){
   await page.evaluate(()=>{audio.currentTime=119.7;});
   await page.waitForFunction(t=>document.querySelector('#now-episode').textContent===t&&!audio.paused&&audio.currentTime<3,title);
   await checkPlaying(id);
  }
  await page.evaluate(()=>{audio.currentTime=119.7;});
  await page.waitForFunction(()=>audio.ended&&document.querySelector('.course-play')?.textContent.includes('重新收听'));
  assert.equal(await page.locator('#now-episode').textContent(),'第31课');
  assert.equal(await page.locator('.course-wave').count(),0);
  assert.deepEqual(errors,[]);
  console.log('fill gap, skip completed and stop ok');
  await context.close();
  return;
 }
 await page.evaluate(async()=>{
  const db=await new Promise(resolve=>{const r=indexedDB.open('zhibeifw.db');r.onsuccess=()=>resolve(r.result);});
  const tx=db.transaction('progress','readwrite');
  for(let i=1;i<=505;i++)tx.objectStore('progress').put({episodeId:'u'+i,modified:i,recentKey:-i,position:12,episodeTitle:'旧'+i,seriesTitle:'旧课'});
  await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=reject;});
  db.close();
 });
 await go(page,'recent');
 await page.getByText('500 条记录').waitFor();
 assert.equal(await page.locator('.recent-row').count(),500);
 await page.locator('.page-head .danger').click();
 await page.locator('#confirm [value=ok]').click();
 await page.getByText('暂无收听记录').waitFor();
 const states=await page.evaluate(async()=>{
  const lib=await import('./storage.mjs');
  return (await lib.episodeProgress(['u1','u505','e5','e30'])).map(r=>[r.hidden,r.position,!!r.completed]);
 });
 assert.deepEqual(states.slice(0,3),[[true,12,false],[true,12,false],[true,0,true]]);
 assert.equal(states[3][0],true);
 assert.ok(states[3][1]>=25);
 console.log('clear all >500 ok');
 await go(page,'about');
 await page.locator('#clear-cache').click();
 await page.getByText('已清除',{exact:true}).waitFor();
 await page.evaluate(async()=>{
  await navigator.serviceWorker.ready;
  if(!navigator.serviceWorker.controller)throw Error('no service worker controller');
  const cache=await caches.open('zbfw-covers:'+new URL('./',location.href));
  if(await cache.match('/cover-cache/cover.jpg'))throw Error('cache not cleared');
  for(const name of ['cover','cover-320','cover-640'])
   await cache.put('/cover-cache/'+name+'.jpg',new Response('<svg xmlns="http://www.w3.org/2000/svg"/>',{headers:{'Content-Type':'image/svg+xml'}}));
 });
 // 移除自动化网络拦截，离线导航由真实 Service Worker 接管。
 await context.unrouteAll();
 await context.setOffline(true);
 await page.goto(url+'?offline#about',{waitUntil:'domcontentloaded'});
 await page.locator('#clear-cache').waitFor();
 await go(page,'series/series');
 await waitFav(page,false);
 await waitMark(page,5,true);
 assert.match(await page.locator('[data-episode=e30]').innerText(),/剩/);
 await go(page,'recent');
 await page.getByText('暂无收听记录').waitFor();
 assert.deepEqual(errors,[]);
 assert.deepEqual(await page.evaluate(async()=>{
  const lib=await import('./storage.mjs');
  return [[...(await lib.loadFavorites()).keys()],(await lib.loadSeriesPosition('series')).studyEpisodeId];
 }),[['gone'],'e30']);
 console.log('offline restart ok');
 await context.close();
}

(async()=>{
 const name=process.argv[3]||'chromium';
 const browser=await playwright[name].launch();
 try{
  const fresh=await browser.newPage();
  await fresh.goto(url+'health.txt');
  assert.deepEqual(await fresh.evaluate(async()=>{
   const lib=await import('./storage.mjs');
   await lib.saveFavorite('a',{title:'收藏'});
   await lib.saveProgress('first',{position:1,modified:2,seriesId:'a'},'study');
   return [(await lib.loadFavorites()).get('a').title,(await lib.recentProgress())[0].episodeId];
  }),['收藏','first']);
  await fresh.close();
  console.log('new database ok');
  await run(browser);
  await run(browser,true);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
