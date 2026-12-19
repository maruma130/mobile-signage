/* モバイルサイネージ 基本データ・車両判定 v0.1.0
 * Android版 v2.25 の駅・方向・接近順判定を移植。
 * DOM・通信・保存には依存しない。表示時刻は日本時間。
 */
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SignageCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';
  const VERSION = '0.1.0';
  const MERGED = 'cityhall_merged';
  const CITY = new Set(['38','45']);
  const STATIONS = Object.freeze({
    '11':'赤迫','12':'住吉','13A':'昭和町通','13':'千歳町','14':'若葉町','15':'長崎大学',
    '16':'岩屋橋','17':'浦上車庫','18':'大橋','19':'平和公園','20':'原爆資料館','21':'大学病院',
    '22':'浦上駅前','23':'茂里町','24':'スタジアムシティノース','25':'スタジアムシティサウス',
    '26':'八千代町','27':'長崎駅前','28':'五島町','29':'大波止','30':'出島','31':'新地中華街',
    '32':'西浜町','33':'観光通','34':'思案橋','35':'崇福寺','36':'浜町アーケード','37':'めがね橋',
    '38':'市役所（４・５系）','39':'諏訪神社','40':'新大工町','41':'新中川町','43':'蛍茶屋',
    '44':'桜町','45':'市役所（３系）','47':'メディカルセンター','48':'大浦海岸通','50':'大浦天主堂','51':'石橋'
  });
  const ORDER = '11 12 13A 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 43 44 45 47 48 50 51'.split(' ');
  const LABELS = {};
  function label(ids, upper, lower) { for (const id of ids.split(' ')) LABELS[id] = Object.freeze({upper,lower}); }
  label('11','赤迫到着','崇福寺・蛍茶屋方面');
  label('12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27','赤迫方面','崇福寺・蛍茶屋方面');
  label('13A','赤迫方面','');
  label('28 29 30','赤迫方面','崇福寺方面');
  label('31 32','赤迫・石橋方面','崇福寺・蛍茶屋方面');
  label('33 34','赤迫・蛍茶屋方面','崇福寺方面');
  label('35','赤迫・蛍茶屋方面','崇福寺到着');
  label('36 37','赤迫・崇福寺・石橋方面','蛍茶屋方面');
  label('38','崇福寺・石橋方面','蛍茶屋方面');
  label('39 40 41','赤迫・崇福寺・石橋方面','蛍茶屋方面');
  label('43','赤迫・崇福寺・石橋方面','蛍茶屋到着');
  label('44 45','赤迫方面','蛍茶屋方面');
  label('47 48 50','石橋方面','蛍茶屋方面');
  label('51','石橋到着','蛍茶屋方面');
  label(MERGED,'赤迫・崇福寺・石橋方面','蛍茶屋方面');
  const ROUTES = {
    1:'11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35',
    2:'11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 36 37 38 39 40 41 43',
    3:'11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 44 45 39 40 41 43',
    4:'35 34 33 32 36 37 38 39 40 41 43',
    5:'51 50 48 47 31 32 36 37 38 39 40 41 43'
  };
  for (const k of Object.keys(ROUTES)) ROUTES[k] = ROUTES[k].split(' ');
  const TERMINALS = {'11':'赤迫','35':'崇福寺','43':'蛍茶屋','51':'石橋','17':'浦上車庫','24':'スタジアムシティノース','25':'スタジアムシティサウス','27':'長崎駅前','31':'新地中華街','32':'西浜町','38':'市役所','45':'市役所','48':'大浦海岸通'};
  const str = x => x == null ? '' : String(x).trim();
  const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const norm = x => str(x).normalize('NFKC').replace(/\s/g,'');
  const baseName = x => str(x).split(/[（(]/)[0].trim();
  const stationKey = x => x === '13A' ? '13' : x;
  function name(no) { return no === MERGED ? '市役所（統合）' : STATIONS[no] || '停留場 '+no; }
  function noOf(x) { return str(x && x.no); }
  function stopList(master) {
    const coords = new Map();
    if (master && Array.isArray(master.stations)) {
      for (const s of master.stations) if (object(s) && Object.hasOwn(STATIONS,str(s.station_no))) {
        const lat=s.latitude, lon=s.longtitude;
        if (typeof lat==='number' && typeof lon==='number' && Math.abs(lat)<=90 && Math.abs(lon)<=180) coords.set(str(s.station_no), {latitude:lat,longitude:lon});
      }
    }
    // 全39停留場はAPIに車両がいない時も選択可能。座標は取得値のみ。
    const list=ORDER.map(no=>({no,name:name(no),...(coords.get(no)||{})}));
    list.splice(list.findIndex(s=>s.no==='45')+1,0,{no:MERGED,name:name(MERGED)});
    return list;
  }
  function position(names,former,latter) {
    if (!str(former)||!str(latter)||str(former)==='null'||str(latter)==='null') return null;
    const n=names.map(norm), a=norm(former), b=norm(latter), found=[];
    if(a===b) { n.forEach((v,i)=>{if(v===a)found.push(i*2);}); }
    else for(let i=0;i<n.length-1;i++) if(n[i]===a&&n[i+1]===b)found.push(i*2+1);
    return found.length===1?found[0]:null;
  }
  function directionFor(stop,course,path,target,destination) {
    const r=ROUTES[course]; if(!r)return null;
    const i=r.indexOf(stationKey(stop)); if(i<0)return null;
    let forward;
    if(target===path.length-1) {
      if(baseName(destination)!==TERMINALS[stop])return null;
      const prior=r.indexOf(stationKey(noOf(path[target-1])));
      if(prior<0||prior===i)return null;
      forward=prior<i;
    } else {
      const next=path.slice(target+1).map(e=>r.indexOf(stationKey(noOf(e)))).find(j=>j>=0&&j!==i);
      if(next===undefined)return null;
      forward=next>i;
      if(stop==='13A'&&forward)return null;
    }
    const upper=course===4&&['33','34','35'].includes(stop)?forward:!forward;
    const dir=upper?'upper':'lower';
    return LABELS[stop][dir]?dir:null;
  }
  function hhmm(epoch) {
    return Number.isFinite(epoch)?new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(epoch)):'--:--';
  }
  function parseClock(raw,base) {
    const m=/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(str(raw));
    if(!m||+m[1]>23||+m[2]>59||+(m[3]||0)>59)return null;
    // 現在のJST日付を基準に、深夜の前日・翌日を区別。
    const jst=base+9*3600000, day=Math.floor(jst/86400000)*86400000;
    let epoch=day-9*3600000+(+m[1]*3600 + +m[2]*60 + +(m[3]||0))*1000;
    if(epoch-base < -12*3600000)epoch+=86400000;
    else if(epoch-base > 12*3600000)epoch-=86400000;
    return epoch;
  }
  function compare(a,b) {
    return (a.sortEpoch===b.sortEpoch?0:a.sortEpoch<b.sortEpoch?-1:1) ||
      ((a.distance??Infinity)===(b.distance??Infinity)?0:(a.distance??Infinity)<(b.distance??Infinity)?-1:1) ||
      (a.trainNo<b.trainNo?-1:a.trainNo>b.trainNo?1:0);
  }
  function precedes(a,b) {
    return a.distance!=null&&b.distance!=null&&a.distance<b.distance&&a.remaining.length>0&&
      a.remaining.length<=b.remaining.length&&a.remaining.every((n,i)=>n===b.remaining[b.remaining.length-a.remaining.length+i]);
  }
  function sort(items,merged) {
    if(merged)return items.slice().sort((a,b)=>(a.sortEpoch===b.sortEpoch?0:a.sortEpoch<b.sortEpoch?-1:1)||(a.trainNo<b.trainNo?-1:a.trainNo>b.trainNo?1:0));
    const p=items.slice(), result=[];
    while(p.length) {
      const available=p.filter(b=>!p.some(a=>precedes(a,b)));
      const next=(available.length?available:p).slice().sort(compare)[0];
      result.push(next);p.splice(p.indexOf(next),1);
    }
    return result;
  }
  function validateData(location) {
    if(!object(location)||!object(location.datas))throw Error('location_data.datas がオブジェクトではありません');
    if(!str(location.time)||!Number.isFinite(Date.parse(location.time)))throw Error('location_data.time が無効です');
    const trains=[];
    for(const [key,g] of Object.entries(location.datas)) {
      if(!object(g)||!Array.isArray(g.trains))throw Error('車両グループ '+key+' の trains が不正です');
      for(const t of g.trains) {
        if(!object(t)||!Array.isArray(t.arriving_estimate))throw Error('車両グループ '+key+' の車両データが不正です');
        trains.push(t);
      }
    }
    return trains;
  }
  function build(data,stopNo,options={}) {
    if(!object(data))throw Error('APIデータがありません');
    if(!Object.hasOwn(STATIONS,stopNo)&&stopNo!==MERGED)throw Error('不明な停留場です');
    const routeFilter=options.routes??[0,1,2,3,4,5];
    const directions=options.directions??['upper','lower'];
    if(!Array.isArray(routeFilter)||!routeFilter.length||routeFilter.some(n=>![0,1,2,3,4,5].includes(n)))throw Error('系統を1つ以上選択してください');
    if(!Array.isArray(directions)||!directions.length||directions.some(x=>!['upper','lower'].includes(x)))throw Error('上段・下段の両方はOFFにできません');
    const now=options.now??Date.now(); if(!Number.isFinite(now))throw Error('判定時刻が無効です');
    const trains=validateData(data.location_data), snapshot=Date.parse(data.location_data.time);
    const age=Math.max(0,now-snapshot);
    const candidates={upper:[],lower:[]}, rejected={}, debug=[];
    function reject(t,reason) { rejected[reason]=(rejected[reason]||0)+1; debug.push({trainNo:str(t.train_no),reason}); }
    for(const t of trains) {
      const dest=str(t.destination_name_ja), trainNo=str(t.train_no);
      if(!dest||dest==='null'||/回送|非営業|試運転|貸切/.test(dest)){reject(t,'対象外行き先');continue;}
      if(!trainNo){reject(t,'車号なし');continue;}
      const path=t.arriving_estimate;
      if(!path.length||path.some(e=>!object(e)||!noOf(e)||!str(e.ja))){reject(t,'経路不明');continue;}
      const names=path.map(e=>str(e.ja)), former=str(t.station_name_former), latter=str(t.station_name_latter);
      const pos=position(names,former,latter);
      const fi=names.map(norm).indexOf(norm(former)), li=names.map(norm).indexOf(norm(latter));
      if(norm(former)!==norm(latter)&&fi>=0&&li>=0&&li<fi){reject(t,'経路と進行方向不一致');continue;}
      const match=e=>stopNo===MERGED?CITY.has(noOf(e)):noOf(e)===stopNo;
      const target=path.findIndex((e,i)=>match(e)&&(pos==null||pos<=i*2));
      if(target<0){reject(t,path.some(match)?'通過済み':'対象停留場なし');continue;}
      const actual=noOf(path[target]);
      const course=/^[1-5]$/.test(str(t.course))?Number(t.course):0;
      // Androidで実機確認済みの入出庫判定。2号系統を一律に消さない。
      const displayCourse=course===2&&(noOf(path[0])==='17'||dest==='浦上車庫')?0:course;
      const possible=course?[course]:[1,2,3,4,5];
      const dirs=[...new Set(possible.map(c=>directionFor(actual,c,path,target,dest)).filter(Boolean))];
      if(dirs.length!==1){reject(t,'方向不明');continue;}
      const dir=dirs[0], clock=parseClock(path[target].time,snapshot);
      const validClock=clock!==null&&clock+60000>=now;
      const arrived=pos===target*2;
      // 経路と停車位置の両方で始発停留場に停車中と確認できる場合のみ。
      const turnback=path.length>1&&pos===0&&norm(former)===norm(latter)&&
        baseName(names[0])!==baseName(dest)&&clock===null;
      // 予想時刻が過ぎても、位置で接近を確認できる場合は車両を除外しない。
      if(!arrived&&!validClock&&pos===null){reject(t,'時刻・位置不明');continue;}
      const time=turnback?'折返':arrived?'到着':validClock?hhmm(clock):'--:--';
      const item={trainNo,course:displayCourse,routingCourse:course,destination:dest,
        direction:dir,time,lowFloor:t.low_floor_flg===true,
        currentLocation:baseName(STATIONS[str(t.station_no)]||former||latter||'位置不明'),
        actualStop:actual,position:pos,distance:pos===null?null:target*2-pos,
        remaining:pos===null?[]:path.slice(Math.ceil(pos/2),target+1).map(noOf),
        estimatedEpoch:clock,sortEpoch:arrived?Math.min(snapshot,now):validClock?clock:Infinity};
      if(candidates[dir].some(a=>a.trainNo===trainNo)){reject(t,'重複車両');continue;}
      candidates[dir].push(item);
    }
    const groups={};
    for(const d of ['upper','lower'])groups[d]=sort(candidates[d],stopNo===MERGED);
    const rows=[];
    for(const d of ['upper','lower'])if(directions.includes(d)&&LABELS[stopNo][d])
      rows.push({direction:d,label:LABELS[stopNo][d],arrivals:groups[d].filter(a=>routeFilter.includes(a.course)).slice(0,3)});
    return {stopNo,stopName:name(stopNo),sourceTime:hhmm(snapshot),snapshotAgeMs:age,
      stale:age>600000,trainCount:trains.length,rows,groups,rejected,debug,
      message:str(data.message&&data.message.message)||'運行情報を取得できません'};
  }
  return Object.freeze({VERSION,MERGED,STATIONS,stopList,position,parseClock,hhmm,build,validateData});
});
