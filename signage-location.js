/* Most-near station selection. Coordinates stay in memory, never sent or saved. */
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.SignageLocation=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const MAX_ACCURACY=100,INTERVALS=Object.freeze([1,3,5,10,15]),DEFAULT_MINUTES=10,MERGED='cityhall_merged',CITY=new Set(['38','45']);
const valid=(lat,lon)=>Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180;
function distance(a,b){
 if(!valid(a.latitude,a.longitude)||!valid(b.latitude,b.longitude))throw Error('座標不正');
 const r=Math.PI/180,dLat=(b.latitude-a.latitude)*r,dLon=(b.longitude-a.longitude)*r;
 const v=Math.sin(dLat/2)**2+Math.cos(a.latitude*r)*Math.cos(b.latitude*r)*Math.sin(dLon/2)**2;
 return 6371000*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,v))));
}
function choose(stops,position,panels,merge=true){
 const p=position?.coords??position??{},accuracy=p.accuracy;
 const result=(reason,extra={})=>({reason,...extra});
 if(!valid(p.latitude,p.longitude)||!Number.isFinite(accuracy)||accuracy<0)return result('invalid');
 if(accuracy>MAX_ACCURACY)return result('accuracy',{accuracy});
 const physical=stops.filter(s=>s.no!==MERGED&&valid(s.latitude,s.longitude));
 if(physical.length!==39||new Set(physical.map(s=>s.no)).size!==39)return result('master',{accuracy});
 const grouped=new Map();
 for(const s of physical){
  const no=merge&&CITY.has(s.no)?MERGED:s.no,name=no===MERGED?'市役所（統合）':s.name,meters=distance(p,s);
  if(!grouped.has(no)||meters<grouped.get(no).meters)grouped.set(no,{no,name,meters});
 }
 const [first,second]=[...grouped.values()].sort((a,b)=>a.meters-b.meters||a.no.localeCompare(b.no));
 const extra={candidate:first,accuracy,gap:second.meters-first.meters};
 if(first.no===panels[0]?.stop)return result('same',extra);
 if(extra.gap<=2*accuracy)return result('ambiguous',extra);
 if(panels.slice(1).some(x=>x.stop===first.no))return result('duplicate',extra);
 return result('switch',{...extra,stop:first.no});
}
// Browser location request cannot be cancelled directly. Abort and a hard timeout
// discard late callbacks, so a disabled/reconfigured panel never switches later.
function requestPosition(geo,signal,{setTimer=setTimeout,clearTimer=clearTimeout}={}){
 return new Promise((resolve,reject)=>{
  if(!geo?.getCurrentPosition){reject(Error('位置情報非対応'));return;}
  let done=false,timer;
  const finish=(ok,value)=>{if(done)return;done=true;clearTimer(timer);signal?.removeEventListener('abort',abort);ok?resolve(value):reject(value);};
  const abort=()=>finish(false,Object.assign(Error('中断'),{name:'AbortError'}));
  if(signal?.aborted){abort();return;}
  signal?.addEventListener('abort',abort,{once:true});
  timer=setTimer(()=>finish(false,Error('位置情報取得タイムアウト')),25000);
  try{
   geo.getCurrentPosition(v=>finish(true,v),e=>finish(false,Error(({1:'位置情報が許可されていません',2:'位置情報を取得できません',3:'位置情報取得タイムアウト'})[e.code]??'位置情報取得失敗')),{enableHighAccuracy:true,maximumAge:0,timeout:20000});
  }catch(e){finish(false,e);}
 });
}
function createTracker({getPosition,onPosition,onStatus=()=>{},setTimer=setTimeout,clearTimer=clearTimeout}){
 let config={auto:false,manual:false,minutes:DEFAULT_MINUTES},active=null,timer=null,disposed=false;
 function clear(){if(timer!==null)clearTimer(timer);timer=null;}
 function cancel(){if(active){const prev=active;active=null;prev.controller.abort();}}
 function schedule(immediate=false){
  clear();if(disposed||!config.auto||active)return;
  timer=setTimer(()=>{timer=null;start('auto');},immediate?0:config.minutes*60000);
 }
 function start(kind){
  if(disposed||!config[kind])return false;
  clear();
  if(active){if(kind==='manual'&&active.kind==='auto')active.kind='manual';return true;}
  const job={controller:new AbortController(),kind};active=job;
  onStatus({reason:'fetching'});
  let p;try{p=getPosition(job.controller.signal);}catch(e){p=Promise.reject(e);}
  Promise.resolve(p).then(pos=>{
   if(active!==job||job.controller.signal.aborted||!config[job.kind])return;
   onPosition(pos,job.kind);
  }).catch(e=>{
   if(active===job&&!job.controller.signal.aborted)onStatus({reason:'failure',message:e?.message??'位置情報取得失敗'});
  }).finally(()=>{
   if(active!==job)return;
   active=null;schedule();
  });
  return true;
 }
 function configure(patch,{reset=false}={}){
  if(disposed)return;
  const old=config;config={...config,...patch};
  if(!INTERVALS.includes(config.minutes))throw Error('位置情報取得間隔不正');
  if(reset||active&&!config[active.kind])cancel();
  if(!config.auto){clear();return;}
  if(reset||!old.auto||old.minutes!==config.minutes||!active&&timer===null)schedule(reset||!old.auto);
 }
 function dispose(){disposed=true;clear();cancel();}
 return {configure,manual:()=>start('manual'),dispose};
}
return {MAX_ACCURACY,INTERVALS,DEFAULT_MINUTES,distance,choose,requestPosition,createTracker};
});
