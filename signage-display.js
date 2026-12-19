/* 基本表示＋自動更新・設定保存試験。判定処理は既存 signage-core.js に委譲。 */
(function(root,factory){
  const C=typeof module==='object'&&module.exports?require('./signage-core.js'):root.SignageCore;
  const api=factory(C);
  if(typeof module==='object'&&module.exports)module.exports=api;
  else {root.SignageDisplay=api;api.init(root.document);}
})(typeof globalThis!=='undefined'?globalThis:this,function(C){
'use strict';
const BASE='https://www.naga-den-spmap.com/api/';
const TTL=600000;
const STORAGE_KEY='mobile-signage.settings.v1';
const DEFAULT=Object.freeze({stop:'27',directions:['upper','lower'],routes:[0,1,2,3,4,5],auto:true,interval:30});
const defaults=()=>({...DEFAULT,directions:[...DEFAULT.directions],routes:[...DEFAULT.routes]});
const ABBR=Object.freeze({'スタジアムシティノース':'SCノース','スタジアムシティサウス':'SCサウス','メディカルセンター':'ﾒﾃﾞｨｶﾙC'});
const abbreviation=name=>ABBR[name]||name;
function validateSettings(s){
  if(!C.stopList().some(x=>x.no===s.stop))throw Error('停留場を選択してください。');
  if(!Array.isArray(s.directions)||!s.directions.length)throw Error('上段・下段の両方をOFFにはできません。');
  if(!Array.isArray(s.routes)||!s.routes.length)throw Error('系統フィルターを1つ以上ONにしてください。');
  if(s.directions.some(d=>!['upper','lower'].includes(d))||s.routes.some(n=>![0,1,2,3,4,5].includes(n)))throw Error('設定値が不正です。');
  if(typeof s.auto!=='boolean')throw Error('自動更新設定が不正です。');
  if(!Number.isInteger(s.interval)||s.interval<10||s.interval>999)throw Error('更新間隔は10～999秒の整数を指定してください。');
  return s;
}
function loadSettings(storage){
  try{
    const raw=storage.getItem(STORAGE_KEY);
    if(!raw)return {settings:defaults(),warning:''};
    const parsed=JSON.parse(raw);
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error();
    const d=defaults();
    const settings={stop:parsed.stop??d.stop,directions:parsed.directions??d.directions,routes:parsed.routes??d.routes,auto:parsed.auto??d.auto,interval:parsed.interval??d.interval};
    return {settings:validateSettings(settings),warning:''};
  }catch{return {settings:defaults(),warning:'保存済み設定を読み込めなかったため初期設定を使用します。'};}
}
function saveSettings(storage,settings){
  validateSettings(settings);
  try{storage.setItem(STORAGE_KEY,JSON.stringify(settings));return '';}
  catch{return '設定を端末に保存できませんでした。';}
}
// 一つの更新処理だけを走らせる。設定変更・非表示・オフライン・再現データへの切替に対応。
function createUpdateLoop({request,onState=()=>{},clock=Date.now,setTimer=setTimeout,clearTimer=clearTimeout}){
  let config={auto:true,interval:30,visible:true,online:true,snapshot:false};
  let timer=null,deadline=null,active=null,queued=false,disposed=false;
  const eligible=()=>!disposed&&config.visible&&config.online;
  const autoAllowed=()=>eligible()&&config.auto&&!config.snapshot;
  function state(){
    const seconds=deadline===null?null:Math.max(0,Math.ceil((deadline-clock())/1000));
    return {busy:!!active,seconds,deadline,online:config.online,visible:config.visible,auto:config.auto,snapshot:config.snapshot};
  }
  function emit(){onState(state());}
  function clear(){if(timer!==null)clearTimer(timer);timer=null;deadline=null;}
  function pulse(){
    if(!autoAllowed()||active||deadline===null){clear();emit();return;}
    const left=deadline-clock();
    if(left<=0){clear();start(false);return;}
    emit();timer=setTimer(pulse,Math.min(left,Math.max(1,left%1000||1000)));
  }
  function schedule(){
    clear();
    if(autoAllowed()&&!active){deadline=clock()+config.interval*1000;pulse();}
    else emit();
  }
  function abort(){if(active)active.abort();queued=false;}
  function start(manual){
    if(!eligible()||(!manual&&!autoAllowed()))return false;
    if(active)return false;
    clear();
    if(manual)config.snapshot=false;
    const token=new AbortController();active=token;emit();
    Promise.resolve().then(()=>{if(!token.signal.aborted)return request(token.signal);}).catch(()=>{}).finally(()=>{
      if(active!==token)return;
      active=null;
      if(disposed)return;
      if(queued&&autoAllowed()){queued=false;start(false);}
      else{queued=false;schedule();}
    });
    return true;
  }
  function configure(patch,{resume=false}={}){
    const prev=config;
    config={...config,...patch};
    if(!Number.isInteger(config.interval)||config.interval<10||config.interval>999)throw Error('更新間隔が不正です。');
    if(!eligible()||config.snapshot){clear();abort();emit();return;}
    if(!config.auto){clear();queued=false;emit();return;}
    // 非表示・オフラインからの復帰、または自動更新ON: 最新情報を1回取得。
    if(resume&&(!prev.visible||!prev.online||!prev.auto)){
      if(active){if(active.signal.aborted)queued=true;emit();}
      else start(false);
      return;
    }
    if(prev.interval!==config.interval||prev.auto!==config.auto||prev.snapshot!==config.snapshot||prev.visible!==config.visible||prev.online!==config.online)schedule();
    else emit();
  }
  function dispose(){disposed=true;clear();abort();}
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
function model(source,settings,now=Date.now(),failure=''){
  validateSettings(settings);
  const hasData=!!source;
  const reference=source?.mode==='snapshot'?source.at:now;
  const stale=hasData&&source.mode==='live'&&(now-Date.parse(source.data.location_data.time)>TTL||now-source.at>TTL);
  const usable=hasData&&!stale;
  const result=C.build(usable?source.data:blankData(now),settings.stop,{now:usable?reference:now,directions:settings.directions,routes:settings.routes});
  const state=stale?'stale':failure?'error':usable?'ready':'loading';
  const emptyText=state==='stale'?'取得不可':state==='error'?(usable?'予定なし':'取得不可'):state==='loading'?'取得中':'予定なし';
  return {state,usable,stopName:abbreviation(result.stopName),
    updated:hasData?C.hhmm(source.at):'--:--',
    message:hasData?String(source.data.message?.message||'運行情報を取得できません'):'運行情報を取得できません',
    snapshot:source?.mode==='snapshot',sourceTime:hasData?C.hhmm(Date.parse(source.data.location_data.time)):'--:--',
    groups:result.rows.map(row=>({direction:row.direction,label:row.label+(row.direction==='upper'?'（上り）':'（下り）'),slots:Array.from({length:3},(_,i)=>{
      const a=row.arrivals[i];return a?{...a,destination:abbreviation(a.destination),currentLocation:abbreviation(a.currentLocation)}:{empty:true,text:i===0?emptyText:''};
    })}))
  };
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
  const storage={getItem:k=>win.localStorage.getItem(k),setItem:(k,v)=>win.localStorage.setItem(k,v)};
  const saved=loadSettings(storage);
  let settings=saved.settings,storageWarning=saved.warning,source=null,failure='',pending=null,expiryTimer=null,selectingFile=false;
  let loop;
  const online=()=>win.navigator.onLine!==false;
  function updateState(state){
    const text=state.snapshot?'再現中':!state.online?'通信なし':!state.visible?'休止中':state.busy?'更新中':!state.auto?'停止中':state.seconds===null?'':state.seconds+'秒';
    $('countdown').textContent=text;
    $('refresh').disabled=state.busy||!state.online||!state.visible;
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
    if(slot.empty){t.append(make('div','', 'train-time'),make('div',slot.text,'destination empty'),make('div','', 'train-info'),make('div','', 'location'));return t;}
    const time=make('div',slot.time,'train-time'+(/^(到着|折返)$/.test(slot.time)?' word':''));
    const dest=make('div',null,'destination');
    if(slot.course)dest.append(make('span',String(slot.course),'route-chip route-'+slot.course));
    dest.append(make('span',slot.destination,'destination-name'));
    const info=make('div',null,'train-info');
    const number=make('span',null,'car-number');number.append(doc.createTextNode(String(slot.trainNo).padStart(4,' ')),make('span','号','car-suffix'));info.append(number);
    if(slot.lowFloor)info.append(wheel());
    const location=make('div',slot.currentLocation,'location');
    t.append(time,dest,info,location);return t;
  }
  function render(){
    const problem=!online()?'オフライン':failure;
    const m=model(source,settings,Date.now(),problem);
    $('stop-title').textContent=m.stopName;$('updated').textContent=m.updated;
    $('board').replaceChildren();
    for(const g of m.groups){const section=make('section',null,'direction');section.append(make('h3',g.label,'direction-title'));const row=make('div',null,'trains');for(const slot of g.slots)row.append(train(slot));section.append(row);$('board').append(section);}
    if(!m.groups.length)$('board').append(make('p','選択方向の表示対象がありません。'));
    // メッセージの詳細は全文。通常表示は日本語部分を優先。
    const raw=source?m.message:'運行情報を取得できません';
    const japanese=raw.split(/\r?\n/).map(s=>s.replace(/[A-Za-z].*$/,'').trim()).filter(Boolean).join(' ')||raw;
    const normal=/平常|通常/.test(japanese);
    $('service-text').textContent=m.state==='stale'?'取得情報が古くなっています':!online()?'オフライン':failure?'取得失敗':!source?'データ取得中':japanese;
    $('service-text').className='service '+(m.state==='stale'||problem?'error':normal?'':'warning');
    $('message-full').textContent=(failure?failure+'\n\n':'')+(source?raw+'\n\n取得時刻：'+m.updated:'運行情報を取得できません');
    let status='';
    if(!online())status='オフラインです。'+(m.usable?' 最終取得情報を表示しています。':'');
    else if(isBusy())status='情報取得中…';
    else if(m.snapshot)status='保存データによる再現試験 ｜ 情報時刻 '+m.sourceTime;
    else if(m.state==='stale')status='情報が10分を超えて古いため、接近車両の表示を停止しました。';
    else if(failure)status=failure+(m.usable?' 最終取得情報を表示しています。':'');
    else if(source){status='API情報時刻 '+m.sourceTime+(source.warnings?.length?' ｜ '+source.warnings.join('・'):'');}
    $('status').textContent=[status,storageWarning].filter(Boolean).join(' ｜ ');$('status').className='data-status '+(problem||m.state==='stale'?'error':m.snapshot||storageWarning?'warning':'');
    clearTimeout(expiryTimer);
    if(source?.mode==='live'&&m.usable){const end=Math.min(source.at,Date.parse(source.data.location_data.time))+TTL+1;expiryTimer=setTimeout(render,Math.max(1,end-Date.now()));}
  }
  async function refresh(signal){
    if(signal.aborted)return;
    failure='';if(source?.mode==='snapshot')source=null;render();
    try{
      const next=await fetchData(source?.mode==='live'?source:null,win.fetch.bind(win),Date.now,signal);
      if(!signal.aborted)source=next;
    }catch(e){if(!signal.aborted)failure=e.message;}
    finally{render();}
  }
  function setForm(){
    const select=$('stop');select.replaceChildren();
    for(const s of C.stopList(source?.data?.master)){const o=make('option',s.name);o.value=s.no;select.append(o);}select.value=settings.stop;
    for(const e of doc.querySelectorAll('[name=direction]'))e.checked=settings.directions.includes(e.value);
    for(const e of doc.querySelectorAll('[name=route]'))e.checked=settings.routes.includes(Number(e.value));
    $('auto-refresh').checked=settings.auto;$('interval').value=String(settings.interval);
    $('interval').disabled=!settings.auto;
    $('settings-error').textContent='';$('snapshot-error').textContent='';$('snapshot').value='';pending=null;
  }
  const chosen=name=>Array.from(doc.querySelectorAll('input[name="'+name+'"]:checked'),e=>e.value);
  $('settings').onclick=()=>{setForm();$('settings-dialog').showModal();};
  $('details').onclick=()=>$('message-dialog').showModal();
  for(const b of doc.querySelectorAll('[data-close]'))b.onclick=()=>{if(b.dataset.close==='settings-dialog'&&selectingFile)return;$(b.dataset.close).close();};
  $('refresh').onclick=()=>loop.start(true);
  $('auto-refresh').onchange=()=>{$('interval').disabled=!$('auto-refresh').checked;};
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
      const s=validateSettings({stop:$('stop').value,directions:chosen('direction'),routes:chosen('route').map(Number),auto,interval});
      if(pending&&isBusy())throw Error('実データの取得が終わってから決定してください。');
      settings=s;storageWarning=saveSettings(storage,settings);
      if(pending){source=pending;failure='';pending=null;}
      loop.configure({auto:settings.auto,interval:settings.interval,snapshot:source?.mode==='snapshot'},{resume:true});
      $('settings-dialog').close();render();
    }catch(err){$('settings-error').textContent=err.message;}
  };
  let previousBusy=false;
  loop=createUpdateLoop({request:refresh,onState:state=>{
    updateState(state);if(previousBusy!==state.busy){previousBusy=state.busy;render();}
  }});
  loop.configure({auto:settings.auto,interval:settings.interval,visible:!doc.hidden,online:online()});
  doc.addEventListener('visibilitychange',()=>{loop.configure({visible:!doc.hidden},{resume:true});if(!doc.hidden)render();});
  win.addEventListener('offline',()=>{loop.configure({online:false});render();});
  win.addEventListener('online',()=>{loop.configure({online:true},{resume:true});render();});
  win.addEventListener('pagehide',()=>loop.configure({visible:false}));
  win.addEventListener('pageshow',e=>{if(e.persisted){loop.configure({visible:!doc.hidden,online:online()},{resume:true});render();}});
  render();
  if(!doc.hidden&&online())loop.start(true);
}
return {init,model,validateSettings,unpackSnapshot,fetchData,abbreviation,loadSettings,saveSettings,createUpdateLoop,DEFAULT,STORAGE_KEY};
});
