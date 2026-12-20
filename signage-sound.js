/* Android版音源を共有。パネル数に関係なくモーター音を1系統で再生する。 */
(function(root,factory){
const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.SignageSound=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const FILES=Object.freeze({flip:'flip_click.wav',motor:'rollsign_motor.wav',button:'button_beep.wav'});
function createEngine({audioContext,fetcher,clock=Date.now,visible=()=>true}){
 let context=null,ready=null,buffers={},unlocked=false,state={animation:true,effects:true,auto:false,volume:30,button:true};
 let motor=null,flip=null,button=null,lastClick=-Infinity;
 const motionTokens=new Set(),rollTokens=new Set();
 function permitted(){return visible()&&unlocked&&state.animation&&state.effects&&state.volume>0;}
 function shouldSound(cause){return state.animation&&state.effects&&state.volume>0&&(cause==='manual'||cause==='settings'||cause==='auto'&&state.auto);}
 function stop(node){
  if(!node)return;
  // Cut the gain before stopping; do not rely on the duration of the WAV.
  try{node.gain.gain.cancelScheduledValues?.(context?.currentTime??0);node.gain.gain.value=0;}catch{}
  try{node.source.stop();}catch{}
  try{node.source.disconnect();}catch{}try{node.gain.disconnect();}catch{}
 }
 function play(kind,volume,loop=false){
  if(!context||context.state!=='running'||!buffers[kind]||!visible())return null;
  try{
   const source=context.createBufferSource(),gain=context.createGain();
   source.buffer=buffers[kind];source.loop=loop;gain.gain.value=volume;
   source.connect(gain);gain.connect(context.destination);
   const entry={source,gain};source.onended=()=>{try{source.disconnect();gain.disconnect();}catch{}if(motor===entry)motor=null;if(flip===entry)flip=null;if(button===entry)button=null;};
   source.start();return entry;
  }catch{return null;}
 }
 function syncMotor(){
  if(!permitted()||!rollTokens.size||context?.state!=='running'){stop(motor);motor=null;return;}
  if(!motor){motor=play('motor',state.volume/100,true);}
  else motor.gain.gain.value=state.volume/100;
 }
 function stopMotion(){motionTokens.clear();rollTokens.clear();stop(motor);motor=null;stop(flip);flip=null;lastClick=-Infinity;}
 function configure(patch){
  state={...state,...patch};
  if(!visible()||!state.animation||!state.effects||state.volume<=0)stopMotion();
  else{syncMotor();if(flip)flip.gain.gain.value=state.volume/100;}
  if(!state.button||!visible()){stop(button);button=null;}
 }
 function unlock(){
  try{
   if(context?.state==='running'&&unlocked&&ready)return ready;
   if(!context)context=audioContext();
   if(!context)return Promise.resolve(false);
   // 呼び出し元のタップ・クリックと同じイベント処理内で resume を開始。
   const resumed=Promise.resolve(context.resume());
   if(!ready){
    ready=Promise.all(Object.entries(FILES).map(async([kind,file])=>{
     try{const res=await fetcher(file);if(!res.ok)throw Error();const data=await res.arrayBuffer();buffers[kind]=await context.decodeAudioData(data);return true;}
     catch{return false;}
    })).then(results=>{if(results.some(x=>!x))ready=null;syncMotor();return results.every(Boolean);});
   }
   return resumed.then(()=>{unlocked=visible()&&context.state==='running';syncMotor();return ready;}).catch(()=>false);
  }catch{return Promise.resolve(false);}
 }
 function beginMotion(cause,signal){
  if(!shouldSound(cause)||!visible()||signal?.aborted)return ()=>{};
  // 音源の読み込みが演出中に終わっても、その演出の動作期間にだけ再生する。
  const token={};motionTokens.add(token);
  let ended=false;
  function end(){
   if(ended)return;ended=true;motionTokens.delete(token);signal?.removeEventListener('abort',end);
   // The owning animation must never leave a looping motor behind, including
   // rejection, cancellation, or an exceptional exit from the transition.
   if(signal)for(const roll of [...rollTokens])if(roll.signal===signal)roll.end();
   if(!motionTokens.size&&signal?.aborted){stop(flip);flip=null;}
   syncMotor();
  }
  if(signal?.aborted)end();else signal?.addEventListener('abort',end,{once:true});
  return end;
 }
 function beginRoll(cause,signal){
  if(!shouldSound(cause)||!visible()||signal?.aborted)return ()=>{};
  let ended=false;
  const token={signal,end};
  function end(){if(ended)return;ended=true;rollTokens.delete(token);signal?.removeEventListener('abort',end);syncMotor();}
  rollTokens.add(token);syncMotor();
  signal?.addEventListener('abort',end,{once:true});
  return end;
 }
 function tick(cause){
  if(!shouldSound(cause)||!permitted()||!motionTokens.size||clock()-lastClick<75)return false;
  if(!buffers.flip)return false;stop(flip);flip=play('flip',state.volume/100);if(flip)lastClick=clock();return !!flip;
 }
 function beep(){
  if(!state.button||!visible())return Promise.resolve(false);
  const at=clock();
  function playNow(){if(state.button&&visible()&&unlocked&&clock()-at<750){stop(button);button=play('button',.3);return !!button;}return false;}
  if(buffers.button&&unlocked)return Promise.resolve(playNow());
  return unlock().then(playNow);
 }
 function hide(){stopMotion();stop(button);button=null;if(context&&context.state==='running')try{Promise.resolve(context.suspend()).catch(()=>{});}catch{}unlocked=false;}
 function getState(){return {unlocked,loaded:Object.keys(buffers).length,activeRolls:rollTokens.size,activeMotions:motionTokens.size,motorPlaying:!!motor};}
 return {configure,unlock,beginMotion,beginRoll,tick,beep,hide,stopMotion,getState,shouldSound};
}
return {FILES,createEngine};
});
