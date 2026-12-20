/* 基本表示＋自動更新・設定保存試験。判定処理は既存 signage-core.js に委譲。 */
(function(root,factory){
  const C=typeof module==='object'&&module.exports?require('./signage-core.js'):root.SignageCore;
  const L=typeof module==='object'&&module.exports?require('./signage-location.js'):root.SignageLocation;
  const api=factory(C,L);
  if(typeof module==='object'&&module.exports)module.exports=api;
  else {root.SignageDisplay=api;api.init(root.document);}
})(typeof globalThis!=='undefined'?globalThis:this,function(C,L){
'use strict';
const BASE='https://www.naga-den-spmap.com/api/';
const NETWORK_URL='https://www.naga-den-spmap.com/';
const TTL=600000;
const STORAGE_KEY='mobile-signage.settings.v1';
const DEFAULT=Object.freeze({stop:'27',directions:['upper','lower'],routes:[0,1,2,3,4,5],auto:true,interval:30,windows:[]});
const defaults=()=>({...DEFAULT,directions:[...DEFAULT.directions],routes:[...DEFAULT.routes],windows:[]});
const ABBR=Object.freeze({'スタジアムシティノース':'SCノース','スタジアムシティサウス':'SCサウス','メディカルセンター':'ﾒﾃﾞｨｶﾙC','浜町アーケード':'浜町ｱｰｹｰﾄﾞ'});
const abbreviation=name=>ABBR[name]||name;
function labelUnits(value){
  return Math.max(1,Array.from(String(value??'')).reduce((sum,ch)=>sum+(/[\u0000-\u007f\uff61-\uff9f]/.test(ch)?0.58:1),0));
}
function validatePanel(s){
  if(!s||!C.stopList().some(x=>x.no===s.stop))throw Error('停留場を選択してください。');
  if(!Array.isArray(s.directions)||!s.directions.length)throw Error('上段・下段の両方をOFFにはできません。');
  if(!Array.isArray(s.routes)||!s.routes.length)throw Error('系統フィルターを1つ以上ONにしてください。');
  if(s.directions.some(d=>!['upper','lower'].includes(d))||s.routes.some(n=>![0,1,2,3,4,5].includes(n)))throw Error('設定値が不正です。');
  return s;
}
function getPanels(settings){
  return settings.panels??[{stop:settings.stop,directions:settings.directions,routes:settings.routes}];
}
function validatePanels(panels){
  if(!Array.isArray(panels)||panels.length<1||panels.length>4)throw Error('パネルは1～4件にしてください。');
  const stops=new Set();
  panels.forEach((p,i)=>{
    try{validatePanel(p);}catch(err){throw Error('パネル '+(i+1)+'：'+err.message);}
    if(stops.has(p.stop))throw Error('同じ停留場は重複して設定できません。');
    stops.add(p.stop);
  });
  return panels;
}
const clonePanel=p=>({stop:p.stop,directions:[...p.directions],routes:[...p.routes]});
// Device class, not browser viewport width. Keep the decision for this page.
function isSmartphone(nav={},screen={}){
  const ua=String(nav.userAgent??''),data=nav.userAgentData;
  if(/iPad|Tablet|Kindle|Silk|PlayBook/i.test(ua))return false;
  if(/iPhone|iPod|Windows Phone|BlackBerry|BB10/i.test(ua)||data?.mobile===true)return true;
  if(/Android/i.test(ua)&&/Mobile/i.test(ua))return true;
  const side=Math.min(Number(screen.width),Number(screen.height));
  return /Android|Macintosh|Linux/i.test(ua+' '+(data?.platform??''))&&Number(nav.maxTouchPoints)>1&&Number.isFinite(side)&&side>0&&side<600;
}
function deviceSettings(settings,phone=false){
  if(!phone)return settings;
  const panel=clonePanel(getPanels(settings)[0]);
  return validateSettings({...settings,...clonePanel(panel),panels:[panel],layout:'auto'});
}
function deviceStorage(storage,phone=false){
  // Preserve older desktop/multi-panel preferences. On first phone use,
  // inherit the old settings and subsequently save to a phone-specific key.
  if(!phone)return storage;
  return {getItem:k=>storage.getItem(k+'.phone')??storage.getItem(k),setItem:(k,v)=>storage.setItem(k+'.phone',v)};
}
function addPanel(panels){
  if(panels.length>=4)throw Error('パネルは最大4件です。');
  const used=new Set(panels.map(p=>p.stop));
  const next=C.stopList().find(s=>!used.has(s.no));
  return [...panels,{stop:next.no,directions:['upper','lower'],routes:[0,1,2,3,4,5]}];
}
function validateSettings(s){
  validatePanels(getPanels(s));
  if(s.layout!==undefined&&!['auto','vertical','horizontal','grid'].includes(s.layout))throw Error('パネル配置が不正です。');
  if(typeof s.auto!=='boolean')throw Error('自動更新設定が不正です。');
  if(!Number.isInteger(s.interval)||s.interval<10||s.interval>999)throw Error('更新間隔は10～999秒の整数を指定してください。');
  validateWindows(s.windows??[]);
  if(s.animation!==undefined&&typeof s.animation!=='boolean')throw Error('演出設定が不正です。');
  if(s.flapSpeed!==undefined&&(!Number.isInteger(s.flapSpeed)||s.flapSpeed<3||s.flapSpeed>10))throw Error('フラップ速度は3～10回／秒で指定してください。');
  for(const k of ['effects','autoSound','buttonSound'])if(s[k]!==undefined&&typeof s[k]!=='boolean')throw Error('効果音設定が不正です。');
  if(s.volume!==undefined&&(!Number.isInteger(s.volume)||s.volume<0||s.volume>100||s.volume%10!==0))throw Error('効果音量は0～100の10刻みで指定してください。');
  for(const k of ['nearestAuto','nearestManual','mergeCityHall'])if(s[k]!==undefined&&typeof s[k]!=='boolean')throw Error('位置情報設定が不正です。');
  if(s.locationMinutes!==undefined&&![1,3,5,10,15].includes(s.locationMinutes))throw Error('位置情報取得間隔が不正です。');
  return s;
}
function validateWindows(windows){
  if(!Array.isArray(windows)||windows.length>10)throw Error('更新停止時間帯は10件までです。');
  for(const w of windows){
    if(!w||typeof w.enabled!=='boolean'||!Number.isInteger(w.start)||!Number.isInteger(w.end)||w.start<0||w.start>1439||w.end<0||w.end>1439)throw Error('更新停止時刻が不正です。');
    if(w.enabled&&w.start===w.end)throw Error('更新停止時間帯の開始と終了は異なる時刻を指定してください。');
  }
  return windows;
}
const JST=9*60*60*1000, DAY=86400000, MINUTE=60000;
function jstMinute(epoch){return Math.floor(((epoch+JST)%DAY+DAY)%DAY/MINUTE);}
function isPaused(windows,epoch){
  const m=jstMinute(epoch);
  return (windows??[]).some(w=>w.enabled&&(w.start<w.end?m>=w.start&&m<w.end:m>=w.start||m<w.end));
}
function nextBoundary(windows,epoch){
  const today=Math.floor((epoch+JST)/DAY)*DAY-JST;
  let next=Infinity;
  for(const w of windows??[])if(w.enabled)for(const minute of [w.start,w.end]){
    let at=today+minute*MINUTE;if(at<=epoch)at+=DAY;next=Math.min(next,at);
  }
  return next;
}
function loadSettings(storage){
  try{
    const raw=storage.getItem(STORAGE_KEY);
    if(!raw)return {settings:defaults(),warning:''};
    const parsed=JSON.parse(raw);
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error();
    const d=defaults();
    const settings={stop:parsed.stop??d.stop,directions:parsed.directions??d.directions,routes:parsed.routes??d.routes,auto:parsed.auto??d.auto,interval:parsed.interval??d.interval,windows:parsed.windows??d.windows};
    if(parsed.panels!==undefined){settings.panels=parsed.panels;validatePanels(settings.panels);Object.assign(settings,clonePanel(settings.panels[0]));}
    if(parsed.layout!==undefined)settings.layout=parsed.layout;
    if(parsed.animation!==undefined)settings.animation=parsed.animation;
    if(parsed.flapSpeed!==undefined)settings.flapSpeed=parsed.flapSpeed;
    for(const k of ['effects','autoSound','buttonSound','volume','nearestAuto','nearestManual','mergeCityHall','locationMinutes'])if(parsed[k]!==undefined)settings[k]=parsed[k];
    return {settings:validateSettings(settings),warning:''};
  }catch{return {settings:defaults(),warning:'保存済み設定を読み込めなかったため初期設定を使用します。'};}
}
// Valid URL overrides are session-local. A station/direction link opens a single stop.
function applyUrlSettings(saved,search=''){
  const q=new URLSearchParams(search),stop=q.get('stop'),dir=q.get('direction'),anim=q.get('animation');
  const hasStop=C.stopList().some(s=>s.no===stop),hasDirection=['both','upper','lower'].includes(dir),hasAnimation=['on','off'].includes(anim);
  const temporary=hasStop||hasDirection||hasAnimation;
  if(!temporary)return {settings:saved,temporary:false};
  let settings={...saved};
  if(hasStop||hasDirection){
    const panel={stop:hasStop?stop:getPanels(saved)[0].stop,directions:hasDirection&&dir!=='both'?[dir]:['upper','lower'],routes:[0,1,2,3,4,5]};
    settings={...settings,...clonePanel(panel),panels:[panel],layout:'auto',nearestAuto:false,nearestManual:false};
  }
  if(hasAnimation)settings.animation=anim==='on';
  return {settings:validateSettings(settings),temporary:true};
}
function saveSessionSettings(storage,settings,temporary=false){
  return temporary?'':saveSettings(storage,settings);
}
function displayTimeParts(time){
  const t=String(time??'');
  return /^0\d:[0-5]\d$/.test(t)?{blank:true,text:t.slice(1)}:{blank:false,text:t};
}
function normalizeTrainNo(value){
  const v=String(value??'').normalize('NFKC').trim().replace(/号$/,'').trim();
  return /^\d{1,4}$/.test(v)?String(Number(v)):null;
}
function searchVehicle(source,query,now=Date.now()){
  const no=normalizeTrainNo(query);
  if(!no||no==='0')return {state:'invalid'};
  if(!source)return {state:'unavailable'};
  const sourceTime=Date.parse(source.data?.location_data?.time);
  if(!Number.isFinite(sourceTime))return {state:'unavailable'};
  const meta={sourceTime:C.hhmm(sourceTime),snapshot:source.mode==='snapshot'};
  if(source.mode==='live'&&(now-sourceTime>TTL||now-source.at>TTL))return {state:'stale',...meta};
  let trains;try{trains=C.validateData(source.data.location_data);}catch{return {state:'unavailable',...meta};}
  const t=trains.find(x=>normalizeTrainNo(x.train_no)===no);
  if(!t)return {state:'not-found',...meta};
  const clean=v=>String(v??'').trim(),dest=clean(t.destination_name_ja);
  const route=/^[1-5]$/.test(clean(t.course))?Number(t.course):0;
  const displayCourse=route===2&&(clean(t.arriving_estimate[0]?.no)==='17'||dest==='浦上車庫')?0:route;
  const location=clean(C.STATIONS[clean(t.station_no)]||t.station_name_former||t.station_name_latter||'位置不明').split(/[（(]/)[0].trim();
  return {state:'found',...meta,vehicle:{trainNo:clean(t.train_no),course:displayCourse,destination:dest&&dest!=='null'?dest:'行き先不明',currentLocation:abbreviation(location),lowFloor:t.low_floor_flg===true}};
}
function fullscreenControl(doc){
  const root=doc.documentElement,
    modern=doc.fullscreenEnabled===true&&typeof root?.requestFullscreen==='function'&&typeof doc.exitFullscreen==='function',
    legacy=doc.webkitFullscreenEnabled===true&&typeof root?.webkitRequestFullscreen==='function'&&typeof doc.webkitExitFullscreen==='function';
  const supported=modern||legacy;
  function active(){return !!(doc.fullscreenElement||doc.webkitFullscreenElement);}
  function toggle(){
    if(!supported)return Promise.resolve(false);
    try{return Promise.resolve(active()?(modern?doc.exitFullscreen():doc.webkitExitFullscreen()):(modern?root.requestFullscreen():root.webkitRequestFullscreen())).then(()=>true);}
    catch(e){return Promise.reject(e);}
  }
  return {supported,active,toggle};
}
function saveSettings(storage,settings){
  validateSettings(settings);
  try{storage.setItem(STORAGE_KEY,JSON.stringify(settings));return '';}
  catch{return '設定を端末に保存できませんでした。';}
}
// 一つの更新処理だけを走らせる。設定変更・非表示・オフライン・再現データへの切替に対応。
function createUpdateLoop({request,onState=()=>{},clock=Date.now,setTimer=setTimeout,clearTimer=clearTimeout}){
  let config={auto:true,interval:30,visible:true,online:true,snapshot:false,windows:[]};
  let timer=null,boundaryTimer=null,deadline=null,active=null,activeManual=false,queued=false,disposed=false,paused=false;
  const eligible=()=>!disposed&&config.visible&&config.online;
  const autoAllowed=()=>eligible()&&config.auto&&!config.snapshot&&!paused;
  function state(){
    const seconds=deadline===null?null:Math.max(0,Math.ceil((deadline-clock())/1000));
    return {busy:!!active,seconds,deadline,online:config.online,visible:config.visible,auto:config.auto,snapshot:config.snapshot,paused};
  }
  function emit(){onState(state());}
  function clear(){if(timer!==null)clearTimer(timer);timer=null;deadline=null;}
  function clearBoundary(){if(boundaryTimer!==null)clearTimer(boundaryTimer);boundaryTimer=null;}
  function abort(){if(active)active.abort();queued=false;}
  function syncPause(){
    const next=isPaused(config.windows,clock()), previous=paused;
    paused=next;
    if(next&&!previous){clear();queued=false;if(active&&!activeManual)active.abort();}
    return next!==previous;
  }
  function resumeAuto(){
    if(!autoAllowed()){emit();return;}
    if(active){if(active.signal.aborted)queued=true;emit();}
    else start(false);
  }
  function armBoundary(){
    clearBoundary();
    if(disposed||!config.visible)return;
    const at=nextBoundary(config.windows,clock());
    // 停止境界で確実に切替。端末時刻変更にも60秒以内に追従。
    if(Number.isFinite(at))boundaryTimer=setTimer(()=>{
      boundaryTimer=null;
      const was=paused,changed=syncPause();
      if(changed){
        if(was&&!paused)resumeAuto();
        else emit();
      }
      armBoundary();
    },Math.min(60000,Math.max(1,at-clock())));
  }
  function pulse(){
    if(syncPause())emit();
    if(!autoAllowed()||active||deadline===null){clear();emit();return;}
    const left=deadline-clock();
    if(left<=0){clear();start(false);return;}
    emit();timer=setTimer(pulse,Math.min(left,Math.max(1,left%1000||1000)));
  }
  function schedule(){
    clear();syncPause();
    if(autoAllowed()&&!active){deadline=clock()+config.interval*1000;pulse();}
    else emit();
  }
  function start(manual,userAction=false,locationAction=userAction){
    if(syncPause())emit();
    if(!eligible()||(!manual&&!autoAllowed()))return false;
    if(active)return false;
    clear();
    if(manual)config.snapshot=false;
    const token=new AbortController();active=token;activeManual=manual;emit();
    Promise.resolve().then(()=>{if(!token.signal.aborted)return request(token.signal,{manual,paused,userAction,locationAction});}).catch(()=>{}).finally(()=>{
      if(active!==token)return;
      active=null;activeManual=false;
      if(disposed)return;
      const was=paused;syncPause();
      if((queued||was&&!paused)&&autoAllowed()){queued=false;start(false);}
      else{queued=false;schedule();}
    });
    return true;
  }
  function configure(patch,{resume=false}={}){
    const prev=config,was=paused;
    const next={...config,...patch};
    if(!Number.isInteger(next.interval)||next.interval<10||next.interval>999)throw Error('更新間隔が不正です。');
    validateWindows(next.windows);
    config=next;syncPause();armBoundary();
    if(!eligible()||config.snapshot){clear();abort();emit();return;}
    if(paused||!config.auto){clear();queued=false;emit();return;}
    if(was&&!paused||resume&&(!prev.visible||!prev.online||!prev.auto)){resumeAuto();return;}
    if(prev.interval!==config.interval||prev.auto!==config.auto||prev.snapshot!==config.snapshot||prev.visible!==config.visible||prev.online!==config.online)schedule();
    else emit();
  }
  function dispose(){disposed=true;clear();clearBoundary();abort();}
  return {start,configure,state,dispose};
}
function unpackSnapshot(raw){
  const data=raw?.data??raw;
  C.validateData(data?.location_data);
  if(!Array.isArray(data.master?.stations))throw Error('停留場マスターが不正です。');
  const time=Date.parse(raw.captured_at??data.location_data.time);
  if(!Number.isFinite(time))throw Error('保存日時を確認できません。');
  return {data,at:time,mode:'snapshot'};
}
function blankData(now){
  return {location_data:{time:new Date(now).toISOString(),datas:{}},message:null,master:null};
}
function model(source,settings,now=Date.now(),failure='',paused=false){
  validatePanel(settings);
  const hasData=!!source;
  const reference=source?.mode==='snapshot'?source.at:now;
  const stale=hasData&&source.mode==='live'&&(now-Date.parse(source.data.location_data.time)>TTL||now-source.at>TTL);
  const usable=hasData&&!stale;
  const result=C.build(usable?source.data:blankData(now),settings.stop,{now:usable?reference:now,directions:settings.directions,routes:settings.routes});
  const state=paused&&!usable?'paused':stale?'stale':failure?'error':usable?'ready':'loading';
  const emptyText=state==='paused'?'更新停止中':state==='stale'?'取得不可':state==='error'?(usable?'予定なし':'取得不可'):state==='loading'?'取得中':'予定なし';
  return {state,usable,paused,stopName:abbreviation(result.stopName),
    updated:hasData?C.hhmm(source.at):'--:--',
    message:hasData?String(source.data.message?.message||'運行情報を取得できません'):'運行情報を取得できません',
    snapshot:source?.mode==='snapshot',sourceTime:hasData?C.hhmm(Date.parse(source.data.location_data.time)):'--:--',
    groups:result.rows.map(row=>({direction:row.direction,label:row.label+(row.direction==='upper'?'（上り）':'（下り）'),slots:Array.from({length:3},(_,i)=>{
      const a=row.arrivals[i];return a?{...a,destination:abbreviation(a.destination),currentLocation:abbreviation(a.currentLocation)}:{empty:true,text:i===0?emptyText:''};
    })}))
  };
}
function models(source,settings,now=Date.now(),failure='',paused=false){
  validateSettings(settings);
  return getPanels(settings).map(p=>model(source,p,now,failure,paused));
}
async function fetchJSON(key,fetcher=fetch,signal){
  const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),10000);
  const cancel=()=>controller.abort();
  if(signal?.aborted)cancel();
  else signal?.addEventListener('abort',cancel,{once:true});
  try {
    const response=await fetcher(BASE+key,{signal:controller.signal,cache:'no-store',credentials:'omit'});
    if(!response.ok)throw Error(key+' HTTP '+response.status);
    return await response.json();
  } finally {clearTimeout(timeout);signal?.removeEventListener('abort',cancel);}
}
async function fetchData(previous,fetcher=fetch,clock=Date.now,signal){
  const keys=['location_data','message','master'];
  const rs=await Promise.allSettled(keys.map(key=>fetchJSON(key,fetcher,signal)));
  if(signal?.aborted)throw Error('更新中断');
  if(rs[0].status!=='fulfilled')throw Error('車両情報を取得できません。');
  C.validateData(rs[0].value);
  const data={location_data:rs[0].value,
    message:rs[1].status==='fulfilled'&&typeof rs[1].value?.message==='string'?rs[1].value:null,
    master:rs[2].status==='fulfilled'&&Array.isArray(rs[2].value?.stations)?rs[2].value:previous?.data?.master??null};
  const warnings=[];
  if(!data.message)warnings.push('運行メッセージ取得不可');
  if(rs[2].status!=='fulfilled'||!Array.isArray(rs[2].value?.stations))warnings.push('停留場マスター取得不可');
  return {data,at:clock(),mode:'live',warnings};
}
function init(doc){
  const $=id=>doc.getElementById(id);
  if(!C){$('status').textContent='車両判定プログラムが読み込めません。';return;}
  const win=doc.defaultView;
  const phoneMode=isSmartphone(win.navigator,win.screen);
  const storage=deviceStorage({getItem:k=>win.localStorage.getItem(k),setItem:(k,v)=>win.localStorage.setItem(k,v)},phoneMode);
  const saved=loadSettings(storage),urlSettings=applyUrlSettings(saved.settings,win.location.search);
  const temporarySettings=urlSettings.temporary;
  let settings=deviceSettings(urlSettings.settings,phoneMode),storageWarning=saved.warning,source=null,failure='',pending=null,expiryTimer=null,selectingFile=false;
  let loop, motions=[], forceMotion=false, interacted=false, locator=null,searchQuery='',navigating=false;
  if(phoneMode){
    $('station-settings-heading').textContent='停留場設定';
    $('panel-layout-settings').hidden=true;$('layout').disabled=true;
    $('add-panel').hidden=true;$('add-panel').disabled=true;$('panel-settings-help').hidden=true;
    $('location-settings-heading').textContent='位置情報設定';
    $('manual-nearest-label').textContent='手動更新時に最寄り停留場を設定';
    $('location-settings-help').textContent='取得精度100m以内かつ候補を十分に区別できる場合のみ変更します。取得失敗時は現在の停留場を維持します。更新停止時間帯・ページ非表示中は自動取得を停止します。';
  }
  const sound=win.SignageSound?.createEngine({
    audioContext:()=>{const Ac=win.AudioContext||win.webkitAudioContext;return Ac?new Ac():null;},
    fetcher:file=>win.fetch(file,{cache:'force-cache',credentials:'same-origin'}),
    visible:()=>!doc.hidden
  });
  function soundSettings(){return {animation:settings.animation??true,effects:settings.effects??true,auto:settings.autoSound??false,volume:settings.volume??30,button:settings.buttonSound??true};}
  function configureSound(){sound?.configure(soundSettings());}
  function unlockAudio(){interacted=true;sound?.unlock();}
  doc.addEventListener('pointerdown',unlockAudio,{capture:true});
  doc.addEventListener('keydown',unlockAudio,{capture:true});
  configureSound();
  const online=()=>win.navigator.onLine!==false;
  function locationStatus(r){
    const node=$('location-status');if(!node)return;
    node.hidden=!(settings.nearestAuto||settings.nearestManual);
    const a=Number.isFinite(r.accuracy)?'（精度 約'+Math.round(r.accuracy)+'m）':'';
    const phrases={fetching:'取得中…',invalid:'位置情報が不正のため現在の停留場を維持',accuracy:'精度不足のため現在の停留場を維持',master:'停留場マスター不足のため現在の停留場を維持',ambiguous:'候補を十分に区別できないため現在の停留場を維持',duplicate:'他パネルと重複するため現在の停留場を維持',same:'最寄り停留場は変更なし',switch:(phoneMode?'表示停留場を ':'パネル１を ')+(r.candidate?.name??'最寄り停留場')+' に変更',failure:(r.message??'取得失敗')+'（現在の停留場を維持）',idle:'待機中',paused:'自動取得休止中'};
    node.textContent='位置情報：'+(phrases[r.reason]??'待機中')+a;
  }
  function syncLocation(reset=false){
    const enabled=!!locator&&!doc.hidden&&loop?.state().visible!==false&&online()&&source?.mode==='live'&&!$('settings-dialog').open;
    if(!locator){if(settings.nearestAuto||settings.nearestManual)locationStatus({reason:'failure',message:'位置情報プログラム未読込'});return;}
    locator.configure({auto:enabled&&!!settings.nearestAuto&&!loop?.state().paused,manual:enabled&&!!settings.nearestManual,minutes:settings.locationMinutes??10},{reset});
    if(!settings.nearestAuto&&!settings.nearestManual)$('location-status').hidden=true;
    else if(!enabled||settings.nearestAuto&&loop?.state().paused&&!settings.nearestManual)locationStatus({reason:'paused'});
    else if(reset||!$('location-status').textContent||$('location-status').hidden||$('location-status').textContent.includes('休止中'))locationStatus({reason:'idle'});
  }
  if(L)locator=L.createTracker({
    getPosition:signal=>L.requestPosition(win.navigator.geolocation,signal),
    onStatus:locationStatus,
    onPosition:(pos,cause)=>{
      const r=L.choose(C.stopList(source?.data?.master),pos,getPanels(settings),settings.mergeCityHall??true);
      locationStatus(r);
      if(r.reason!=='switch')return;
      const panels=getPanels(settings).map(clonePanel);panels[0].stop=r.stop;
      settings=validateSettings({...settings,...clonePanel(panels[0]),panels});
      storageWarning=saveSessionSettings(storage,settings,temporarySettings);
      render(cause);
    }
  });
  function updateState(state){
    const text=state.snapshot?'再現中':!state.online?'通信なし':!state.visible?'休止中':state.busy?'更新中':state.paused?'休止中':!state.auto?'停止中':state.seconds===null?'':state.seconds+'秒';
    for(const x of doc.querySelectorAll('[data-panel-role=countdown]'))x.textContent=text;
    for(const x of doc.querySelectorAll('[data-panel-role=refresh]'))x.disabled=state.busy||!state.online||!state.visible;
  }
  const isBusy=()=>loop?.state().busy??false;
  function make(tag,text,cls){const e=doc.createElement(tag);if(text!==undefined&&text!==null)e.textContent=text;if(cls)e.className=cls;return e;}
  function wheel(){
    const outer=make('span',null,'wheelchair');outer.setAttribute('aria-label','低床車両');
    // 絵文字のOS依存色を避け、文字と同じ白で車椅子マークを表示。
    const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    const circle=doc.createElementNS(svg.namespaceURI,'circle');circle.setAttribute('cx','12');circle.setAttribute('cy','4');circle.setAttribute('r','2');circle.setAttribute('fill','currentColor');svg.append(circle);
    const p=doc.createElementNS(svg.namespaceURI,'path');p.setAttribute('d','M11 7l1 7h5l3 5m-8-9h5M9 11a6 6 0 1 0 6 9');p.setAttribute('fill','none');p.setAttribute('stroke','currentColor');p.setAttribute('stroke-width','2');p.setAttribute('stroke-linecap','round');p.setAttribute('stroke-linejoin','round');svg.append(p);outer.append(svg);return outer;
  }
  function train(slot){
    const t=make('div',null,'train');
    if(slot.empty){
      const bottom=make('div',null,'train-bottom plain-bottom');
      bottom.append(make('div','','train-info'),make('div','','location'));
      t.append(make('div','','train-time'),make('div',slot.text,'destination empty'),bottom);return t;
    }
    const time=make('div',null,'train-time'+(/^(到着|折返)$/.test(slot.time)?' word':''));
    const parts=displayTimeParts(slot.time);
    if(parts.blank){const digit=make('span','0','time-blank-digit');digit.setAttribute('aria-hidden','true');time.append(digit,doc.createTextNode(parts.text));time.setAttribute('aria-label',parts.text);}
    else time.textContent=parts.text;
    const dest=make('div',null,'destination');
    if(slot.course)dest.append(make('span',String(slot.course),'route-chip route-'+slot.course));
    dest.append(make('span',slot.destination,'destination-name'));
    const info=make('div',null,'train-info');
    const number=make('span',null,'car-number');number.append(doc.createTextNode(String(slot.trainNo).padStart(4,' ')),make('span','号','car-suffix'));info.append(number);
    if(slot.lowFloor)info.append(wheel());
    else{const placeholder=make('span',null,'wheelchair wheelchair-placeholder');placeholder.setAttribute('aria-hidden','true');info.append(placeholder);}
    const location=make('div',null,'location');
    const label=make('span',slot.currentLocation,'location-text');
    label.style.setProperty('--glyph-units',String(labelUnits(slot.currentLocation)));
    location.append(label);
    const bottom=make('div',null,'train-bottom plain-bottom');bottom.append(info,location);
    t.append(time,dest,bottom);return t;
  }
  function render(cause='silent'){
    configureSound();
    const problem=!online()?'オフライン':failure, now=Date.now();
    const list=models(source,settings,now,problem,!!loop?.state().paused&&source?.mode!=='snapshot'),m=list[0];
    const panelRoot=$('panels'),layout=settings.layout??'auto';
    panelRoot.className='panels layout-'+layout+(list.length>1?' multi':'');
    doc.querySelector('.app').className='app'+(list.length>1?' multi':'')+(layout==='vertical'?' vertical':'');
    // メッセージは一度だけ取得し、全パネルに共通表示する。
    const raw=source?m.message:'運行情報を取得できません';
    const japanese=raw.split(/\r?\n/).map(s=>s.replace(/[A-Za-z].*$/,'').trim()).filter(Boolean).join(' ')||raw;
    const normal=/平常|通常/.test(japanese);
    const serviceText=m.state==='paused'?'更新停止時間帯':m.state==='stale'?'取得情報が古くなっています':!online()?'オフライン':failure?'取得失敗':!source?'データ取得中':japanese;
    const serviceClass='service '+(m.state==='stale'||problem?'error':normal?'':'warning');
    // パネル数が変わった時だけ枠と操作ボタンを作り直す。
    if(panelRoot.children.length!==list.length){
      motions.forEach(m=>m?.dispose());motions=[];
      panelRoot.replaceChildren();
      list.forEach((_,i)=>{
        const panel=$('panel-template').content.firstElementChild.cloneNode(true);
        panel.querySelector('[data-panel-role=refresh]').onclick=()=>{sound?.beep();loop.start(true,true,i===0&&!!settings.nearestManual);};
        panel.querySelector('[data-panel-role=settings]').onclick=()=>{sound?.beep();openSettings(i);};
        panel.querySelector('[data-panel-role=details]').onclick=()=>{sound?.beep();$('message-dialog').showModal();};
        panelRoot.append(panel);
      });
    }
    list.forEach((v,i)=>{
      const panel=panelRoot.children[i],role=r=>panel.querySelector('[data-panel-role='+r+']');
      panel.setAttribute('aria-label',v.stopName+' 接近車両情報');
      role('updated').textContent=v.updated;
      role('service-text').textContent=serviceText;role('service-text').className=serviceClass;
      const Motion=win.SignageMotion;
      if((settings.animation??true)&&Motion){
        if(!motions[i])motions[i]=Motion.createPanel(doc,panel,{sound});
        motions[i].publish(v,{animate:!doc.hidden&&v.usable&&v.state!=='stale'&&!problem,force:forceMotion,flapSpeed:settings.flapSpeed??7,cause});
      }else{
        if(motions[i]){motions[i].dispose();motions[i]=null;}
        role('stop-title').textContent=v.stopName;
        const board=role('board');board.replaceChildren();
        for(const g of v.groups){const section=make('section',null,'direction');section.append(make('h3',g.label,'direction-title'));const row=make('div',null,'trains');for(const slot of g.slots)row.append(train(slot));section.append(row);board.append(section);}
        if(!v.groups.length)board.append(make('p','選択方向の表示対象がありません。'));
      }
    });
    forceMotion=false;
      if(loop)updateState(loop.state());
    $('message-full').textContent=(failure?failure+'\n\n':'')+(source?raw+'\n\n取得時刻：'+m.updated:'運行情報を取得できません');
    let status='';
    if(!online())status='オフラインです。'+(m.usable?' 最終取得情報を表示しています。':'');
    else if(isBusy())status='情報取得中…';
    else if(m.snapshot)status='保存データによる再現試験 ｜ 情報時刻 '+m.sourceTime;
    else if(m.paused)status='更新停止時間帯です。'+(failure?' 手動更新に失敗しました。':m.usable?' 手動更新した情報を表示しています。':' 手動更新は可能です。');
    else if(m.state==='stale')status='情報が10分を超えて古いため、接近車両の表示を停止しました。';
    else if(failure)status=failure+(m.usable?' 最終取得情報を表示しています。':'');
    else if(source){status='API情報時刻 '+m.sourceTime+(source.warnings?.length?' ｜ '+source.warnings.join('・'):'');}
    $('status').textContent=[status,storageWarning,(settings.animation??true)&&!win.SignageMotion?'演出プログラムが読み込めません':''].filter(Boolean).join(' ｜ ');$('status').className='data-status '+(problem||m.state==='stale'?'error':m.paused||m.snapshot||storageWarning?'warning':'');
    syncLocation();
    if($('search-dialog').open&&searchQuery)updateSearch();
    clearTimeout(expiryTimer);
    if(source?.mode==='live'&&m.usable){const end=Math.min(source.at,Date.parse(source.data.location_data.time))+TTL+1;expiryTimer=setTimeout(render,Math.max(1,end-Date.now()));}
  }
  async function refresh(signal,info={}){
    if(signal.aborted)return;
    failure='';if(source?.mode==='snapshot')source=null;render();
    let cause='silent',located=false;
    try{
      const next=await fetchData(source?.mode==='live'?source:null,win.fetch.bind(win),Date.now,signal);
      if(!signal.aborted){source=next;cause=info.userAction?'manual':info.manual?'silent':'auto';located=!!info.locationAction;}
    }catch(e){if(!signal.aborted)failure=e.message;}
    finally{render(cause);if(located&&settings.nearestManual)locator?.manual();}
  }
  let draftWindows=[];
  function drawWindows(){
    const list=$('pause-windows');list.replaceChildren();
    function component(w,key,part,disabled){
      const select=make('select');
      const current=part==='hour'?Math.floor(w[key]/60):w[key]%60;
      select.setAttribute('aria-label',(key==='start'?'開始':'終了')+(part==='hour'?'時':'分'));
      for(let i=0;i<(part==='hour'?24:60);i++){const o=make('option',String(i).padStart(2,'0'));o.value=String(i);select.append(o);}
      select.value=String(current);select.disabled=disabled;
      select.onchange=()=>{const value=Number(select.value);w[key]=part==='hour'?value*60+w[key]%60:Math.floor(w[key]/60)*60+value;};
      return select;
    }
    draftWindows.forEach((w,i)=>{
      const block=make('div',null,'pause-window'),head=make('div',null,'pause-window-head'),label=make('label',null,'check');
      const input=make('input');input.type='checkbox';input.checked=w.enabled;input.onchange=()=>{w.enabled=input.checked;drawWindows();};
      label.append(input,doc.createTextNode('時間帯 '+(i+1)));const del=make('button','削除','pause-delete');del.type='button';del.onclick=()=>{draftWindows.splice(i,1);drawWindows();};head.append(label,del);block.append(head);
      const times=make('div',null,'pause-times');
      for(const [key,labelText] of [['start','開始'],['end','終了']]){
        const row=make('div',null,'pause-time');row.append(component(w,key,'hour',!w.enabled),doc.createTextNode('時'),component(w,key,'minute',!w.enabled),doc.createTextNode('分'));
        times.append(make('span',labelText),row);
      }
      block.append(times);list.append(block);
    });
    $('add-pause').disabled=draftWindows.length>=10;
  }
  $('add-pause').onclick=()=>{if(draftWindows.length<10){draftWindows.push({enabled:true,start:60,end:300});drawWindows();}};
  let draftPanels=[];
  function drawEditors(selected=-1){
    const root=$('panel-editors');root.replaceChildren();
    draftPanels.forEach((p,i)=>{
      const box=make('section',null,'panel-editor'+(selected===i?' selected':''));
      if(!phoneMode){
      const head=make('div',null,'panel-editor-head'),actions=make('div',null,'panel-editor-actions');
      head.append(make('h4','パネル '+(i+1)));
      const control=(text,label,disabled,action,cls)=>{
        const b=make('button',text,cls);b.type='button';b.setAttribute('aria-label',label);b.disabled=disabled;b.onclick=action;actions.append(b);
      };
      control('↑','パネルを上に移動',i===0,()=>{[draftPanels[i-1],draftPanels[i]]=[draftPanels[i],draftPanels[i-1]];drawEditors(i-1);});
      control('↓','パネルを下に移動',i===draftPanels.length-1,()=>{[draftPanels[i+1],draftPanels[i]]=[draftPanels[i],draftPanels[i+1]];drawEditors(i+1);});
      control('削除','パネル '+(i+1)+' を削除',draftPanels.length===1,()=>{draftPanels.splice(i,1);drawEditors();},'delete-panel');
      head.append(actions);box.append(head);
      }
      const select=make('select');select.setAttribute('aria-label',(phoneMode?'':'パネル '+(i+1)+' ')+'表示停留場手動設定');
      for(const s of C.stopList(source?.data?.master)){const o=make('option',s.name);o.value=s.no;select.append(o);}
      select.value=p.stop;select.onchange=()=>{p.stop=select.value;};
      box.append(make('p','表示停留場手動設定','field-label'),select,make('p','表示内容の設定','section-label'));
      const check=(value,list,labelText,chip)=>{
        const l=make('label',null,'check'),input=make('input');input.type='checkbox';input.checked=p[list].includes(value);
        input.onchange=()=>{p[list]=input.checked?[...p[list],value]:p[list].filter(x=>x!==value);};
        l.append(input);if(chip)l.append(make('span',String(value),'route-chip route-'+value));l.append(doc.createTextNode(labelText));return l;
      };
      box.append(check('upper','directions','上段（上り）表示'),check('lower','directions','下段（下り）表示'));
      const fs=make('fieldset'),grid=make('div',null,'route-options');fs.append(make('legend','系統フィルター'));
      for(const r of [1,2,3,4,5,0])grid.append(check(r,'routes',r?'号系統':'系統番号なし',r>0));fs.append(grid);box.append(fs);root.append(box);
    });
    $('add-panel').disabled=phoneMode||draftPanels.length>=4;
  }
  function setForm(selected=-1){
    draftPanels=getPanels(settings).slice(0,phoneMode?1:4).map(clonePanel);
    $('layout').value=settings.layout??'auto';drawEditors(selected);
    $('auto-refresh').checked=settings.auto;$('interval').value=String(settings.interval);
    $('interval').disabled=!settings.auto;
    draftWindows=settings.windows.map(w=>({...w}));drawWindows();
    $('animation').checked=settings.animation??true;$('flap-speed').value=String(settings.flapSpeed??7);
    $('effects').checked=settings.effects??true;$('auto-sound').checked=settings.autoSound??false;$('sound-volume').value=String(settings.volume??30);$('button-sound').checked=settings.buttonSound??true;updateMotionForm();
    $('url-session-notice').hidden=!temporarySettings;
    $('nearest-auto').checked=settings.nearestAuto??false;$('nearest-manual').checked=settings.nearestManual??false;
    $('location-minutes').value=String(settings.locationMinutes??10);$('merge-cityhall').checked=settings.mergeCityHall??true;updateLocationForm();
    $('settings-error').textContent='';$('snapshot-error').textContent='';$('snapshot').value='';pending=null;
  }
  function openSettings(selected=-1){
    setForm(selected);
    $('settings-dialog').showModal();syncLocation();
    if(!phoneMode&&selected>=0&&$('panel-editors').children[selected])$('panel-editors').children[selected].scrollIntoView({block:'nearest'});
  }
  // Opening the original site uses the same tab; pagehide stops updates, and
  // pageshow already resumes the normal foreground update loop.
  $('network-main').onclick=async()=>{
    if(navigating)return;
    navigating=true;
    try{
      if(settings.buttonSound??true){
        const played=await Promise.race([Promise.resolve(sound?.beep()),new Promise(r=>win.setTimeout(()=>r(false),800))]);
        if(played)await new Promise(r=>win.setTimeout(r,145));
      }
      win.location.assign(NETWORK_URL);
    }finally{navigating=false;}
  };
  const fullscreen=fullscreenControl(doc),fullButton=$('fullscreen-main');
  function updateFullscreen(){
    fullButton.hidden=!fullscreen.supported;
    const active=fullscreen.active();
    fullButton.classList.toggle('is-fullscreen',active);
    fullButton.setAttribute('aria-label',active?'全画面解除':'全画面表示');
    fullButton.title=active?'全画面解除':'全画面表示';
  }
  fullButton.onclick=()=>{
    sound?.beep(); // requestFullscreen itself must be called synchronously by this user action.
    fullscreen.toggle().then(updateFullscreen).catch(()=>{$('status').textContent='このブラウザでは全画面表示を開始できませんでした。';updateFullscreen();});
  };
  doc.addEventListener('fullscreenchange',updateFullscreen);
  doc.addEventListener('webkitfullscreenchange',updateFullscreen);
  updateFullscreen();
  function updateSearch(){
    const result=searchVehicle(source,searchQuery,Date.now()),area=$('search-result');
    area.replaceChildren();
    $('search-meta').textContent=result.sourceTime?(result.snapshot?'保存データ（再現試験）':'API情報時刻')+'：'+result.sourceTime+(!result.snapshot&&(!online()||failure)?'（最終取得情報）':''):'';
    const messages={invalid:'1～4桁の車号を入力してください。',unavailable:'車両情報を取得できません。',stale:'取得情報が古いため検索できません。更新してください。','not-found':'該当車両は現在の取得データにありません。'};
    if(result.state!=='found'){area.textContent=messages[result.state]??'検索できません。';return;}
    const v=result.vehicle,card=make('div',null,'search-vehicle');
    card.append(make('span',v.trainNo+'号','search-car'));
    if(v.course)card.append(make('span',String(v.course),'route-chip route-'+v.course));
    card.append(make('strong',v.destination));
    if(v.lowFloor)card.append(wheel());
    card.append(make('span','現在地：'+v.currentLocation,'search-detail'));
    area.append(card);
  }
  $('search-main').onclick=()=>{
    sound?.beep();$('search-dialog').showModal();
    if(searchQuery)updateSearch();else{$('search-result').textContent='';$('search-meta').textContent='';}
    $('search-number').focus();$('search-number').select();
  };
  $('search-form').onsubmit=e=>{e.preventDefault();sound?.beep();searchQuery=$('search-number').value;updateSearch();};
  $('add-panel').onclick=()=>{if(!phoneMode&&draftPanels.length<4){sound?.beep();draftPanels=addPanel(draftPanels);drawEditors(draftPanels.length-1);}};
  for(const b of doc.querySelectorAll('[data-close]'))b.onclick=()=>{if(b.dataset.close==='settings-dialog'&&selectingFile)return;$(b.dataset.close).close();};
  function updateLocationForm(){
    $('location-minutes').disabled=!$('nearest-auto').checked;
    $('merge-cityhall').disabled=!$('nearest-auto').checked&&!$('nearest-manual').checked;
  }
  $('nearest-auto').onchange=updateLocationForm;$('nearest-manual').onchange=updateLocationForm;
  $('settings-dialog').addEventListener('close',()=>syncLocation());
  $('auto-refresh').onchange=()=>{$('interval').disabled=!$('auto-refresh').checked;};
  function updateMotionForm(){
    const enabled=$('animation').checked,effects=enabled&&$('effects').checked;
    $('flap-speed').disabled=!enabled;$('effects').disabled=!enabled;$('sound-volume').disabled=!effects;$('auto-sound').disabled=!effects;
    $('flap-speed-label').textContent=$('flap-speed').value+'回／秒';$('sound-volume-label').textContent=$('sound-volume').value+'%';
  }
  $('animation').onchange=updateMotionForm;$('flap-speed').oninput=updateMotionForm;$('effects').onchange=updateMotionForm;$('sound-volume').oninput=updateMotionForm;
  $('snapshot').onchange=async()=>{
    const f=$('snapshot').files[0];pending=null;$('snapshot-error').textContent='';if(!f)return;
    selectingFile=true;$('apply').disabled=true;
    try{if(f.size>5*1024*1024)throw Error('ファイルサイズは5MBまでです。');pending=unpackSnapshot(JSON.parse(await f.text()));}
    catch(e){$('snapshot-error').textContent='読み込み失敗：'+e.message;$('snapshot').value='';}
    finally{selectingFile=false;$('apply').disabled=false;}
  };
  $('settings-form').onsubmit=e=>{
    e.preventDefault();
    if(selectingFile)return;
    try{
      const auto=$('auto-refresh').checked, entered=Number($('interval').value);
      const interval=!auto&&(!Number.isInteger(entered)||entered<10||entered>999)?settings.interval:entered;
      const panels=draftPanels.slice(0,phoneMode?1:4).map(clonePanel);if(phoneMode)validatePanel(panels[0]);else validatePanels(panels);
      const s=validateSettings({...clonePanel(panels[0]),panels,layout:phoneMode?'auto':$('layout').value,auto,interval,windows:draftWindows.map(w=>({...w})),animation:$('animation').checked,flapSpeed:Number($('flap-speed').value),effects:$('effects').checked,autoSound:$('auto-sound').checked,volume:Number($('sound-volume').value),buttonSound:$('button-sound').checked,nearestAuto:$('nearest-auto').checked,nearestManual:$('nearest-manual').checked,locationMinutes:Number($('location-minutes').value),mergeCityHall:$('merge-cityhall').checked});
      if(pending&&isBusy())throw Error('実データの取得が終わってから決定してください。');
      settings=s;storageWarning=saveSessionSettings(storage,settings,temporarySettings);configureSound();
      if(pending){source=pending;failure='';pending=null;}
      loop.configure({auto:settings.auto,interval:settings.interval,snapshot:source?.mode==='snapshot',windows:settings.windows},{resume:true});
      $('settings-dialog').close();syncLocation(true);forceMotion=settings.animation;render('settings');
    }catch(err){$('settings-error').textContent=err.message;$('settings-error').scrollIntoView({block:'nearest'});}
  };
  let previousBusy=false,previousPaused=false;
  loop=createUpdateLoop({request:refresh,onState:state=>{
    updateState(state);
    const changed=previousPaused!==state.paused;
    if(changed&&state.paused&&source?.mode!=='snapshot'){source=null;failure='';}
    previousPaused=state.paused;
    if(previousBusy!==state.busy||changed){previousBusy=state.busy;render();}
  }});
  loop.configure({auto:settings.auto,interval:settings.interval,visible:!doc.hidden,online:online(),windows:settings.windows});
  doc.addEventListener('visibilitychange',()=>{if(doc.hidden)sound?.hide();else if(interacted)sound?.unlock();loop.configure({visible:!doc.hidden},{resume:true});render();});
  win.addEventListener('offline',()=>{loop.configure({online:false});render();});
  win.addEventListener('online',()=>{loop.configure({online:true},{resume:true});render();});
  win.addEventListener('pagehide',()=>{locator?.configure({auto:false,manual:false});sound?.hide();loop.configure({visible:false});motions.forEach(m=>m?.dispose());motions=[];});
  win.addEventListener('pageshow',e=>{if(e.persisted){navigating=false;updateFullscreen();if(interacted&&!doc.hidden)sound?.unlock();loop.configure({visible:!doc.hidden,online:online()},{resume:true});render();}});
  render();
  if(!doc.hidden&&online()&&!loop.state().paused)loop.start(true);
}
return {init,model,models,labelUnits,isSmartphone,deviceSettings,deviceStorage,applyUrlSettings,saveSessionSettings,displayTimeParts,normalizeTrainNo,searchVehicle,fullscreenControl,NETWORK_URL,validateSettings,getPanels,validatePanels,addPanel,unpackSnapshot,fetchData,abbreviation,loadSettings,saveSettings,createUpdateLoop,validateWindows,isPaused,nextBoundary,jstMinute,DEFAULT,STORAGE_KEY};
});
