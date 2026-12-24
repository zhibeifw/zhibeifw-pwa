// 在本地静态服务上运行。测试数据仅写入独立的临时浏览器上下文。
const {strict:assert}=require('node:assert');
const playwright=require('playwright');
const url=process.argv[2]||'http://localhost:4173/';
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
const course={id:'series',title:'测试课程',status:'ongoing',coverPath:'cover.jpg',
 episodes:[5,6,30,31].map(n=>({id:'e'+n,title:'第'+n+'课',audioPath:n+'.wav',duration:120}))};
const other={id:'other',title:'另一门课程',status:'ongoing',coverPath:'cover.jpg',
 episodes:[{id:'other1',title:'第1课',audioPath:'other.wav',duration:120}]};
const raw={featured:[{seriesId:'series',title:course.title}],categories:[{id:'c',name:'测试分类',series:[course,other]}]};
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
async function verifyCourseSidebar(page){
 const selected=()=>page.locator('#sidebar [aria-current="page"]').evaluateAll(links=>links.map(a=>a.dataset.nav));
 const nav=name=>page.locator('#sidebar [data-nav="'+name+'"]').click();
 const open=async selector=>{
  await page.locator(selector).first().click();
  await page.locator('.series-info').waitFor();
  return selected();
 };
 await nav('home');
 const home=await open('.updates .update-art[href="#series/series"]');
 await nav('favorites');
 const favorites=await open('main a.card[href="#series/series"]');
 await page.goBack();
 await page.locator('body[data-page=favorites]').waitFor();
 await page.goBack();
 await page.locator('.series-info').waitFor();
 const back=await selected();
 await page.goForward();
 await page.locator('body[data-page=favorites]').waitFor();
 await page.goForward();
 await page.locator('.series-info').waitFor();
 const forward=await selected();
 await page.reload();
 await page.locator('.series-info').waitFor();
 const reloaded=await selected();
 await nav('recent');
 const recent=await open('.recent-row a.row-action[href="#series/series"]');
 await page.locator('.album-meta a').click();
 const category=await open('main a.card[href="#series/series"]');
 assert.deepEqual({home,favorites,back,forward,reloaded,recent,category},{
  home:['home'],favorites:['favorites'],back:['home'],forward:['favorites'],
  reloaded:['favorites'],recent:['recent'],category:['categories']
 });
 console.log('course sidebar navigation ok');
}

async function verifyShelfNavigation(page){
 const shelf=page.locator('.updates');
 const left=page.getByRole('button',{name:'新课程，向左翻页'});
 const right=page.getByRole('button',{name:'新课程，向右翻页'});
 const home=page.url();
 await page.emulateMedia({reducedMotion:'reduce'});
 for(const width of [600,1280]){
  await page.setViewportSize({width,height:960});
  await right.waitFor();
  assert.ok(await left.isDisabled());
  await right.click();
  await page.waitForFunction(()=>document.querySelector('.updates').scrollLeft>0);
  await left.click();
  await page.waitForFunction(()=>document.querySelector('.updates').scrollLeft===0);
  const box=await shelf.locator('.update-art').first().boundingBox();
  const x=box.x+box.width*.7,y=box.y+box.height/2;
  for(const delta of [-72,72]){
   const start=await shelf.evaluate(n=>n.scrollLeft);
   await page.mouse.move(x,y);
   await page.mouse.down();
   await page.mouse.move(x+delta,y,{steps:10});
   await page.mouse.up();
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
   assert.equal(page.url(),home,'横拖松手仍停留在首页');
   assert.ok(Math.abs(await shelf.evaluate(n=>n.scrollLeft)-start+delta)<2,'短距离横拖不弹回');
   assert.equal(await page.locator('.picks').evaluate(n=>n.scrollLeft),0);
  }
 }
 await page.setViewportSize({width:1920,height:960});
 await page.locator('section:has(.browse) .shelf-controls').waitFor({state:'hidden'});
 await page.emulateMedia({reducedMotion:'no-preference'});
}

