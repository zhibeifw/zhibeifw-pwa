// 每个媒体元素只接一条输出路径。开关只改变 Web Audio 节点连接，不重新加载媒体。
export function listeningOutput(context,source){
 const compressor=context.createDynamicsCompressor(),trim=context.createGain();
 compressor.threshold.value=-26;
 compressor.knee.value=8;
 compressor.ratio.value=3;
 compressor.attack.value=.004;
 compressor.release.value=.6;
 // 补偿压缩器对弱信号的自动增益，避免把底噪一起抬高。
 trim.gain.value=10**(-10.4/20);
 compressor.connect(trim);
 const input=context.createGain();
 source.connect(input);
 let previous;
 return balance=>{
  if(balance===previous)return;
  input.disconnect();
  trim.disconnect();
  if(balance){
   input.connect(compressor);
   trim.connect(context.destination);
  }else input.connect(context.destination);
  previous=balance;
 };
}
