/* モバイルサイネージ用機械式表示。DOMに描画する前の遷移ロジックは単体試験可能。 */
(function(root,factory){
  const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.SignageMotion=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const ROLL=Object.freeze(['|','1|赤迫','1|崇福寺','2|赤迫','2|浦上車庫','2|蛍茶屋','3|赤迫','3|蛍茶屋','3|浦上車庫','4|崇福寺','4|蛍茶屋','5|石橋','5|蛍茶屋','|新地中華街','|浦上車庫','|赤迫','|長崎駅前','|石橋','|スタジアムシティノース','|スタジアムシティサウス','|回送','|貸切','|試運転','|西浜町','|大浦海岸通','|教習車']);
const ALIASES={'SCノース':'スタジアムシティノース','SCサウス':'スタジアムシティサウス','ﾒﾃﾞｨｶﾙC':'メディカルセンター'};
const PLACES=['大橋','岩屋橋','浦上駅前','茂里町','SCノース','SCサウス','八千代町','長崎駅前','五島町','大波止','出島','新地中華街','浜町ｱｰｹｰﾄﾞ','ﾒﾃﾞｨｶﾙC','桜町','めがね橋'];
const SPLITS={'\uE000':['到',0],'\uE001':['到',1],'\uE002':['着',0],'\uE003':['着',1],'\uE004':['折',0],'\uE005':['折',1],'\uE006':['返',0],'\uE007':['返',1]};
function labelUnits(value){
 return Math.max(1,Array.from(String(value??'')).reduce((sum,ch)=>sum+(/[\u0000-\u007f\uff61-\uff9f]/.test(ch)?0.58:1),0));
}
const stripKey=(course,destination)=>String(course||'')+'|'+(ALIASES[destination]||destination||'');
function rollFrames(from,to){
 if(from===to)return [];
 const a=ROLL.indexOf(from),b=ROLL.indexOf(to);
 if(a<0||b<0)return null; // 不一致の幕を代用しない
 const step=a<b?1:-1, frames=[];
 for(let i=a+step;;i+=step){frames.push(ROLL[i]);if(i===b)break;}
 return frames;
}
function digitFrames(old,next,force=false){
 if(old===next&&!force)return [];
 const numeric=/^\d$/;
 if(numeric.test(next)&&numeric.test(old)){
  const a=Number(old),b=Number(next),distance=(b-a+10)%10+10;
  return Array.from({length:distance},(_,i)=>String((a+i+1)%10));
 }
 if(numeric.test(next)){const n=Number(next);return Array.from({length:n+11},(_,i)=>String(i%10));}
 if(numeric.test(old)){return [...Array.from({length:10},(_,i)=>String((Number(old)+i+1)%10)),next];}
 if(old!==next||force)return [...'0123456789',next];
 return [];
}
function placeFrames(old,next,force=false){
 if(old===next&&!force)return [];
 if(!next)return [next];
 return [...PLACES.slice(0,12),next];
}
function timeTokens(text){
 if(text==='到着')return ['\uE000','\uE001',':','\uE002','\uE003'];
 if(text==='折返')return ['\uE004','\uE005',':','\uE006','\uE007'];
 if(!text)return [' ',' ',':',' ',' '];
 const m=/^(\d{1,2}|--):(\d{2}|--)$/.exec(text);
 if(!m)return ['-','-',':','-','-'];
 const hour=m[1]==='--'?'--':String(Number(m[1])).padStart(2,' ');
 return [...hour,':',...m[2]];
}
function carTokens(no){return Array.from(String(no||'').padStart(4,' ').slice(-4));}
function presentation(model){
 return {stopName:model.stopName,groups:model.groups.map(g=>({direction:g.direction,label:g.label,slots:g.slots.map(s=>s.empty?{empty:true,time:'',destination:'',course:0,trainNo:'',currentLocation:'',lowFloor:false}:{empty:false,time:s.time,destination:s.destination,course:s.course,trainNo:s.trainNo,currentLocation:s.currentLocation,lowFloor:s.lowFloor})}))};
}
const sig=v=>JSON.stringify(v);
function compatible(a,b){return !!a&&a.groups.length===b.groups.length&&a.groups.every((g,i)=>g.direction===b.groups[i].direction);}
function abortError(){return Object.assign(Error('animation aborted'),{name:'AbortError'});}
function check(signal){if(signal.aborted)throw abortError();}
async function sequence(frames,step,signal){
 for(const f of frames){check(signal);await step(f,signal);check(signal);}
}
// 進行中の演出は最後まで実行し、次に最新の一件のみ。休止・OFFの際は即座に確定画面へ。
function createQueue({draw,transition,onActivity=()=>{}}){
 let current=null,active=null,pending=null,disposed=false;
 function settle(target){current=target;draw(target);}
 function stop(target){
  pending=null;if(active){active.abort();active=null;onActivity(false);}
  settle(target);
 }
 function publish(target,{enabled=true,force=false,cause='silent'}={}){
  if(disposed)return;
  if(!enabled){stop(target);return;}
  if(!current||!compatible(current,target)){stop(target);return;}
  if(active){
   if(pending&&sig(pending.target)===sig(target)){pending.force=pending.force||force;if(cause!=='silent')pending.cause=cause;}
   else pending={target,force,cause};
   return;
  }
  if(sig(current)===sig(target)&&!force)return;
  const token=new AbortController(),from=current;active=token;onActivity(true);
  Promise.resolve().then(()=>{check(token.signal);return transition(from,target,token.signal,force,cause);})
   .catch(()=>{token.abort();}).finally(()=>{
    if(disposed||active!==token)return;
    active=null;settle(target);onActivity(false);
    const next=pending;pending=null;if(next)publish(next.target,{force:next.force,cause:next.cause});
   });
 }
 function dispose(){disposed=true;pending=null;if(active){active.abort();active=null;onActivity(false);}}
 return {publish,dispose,active:()=>!!active};
}
function createPanel(doc,panel,{sound}={}){
 const role=r=>panel.querySelector('[data-panel-role='+r+']');
 const title=role('stop-title'), board=role('board');
 const elem=(tag,cls,text)=>{const e=doc.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
 let refs=null,speed=7;
 function glyph(text){
  const e=elem('span','flap-glyph');
  if(SPLITS[text]){const [kanji,half]=SPLITS[text];e.textContent=kanji;e.classList.add('split-'+half);}
  else{
   const chars=Array.from(text||'');
   e.style.setProperty?.('--glyph-units',String(labelUnits(text)));
   if(chars.length>=2&&chars.length<=4){e.dataset.count=String(chars.length);for(const c of chars)e.append(elem('span','',c));}
   else e.textContent=text||'\u00a0';
   if(chars.length>7)e.style.setProperty?.('--glyph-scale',String(700/chars.length)+'%');
  }
  return e;
 }
 function half(text,side,extra=''){
  const h=elem('span','flap-half '+side+(extra?' '+extra:''));h.append(glyph(text));return h;
 }
 function staticFlap(el,text){
  el.replaceChildren(half(text,'top'),half(text,'bottom'));
  el.dataset.value=text;
 }
 function flap(text,cls=''){
  const el=elem('span','flap-cell '+cls);staticFlap(el,text);return el;
 }
 function clock(text){
  const el=elem('div','motion-time');el.setAttribute('aria-label',text||'');
  const cs=[];
  timeTokens(text).forEach((v,i)=>{if(i===2)el.append(elem('span','fixed-colon',':'));else{const c=flap(v,'digit');el.append(c);cs.push(c);}});
  return {el,cs};
 }
 function wheelchair(show){
  const e=elem('span','motion-wheel'+(show?'':' empty'));
  e.setAttribute('aria-label',show?'低床車両':'');
  if(show){
    const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    const c=doc.createElementNS(ns,'circle');c.setAttribute('cx','12');c.setAttribute('cy','4');c.setAttribute('r','2');c.setAttribute('fill','currentColor');
    const p=doc.createElementNS(ns,'path');p.setAttribute('d','M11 7l1 7h5l3 5m-8-9h5M9 11a6 6 0 1 0 6 9');p.setAttribute('fill','none');p.setAttribute('stroke','currentColor');p.setAttribute('stroke-width','2');p.setAttribute('stroke-linecap','round');p.setAttribute('stroke-linejoin','round');
    svg.append(c,p);e.append(svg);
  }
  return e;
 }
 function car(slot){
  const row=elem('div','motion-car');const cells=carTokens(slot.trainNo).map(v=>flap(v,'digit'));row.append(...cells,elem('span','fixed-suffix','号'),wheelchair(slot.lowFloor));
  return {row,cells};
 }
 function rollFace(key){
  const [route,name]=key.split('|'),special=route==='3'&&name==='浦上車庫';
  const cell=elem('div','roll-face route-face-'+(route||'none')+(special?' roll-special':'')+(key==='|'?' roll-blank':''));
  if(route)cell.append(elem('span','roll-route',route));
  const text=elem('span','roll-dest');
  // 長い行き先も略称に置き換えず、幕の正式名称を表示する。
  if(name.length>=2&&name.length<=5){text.classList.add('spaced');for(const ch of name)text.append(elem('span','',ch));}
  else {text.textContent=name;}
  if(name.length>5)text.classList.add('long');
  cell.append(text);return cell;
 }
 function staticRoll(el,key){el.replaceChildren(rollFace(key));el.dataset.value=key;}
 function draw(data){
  title.classList.add('motion-title');title.replaceChildren();
  const tf=flap(data.stopName,'station-flap');title.append(tf);title.setAttribute('aria-label',data.stopName);
  refs={title:tf,groups:[],headings:[]};board.replaceChildren();
  for(const g of data.groups){
   const section=elem('section','direction'),heading=elem('h3','direction-title',g.label),row=elem('div','trains');
   const groupRefs=[];
   for(const s of g.slots){
    const t=elem('div','train motion-train'),time=clock(s.time),roll=elem('div','roll-window'),
      key=stripKey(s.course,s.destination),cr=car(s),location=flap(s.currentLocation||'','location-flap');
    staticRoll(roll,key);roll.setAttribute('aria-label',s.destination?(s.course?s.course+'号系統 ':'')+s.destination:'');
    const bottom=elem('div','train-bottom motion-bottom');bottom.append(cr.row,location);
    t.append(time.el,roll,bottom);row.append(t);
    groupRefs.push({time,roll,car:cr,location});
   }
   refs.groups.push(groupRefs);refs.headings.push(heading);section.append(heading,row);board.append(section);
  }
  if(!data.groups.length)board.append(elem('p','', '選択方向の表示対象がありません。'));
 }
 function wait(ms,signal){
  check(signal);
  return new Promise((resolve,reject)=>{
   const done=()=>{signal.removeEventListener('abort',abort);resolve();};
   const timer=setTimeout(done,ms);
   function abort(){clearTimeout(timer);signal.removeEventListener('abort',abort);reject(abortError());}
   signal.addEventListener('abort',abort,{once:true});
  });
 }
 async function play(el,frames,options,signal){
  check(signal);
  if(typeof el.animate!=='function'){await wait(options.duration+(options.delay||0),signal);return;}
  const animation=el.animate(frames,options);
  let timer,abort;
  // A cancelled or stalled Web Animation must not retain the motor token.
  // Resolve a finished-looking frame after a small safety margin even if
  // the browser does not deliver the finished promise correctly.
  const interrupted=new Promise((_,reject)=>{abort=()=>{try{animation.cancel();}catch{}reject(abortError());};});
  const fallback=new Promise(resolve=>{timer=setTimeout(()=>{try{animation.finish();}catch{}resolve();},Number(options.duration||0)+Number(options.delay||0)+250);});
  signal.addEventListener('abort',abort,{once:true});
  try{await Promise.race([animation.finished,fallback,interrupted]);check(signal);}
  finally{clearTimeout(timer);signal.removeEventListener('abort',abort);if(signal.aborted)try{animation.cancel();}catch{}}
 }
 async function flapStep(el,next,signal,cause){
  const old=el.dataset.value??'';
  if(old===next)return;
  // 下半分の旧表示を固定し、上半分が軸で反転してから新しい下半分に切り替える。
  const up=half(old,'top','moving-top'),down=half(next,'bottom','moving-bottom');
  el.replaceChildren(half(next,'top'),half(old,'bottom'),up,down);
  await Promise.all([
    play(up,[{transform:'rotateX(0deg)'},{transform:'rotateX(-90deg)'}],{duration:500/speed,easing:'linear',fill:'forwards'},signal),
    play(down,[{transform:'rotateX(90deg)'},{transform:'rotateX(0deg)'}],{duration:500/speed,delay:500/speed,easing:'linear',fill:'both'},signal)
  ]);
  check(signal);staticFlap(el,next);sound?.tick(cause);
 }
 async function rollStep(el,next,signal){
  const old=el.dataset.value??'|',a=ROLL.indexOf(old),b=ROLL.indexOf(next);
  const positive=b>a,track=elem('div','roll-track');
  track.append(rollFace(positive?old:next),rollFace(positive?next:old));el.replaceChildren(track);
  await play(track,positive?[{transform:'translateY(0)'},{transform:'translateY(-50%)'}]:[{transform:'translateY(-50%)'},{transform:'translateY(0)'}],{duration:1667,easing:'linear',fill:'forwards'},signal);
  check(signal);staticRoll(el,next);
 }
 async function transition(a,b,signal,force,cause){
  if(!refs)return;
  const jobs=[],rollEnds=new Set(),endMotion=sound?.beginMotion(cause,signal)||(()=>{});
  const put=(el,frames,step)=>{if(frames.length){
   if(step===rollStep){
    const endRoll=sound?.beginRoll(cause,signal)||(()=>{});
    rollEnds.add(endRoll);
    jobs.push(sequence(frames,v=>step(el,v,signal),signal).finally(()=>{endRoll();rollEnds.delete(endRoll);}));
   }
   else jobs.push(sequence(frames,v=>step(el,v,signal,cause),signal));
  }};
  try{
  // Fixed direction headers change as soon as this target's motion starts.
  b.groups.forEach((g,i)=>{if(refs.headings[i])refs.headings[i].textContent=g.label;});
  put(refs.title,placeFrames(a.stopName,b.stopName,force),flapStep);
  b.groups.forEach((g,i)=>g.slots.forEach((s,j)=>{
   const prev=a.groups[i].slots[j],r=refs.groups[i][j];
   const old=timeTokens(prev.time).filter((_,i)=>i!==2),next=timeTokens(s.time).filter((_,i)=>i!==2);
   r.time.cs.forEach((c,k)=>put(c,digitFrames(old[k],next[k]),flapStep));
   carTokens(s.trainNo).forEach((v,k)=>put(r.car.cells[k],digitFrames(carTokens(prev.trainNo)[k],v),flapStep));
   put(r.location,placeFrames(prev.currentLocation,s.currentLocation),flapStep);
   const to=stripKey(s.course,s.destination),from=stripKey(prev.course,prev.destination),frames=rollFrames(from,to);
   if(frames===null)staticRoll(r.roll,to);else put(r.roll,frames,rollStep);
   // 低床マークは固定表示部なので、最終コマ確定時に変更する。
  }));
  await Promise.all(jobs);check(signal);
  }finally{
    for(const endRoll of rollEnds)endRoll();
    endMotion();
    // Also observe outstanding rejections if setup itself threw.
    void Promise.allSettled(jobs);
  }
 }
 const queue=createQueue({draw,transition,onActivity:moving=>panel.classList.toggle('animating',moving)});
 return {publish(model,{enabled=true,animate=true,force=false,flapSpeed=7,cause='silent'}={}){
   speed=Math.max(3,Math.min(10,flapSpeed));queue.publish(presentation(model),{enabled:enabled&&animate,force,cause});
 },dispose(){queue.dispose();title.classList.remove('motion-title');title.removeAttribute('aria-label');}};
}
return {ROLL,SPLITS,labelUnits,stripKey,rollFrames,digitFrames,placeFrames,timeTokens,carTokens,presentation,createQueue,sequence,createPanel};
});