async function verifyHome(page){
 await page.goto(url);
 const count=async n=>{
  await page.waitForFunction(n=>document.querySelectorAll('.study-card').length===n,n);
  const headings=await page.locator('main .section h2').allTextContents();
  assert.deepEqual(headings,[...(n?['继续播放']:[]),'新课程','本周热门','测试分类','另一个分类','浏览分类']);
 };
 await page.locator('.updates').waitFor();
 await count(0);
 assert.equal(await page.locator('.studies').count(),0);
 for(const selector of ['.updates .update-card','.picks .pick-card','section:has([href="#category/c"]) .shelf .card']){
  assert.equal(await page.locator(selector).count(),10);
 }
 const tiles=page.locator('.browse .category');
 assert.deepEqual(await tiles.allTextContents(),['测试分类','另一个分类']);
 for(const width of [320,393,768,1024,1440,1920]){
  await page.setViewportSize({width,height:960});
  const bounds=selector=>page.locator(selector).evaluateAll(nodes=>nodes.map(n=>{
   const {x,width,height}=n.getBoundingClientRect();return {x,width,height};
  }));
  const rows=await page.locator('.update-card').evaluateAll(cards=>cards.map(card=>{
   const title=card.querySelector('.update-info strong');
   const meta=card.querySelector('.update-info small').getBoundingClientRect();
   const actions=card.querySelector('.update-actions').getBoundingClientRect();
   return getComputedStyle(title).whiteSpace==='nowrap' &&
    title.getBoundingClientRect().bottom<=meta.top && meta.bottom<=actions.top &&
    Math.abs(actions.left-title.getBoundingClientRect().left)<1;
  }));
  assert.ok(rows.length && rows.every(Boolean),'新课程标题、集数及操作纵向排列 '+width);
  const longTitle=page.locator('.updates [data-row=track1]');
  assert.equal(await longTitle.locator('time').innerText(),'2个月前');
  assert.equal(await page.locator('.updates [data-row=other1] time').innerText(),'2周前');
  assert.equal(await page.locator('.updates time').count(),2);
  assert.ok(await longTitle.evaluate(card=>{
   const title=card.querySelector('strong'),time=card.querySelector('time');
   const edge=card.getBoundingClientRect().right;
   const meta=card.querySelector('.update-info small');
   return getComputedStyle(title).fontSize==='17px' && getComputedStyle(time).fontSize==='14px' &&
    getComputedStyle(meta).color===getComputedStyle(time).color &&
    title.scrollWidth>title.clientWidth && getComputedStyle(title).textOverflow==='ellipsis' &&
    time.scrollWidth<=time.clientWidth && title.getBoundingClientRect().right<time.getBoundingClientRect().left &&
    time.getBoundingClientRect().top<title.getBoundingClientRect().bottom &&
    Math.abs(time.getBoundingClientRect().right-edge)<1 &&
    Math.abs(card.querySelector('.episode-options').getBoundingClientRect().right-edge)<1;
  }),'长课名尾部省略，更新时间和更多靠右 '+width);
  const covers=await bounds('.shelf .card .cover');
  assert.deepEqual(await bounds('.browse .category'),covers.slice(0,2));
  if(width>=1260){
   for(const [selector,expected] of [['.update-card',2],['.pick-card',3],['.shelf .card',4]]){
    const items=(await bounds(selector)).slice(0,10);
    assert.equal(items.filter(r=>r.x+r.width<=width+1).length,expected);
   }
  }
 }
 await verifyShelfNavigation(page);
 for(const colorScheme of ['dark','light']){
  await page.emulateMedia({colorScheme});
  for(const section of ['.updates','.picks']){
   await page.locator(section+' .episode-options').first().click();
   const colors=await page.locator(section+' :popover-open button').evaluateAll(buttons=>
    buttons.map(button=>[getComputedStyle(button).color,getComputedStyle(button.querySelector('i,svg')).color]));
   const expected=colorScheme==='dark'?'rgb(255, 255, 255)':'rgb(0, 0, 0)';
   assert.deepEqual(colors,[[expected,expected],[expected,expected]]);
   await page.keyboard.press('Escape');
  }
 }
 await tiles.last().click();
 await page.locator('main .grid a[href="#series/more"]').waitFor();
 await page.goBack();
 await page.locator('.picks').waitFor();
 const menuButton=page.locator('.picks .episode-options').first();
 for(const title of ['收藏','取消收藏']){
  await menuButton.click();
  const actions=page.locator('.picks :popover-open button');
  await actions.first().waitFor();
  assert.deepEqual(await actions.allTextContents(),[title,'分享']);
  assert.equal(await actions.locator('[aria-hidden=true]').count(),2);
  await actions.first().click();
  await page.locator('.picks .episode-menu button').first().filter({hasText:title==='收藏'?/^取消收藏$/:/^收藏$/}).waitFor({state:'attached'});
 }
 const button=page.locator('.picks .course-play').first();
 assert.equal(await button.innerText(),'开始播放');
 await button.click();
 await count(1);
 await page.locator('.studies.single [data-row=e5]').waitFor();
 await page.locator('#toggle[aria-label="暂停"]').click();
 await page.locator('.updates [data-row=other1] .home-play').click();
 await count(2);
 // 同一集同时出现在三个栏目中，各处声波和进度都应跟随播放栏。
 const active=['.studies [data-row=other1]','.updates [data-row=other1]','.picks [data-pick=other]'];
 for(const item of active)await page.locator(item+' .course-wave').waitFor();
 assert.equal(await page.locator('main .course-wave').count(),3);
 assert.equal(await page.locator('main .course-wave + progress').count(),3);
 await page.locator('#toggle[aria-label="暂停"]').click();
 await page.waitForFunction(()=>!document.querySelector('main .course-wave'));
 assert.equal(await page.locator('.picks [data-pick=other] progress').count(),1);
 await page.reload();
 await count(2);
 assert.equal(await button.innerText(),'继续播放');
 for(const width of [393,768,1024,1440,1920]){
  await page.setViewportSize({width,height:1000});
  const [a,b]=await page.locator('.studies .study-card').evaluateAll(cards=>cards.map(c=>c.getBoundingClientRect().toJSON()));
  assert.equal(a.top,b.top);
  assert.equal(a.width,b.width);
  assert.ok(b.left>=a.right);
  if(width>=1024)assert.ok(await page.locator('.studies').evaluate(s=>s.scrollWidth<=s.clientWidth+1));
 }
 async function mark(id){
  await page.locator('.studies [data-row='+id+'] .episode-options').click();
  await page.locator('.studies :popover-open .row-action').click();
 }
 await mark('other1');
 await count(1);
 await page.locator('.studies.single').waitFor();
 for(const id of ['e5','e6','e30','e31'])await mark(id);
 await count(0);
 assert.equal(await page.locator('.studies').count(),0);
 assert.equal(await button.innerText(),'重新播放');
 assert.ok(await page.locator('audio').evaluate(a=>a.paused));
 // 在学课程始终排成一行，首页最多显示最近十门。
 for(let n=1;n<=11;n++){
  await page.evaluate(async i=>{
   const lib=await import('./storage.mjs');
   await lib.saveProgress('track'+i,{seriesId:'study'+i,position:8,modified:Date.now()},'study');
  },n);
  await page.reload();
  await count(Math.min(10,n));
  if(n===11){
   const ids=await page.locator('.study-card').evaluateAll(cards=>cards.map(c=>c.dataset.study));
   assert.deepEqual(ids,Array.from({length:10},(_,i)=>'study'+(11-i)));
   assert.ok(await page.evaluate(async()=> (await (await import('./storage.mjs')).recentProgress()).some(p=>p.seriesId==='study1')));
  }
  if(n<3)continue;
  const layouts=n===11?[[393,1],[768,2],[1024,2],[1152,3],[1280,3],[1366,3],[1440,4],[1920,4]]:[[393,1],[1440,4]];
  for(const [width,columns] of layouts){
   await page.setViewportSize({width,height:1000});
   const boxes=await page.locator('.studies .study-card').evaluateAll(cards=>cards.map(c=>c.getBoundingClientRect().toJSON()));
   for(const [i,box] of boxes.entries()){
    assert.equal(box.top,boxes[0].top);
    if(i)assert.ok(box.left>=boxes[i-1].right);
   }
   const right=await page.locator('.studies').evaluate(s=>s.getBoundingClientRect().right);
   assert.equal(boxes.filter(b=>b.right<=right+1).length,Math.min(n,columns));
   const first=page.locator('.study-card').first();
   // 切换宽度时可能触发滚动锚定，在同一布局帧读取三个位置。
   const [caption,play,menu]=await first.evaluate(card=>['.study-info','.home-play','.episode-options']
    .map(selector=>card.querySelector(selector).getBoundingClientRect().toJSON()));
   assert.ok(play.y>=caption.y+caption.height-1,JSON.stringify({width,n,caption,play,menu}));
   assert.ok(Math.abs(play.x-caption.x)<1);
   assert.ok(Math.abs(play.y-menu.y)<1 && Math.abs(menu.x-play.x-play.width-2)<1);
   if(n===11){
    assert.ok(await page.locator('.studies').evaluate(s=>{
     s.scrollLeft=s.scrollWidth;
     const visible=s.lastElementChild.getBoundingClientRect().right<=s.getBoundingClientRect().right+1;
     s.scrollLeft=0;
     return visible;
    }));
   }
  }
 }
 await page.goto(url+'#recent');
 await page.locator('.page-head .danger').click();
 await page.locator('#confirm [value=ok]').click();
 await page.getByText('暂无收听记录').waitFor();
 await page.goto(url);
 await page.locator('.updates').waitFor();
 await count(0);
 assert.ok(await page.locator('audio').evaluate(a=>a.paused));
 console.log('home 0–11 courses, single row of up to 10, reload, completion and horizontal scroll ok');
}
async function run(browser,checkGaps=false,checkHome=false){
 const data=structuredClone(raw);
 if(checkHome){
  data.categories[0].series[1].updatedAt=Math.floor(Date.now()/1000)-14*86400;
  for(let i=1;i<=11;i++)data.categories[0].series.push({...other,id:'study'+i,title:i===1?'长课程名称'.repeat(16):'续播课程'+i,
   updatedAt:i===1?Math.floor(Date.now()/1000)-60*86400:0,
   episodes:[{...other.episodes[0],id:'track'+i}]});
  data.featured=data.categories[0].series.map(s=>({seriesId:s.id,title:s.title}));
  data.categories.push({id:'empty',name:'暂无内容',series:[]},
   {id:'extra',name:'另一个分类',series:[{...other,id:'more',episodes:[{...other.episodes[0],id:'more1'}]}]});
 }
 const context=await browser.newContext();
 context.setDefaultTimeout(8000);
 const errors=[];
 context.on('page',page=>page.on('pageerror',error=>{errors.push(error.message);console.error(error);}));
 await context.addInitScript(useLocalAudio);
 if(!checkHome&&!checkGaps)await context.addInitScript(()=>{
  const session=navigator.mediaSession;
  if(!session)return;
  const prototype=Object.getPrototypeOf(session);
  const register=prototype.setActionHandler;
  window.mediaActions=new Map();
  prototype.setActionHandler=function(name,handler){
   register.call(this,name,handler);
   window.mediaActions.set(name,handler);
  };
 });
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
 },data);
 await context.route('https://**/*',route=>{
  const request=route.request();
  const path=new URL(request.url()).pathname;
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
  if(request.method()==='OPTIONS')return route.fulfill({headers});
  if(path==='/domains.json')return route.fulfill({headers,json:{domains:['https://zbfw.org']}});
  if(path==='/index.json')return route.fulfill({headers:{...headers,etag:'"v1"'},json:data});
  return route.fulfill({headers,json:{enabled:false}});
 });
 const page=await context.newPage();
 if(checkHome){
  try{await verifyHome(page);assert.deepEqual(errors,[]);}
  finally{await context.close();}
  return;
 }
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
 const waitFav=async(p,on)=>{
  const button=p.locator('.series-info button[aria-pressed='+on+']');
  await button.waitFor({state:'attached'});
  assert.equal(await button.getAttribute('aria-label'),on?'取消收藏':'收藏');
 };
 await page.goto(url+'#series/series');
 await waitFav(page,true);
 assert.equal(await page.locator('#sidebar [aria-current=page]').getAttribute('data-nav'),'home');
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
 if(!checkGaps)await verifyCourseSidebar(page);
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
 assert.equal(await page.locator('#sidebar [aria-current=page]').getAttribute('data-nav'),'search');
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
 // 缓冲时三个入口同步加载，保留主键已有进度，恢复时继续显示声波。
 await page.evaluate(()=>audio.dispatchEvent(new Event('waiting')));
 assert.equal(await primary.locator('.loading').count(),1);
 assert.equal(await page.locator('#toggle .loading').count(),1);
 assert.equal(await page.locator('[data-episode="e5"] > .loading').count(),1);
 assert.equal(await primary.locator('progress').count(),1);
 assert.equal(await primary.getAttribute('aria-label'),'正在加载，点按暂停');
 await page.evaluate(()=>audio.dispatchEvent(new Event('playing')));
 await checkPlaying('e5');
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
 if(!checkHome&&!checkGaps){
  const start=await page.evaluate(()=>{document.querySelector('main').focus();return audio.currentTime;});
  for(const [key,delta] of [['Shift+ArrowRight',30],['Shift+ArrowLeft',15],['Shift+ArrowLeft',0]]){
   await page.keyboard.press(key);
   await page.waitForFunction(()=>!audio.seeking);
   assert.ok(Math.abs(await page.evaluate(()=>audio.currentTime)-start-delta)<0.1,key);
  }
  await page.keyboard.press('Space');
  await page.waitForFunction(()=>!audio.paused);
  await page.keyboard.press('Space');
  await page.waitForFunction(()=>audio.paused);
  const beforeSlash=page.url();
  await page.keyboard.press('/');
  assert.equal(page.url(),beforeSlash);
  await search.click();
  await field.waitFor();
  const pausedAt=await page.evaluate(()=>audio.currentTime);
  await field.fill('课程名');
  await field.press('Space');
  await field.press('Shift+ArrowLeft');
  await field.press('/');
  assert.equal(await field.inputValue(),'课程名/');
  assert.deepEqual(await page.evaluate(()=>[audio.paused,audio.currentTime]),[true,pausedAt]);
  await page.locator('main').focus();
  await page.keyboard.press('Shift+Enter');
  await page.waitForURL('**/#series/series');
  await primary.locator('progress').waitFor();
  console.log('keyboard shortcuts ok');
 }
 if(!checkHome&&!checkGaps&&await page.evaluate(()=>!!navigator.mediaSession)){
  const src=await page.evaluate(()=>audio.currentSrc);
  const start=await page.evaluate(()=>audio.currentTime);
  for(const [action,offset] of [['nexttrack',30],['previoustrack',15],['seekbackward',0],['seekforward',30],['previoustrack',15],['previoustrack',0]]){
   await page.waitForFunction(()=>!audio.seeking);
   await page.evaluate(name=>{
    const handler=window.mediaActions.get(name);
    if(!handler)throw new Error('未注册 '+name+'，当前有 '+[...window.mediaActions.keys()]);
    handler({action:name});
   },action);
   await page.waitForFunction(()=>!audio.seeking);
   const actual=await page.evaluate(()=>[audio.currentTime,audio.paused,audio.currentSrc]);
   assert.ok(Math.abs(actual[0]-start-offset)<0.1,action+' 跳转秒数');
   assert.deepEqual(actual.slice(1),[true,src]);
  }
  console.log('media actions ok');
 }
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
 const balance=page.locator('#audio-balance'),voice=page.locator('#audio-voice');
 assert.equal(await balance.isChecked(),false);
 assert.equal(await page.getByRole('switch',{name:'音量均衡'}).count(),1);
 const box=await balance.boundingBox();
 assert.ok(box.width>box.height,'音量均衡显示为滑动开关');
 await balance.press('Space');
 assert.equal(await balance.isChecked(),true);
 await balance.press('Space');
 assert.equal(await balance.isChecked(),false);
 assert.equal(await voice.count(),0);
 await balance.check();
 await page.evaluate(()=>localStorage.setItem('zbfw.pwa.audio.voice','true'));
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
 assert.equal(await balance.isChecked(),true);
 assert.equal(await voice.count(),0);
 await balance.uncheck();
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
  await run(browser,false,true);
  await run(browser);
  await run(browser,true);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
