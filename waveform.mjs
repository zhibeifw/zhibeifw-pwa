import {listeningOutput} from './listening.mjs';
import {waveform} from './assets/design.mjs';

// AnalyserNode 使用 Blackman 窗。补偿窗函数平均功率和单边频谱，和原生端的 2/N 归一化保持一致。
const amplitudeScale=2/Math.sqrt(0.42**2+(0.5**2+0.08**2)/2);
// Web Audio 给出每个频点的分贝值，先合并同一帧内各频段的能量。
export function spectrumLevels(bins,sampleRate){
 const energy=[0,0,0,0];
 const step=sampleRate/(bins.length*2);
 for(let i=1;i<bins.length;i++){
  const hz=i*step;
  const band=hz<250?0:hz<1000?1:hz<4000?2:3;
  energy[band]+=10**(bins[i]/10);
 }
 return energy.map(power=>Math.min(1,Math.sqrt(power)*amplitudeScale*waveform.spectrumGain)**waveform.spectrumExponent);
}

export function courseWaveform(audio,refresh){
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let context,analyser,bins,frame,disabled=false,output;
 let balance=false;
 function configure(level){
  balance=level;
  if(output)output(balance);
  else if(!audio.paused && balance)start();
 }
 // 主键与当前单集可以同时出现。共用一次频谱采样，离开视口后停止绘制。
 const visible=new Set();
 const observer=new IntersectionObserver(entries=>{
  for(const entry of entries){
   if(entry.isIntersecting)visible.add(entry.target);
   else visible.delete(entry.target);
  }
  cancelAnimationFrame(frame);
  draw();
 });
 function marker(){
  const mark=document.createElement('span');
  mark.className='course-wave';
  mark.setAttribute('aria-hidden','true');
  for(let i=0;i<4;i++)mark.appendChild(document.createElement('span'));
  observer.observe(mark);
  return mark;
 }
 const marks={course:marker(),episode:marker(),pick:marker()};
 function draw(){
  if(!visible.size || audio.paused || reduced.matches || context?.state!=='running')return;
  analyser.getFloatFrequencyData(bins);
  const levels=spectrumLevels(bins,context.sampleRate);
  for(const mark of visible){
   levels.forEach((level,i)=>mark.children[i].style.height=(level*100)+'%');
  }
  frame=requestAnimationFrame(draw);
 }

 function connect(){
  if(context.state==='running' && !analyser && !disabled){
   try{
    const meter=context.createAnalyser();
    meter.fftSize=1024;
    meter.smoothingTimeConstant=0;
    bins=new Float32Array(meter.frequencyBinCount);
    const source=context.createMediaElementSource(audio);
    try{
     output=listeningOutput(context,source);
     output(balance);
    }catch{
     // 音效不可用时，保留原声和频谱。
     output=null;
     source.disconnect();
     source.connect(context.destination);
    }
    source.connect(meter);
    analyser=meter;
   }catch{disabled=true;}
  }
  refresh();
 }
 function start(){
  if(!context && (disabled || (reduced.matches && !balance) || !window.AudioContext))return;
  try{
   if(!context){
    context=new AudioContext();
    context.addEventListener('statechange',connect);
   }
   if(context.state==='running')connect();
   else context.resume().catch(()=>{});
  }catch{disabled=true;}
 }
 reduced.addEventListener('change',()=>{
  if(!reduced.matches && !audio.paused)start();
  refresh();
 });
 return {start,configure,indicator:slot=>analyser && context.state==='running' && !reduced.matches?marks[slot]:null};
}
