// 只在本机离线渲染，不向声卡输出，也不读取课程。
const {strict:assert}=require('node:assert');
const playwright=require('playwright');
const url=process.argv[2]||'http://127.0.0.1:49173/';
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
(async()=>{
 for(const engine of [playwright.chromium,playwright.webkit]){
  const browser=await engine.launch();
  try{
   const page=await browser.newPage();
   await page.goto(url+'health.txt');
   const result=await page.evaluate(async()=>{
    const {listeningOutput}=await import('./listening.mjs');
    async function level(hz,amplitude,balance){
     const ctx=new OfflineAudioContext(2,48000*4,48000);
     const source=ctx.createOscillator(),volume=ctx.createGain();
     source.frequency.value=hz;
     volume.gain.value=amplitude;
     source.connect(volume);
     const set=listeningOutput(ctx,volume);
     set(balance);
     source.start();
     const data=(await ctx.startRendering()).getChannelData(0);
     let power=0,peak=0;
     for(let i=0;i<data.length;i++){
      if(i>=48000*3)power+=data[i]**2;
      peak=Math.max(peak,Math.abs(data[i]));
     }
     return {rms:Math.sqrt(power/48000),peak};
    }
    return {
     dry:await level(500,.55,false),quiet:await level(500,.055,true),
     loud:await level(500,.55,true),floor:await level(300,.001,true),
     bass:await level(35,.1,false),speech:await level(2500,.1,false),
     peak:await level(2500,.995,false),both:await level(2500,.995,true),
     silence:await level(500,0,true)
    };
   });
   console.log(engine.name(),result);
   assert.ok(Math.abs(result.dry.rms-.55/Math.SQRT2)<.001);
   assert.ok(result.quiet.rms>.03 && result.loud.rms/result.quiet.rms<3);
   assert.ok(result.floor.rms<.0008 && result.silence.peak===0);
   assert.ok(Math.abs(result.speech.rms-result.bass.rms)<.001);
   assert.ok(result.peak.peak<=1 && result.both.peak<=1);
  }finally{await browser.close();}
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
