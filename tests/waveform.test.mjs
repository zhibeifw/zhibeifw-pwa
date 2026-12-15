import test from 'node:test';
import assert from 'node:assert/strict';
import {spectrumLevels} from '../waveform.mjs';

test('1024 点音频采样按实际采样率划分四段，边界频率属于高一段',()=>{
 const bins=new Float32Array(512).fill(-Infinity);
 assert.deepEqual(spectrumLevels(bins,32000),[0,0,0,0]);
 for(const [band,hz] of [125,250,1000,4000].entries()){
  bins.fill(-Infinity);
  // 峰值 0.1 的正弦波经 Blackman 窗后，单边总功率为 0.05² × 0.3046。
  bins[hz/31.25]=10*Math.log10(0.05**2*0.3046);
  const values=spectrumLevels(bins,32000);
  assert.ok(Math.abs(values[band]-Math.sqrt(0.5))<1e-6);
  assert.equal(values.filter(v=>v>0).length,1);
 }
});
test('各频段同时显示，限制峰值，静音帧不沿用上一帧',()=>{
 const bins=new Float32Array(512).fill(-Infinity);
 for(const i of [2,10,32,110])bins[i]=0;
 assert.deepEqual(spectrumLevels(bins,48000),[1,1,1,1]);
 bins.fill(-Infinity);
 assert.deepEqual(spectrumLevels(bins,48000),[0,0,0,0]);
});
