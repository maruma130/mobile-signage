/* DOMに依存しない回帰試験。Nodeとブラウザで同一のテストを実行する。 */
(function(root){
  'use strict';
  const C=typeof module==='object'&&module.exports?require('./signage-core.js'):root.SignageCore;
  const NOW=Date.parse('2026-12-19T11:45:35Z');
  const path=(nos,times={})=>nos.split(' ').map(no=>({no,ja:C.STATIONS[no],time:times[no]??null}));
  function train(extra={}) {
    return {train_no:100,course:1,station_no:'26',station_name_former:'八千代町',station_name_latter:'八千代町',
      destination_name_ja:'崇福寺',low_floor_flg:false,arriving_estimate:path('25 26 27 28 29 30 31 32 33 34 35',{'27':'20:50'}),...extra};
  }
  function data(trains){return {location_data:{time:'2026-12-19T11:44:30Z',datas:{group:{arrow:4,trains}}},message:{message:'試験'}};}
  function run(snapshot) {
    const results=[];
    function test(name,fn){try{fn();results.push({name,ok:true});}catch(e){results.push({name,ok:false,error:e.message});}}
    function eq(a,b){if(JSON.stringify(a)!==JSON.stringify(b))throw Error('実際 '+JSON.stringify(a)+' / 期待 '+JSON.stringify(b));}
    function yes(a){if(!a)throw Error('条件不成立');}
    function throws(fn){let caught=false;try{fn();}catch{caught=true;}yes(caught);}
    function build(t,stop='27',opt={}){return C.build(data(t),stop,{now:NOW,...opt});}
    function rows(t,stop='27',opt={}){return build(t,stop,opt).rows.flatMap(r=>r.arrivals);}
    test('停留場固定リスト40件・統合1件・全件一意',()=>{const s=C.stopList();eq(s.length,40);eq(new Set(s.map(x=>x.no)).size,40);eq(s.filter(x=>x.no===C.MERGED).length,1);});
    test('マスター経度 longtitude を読み取る',()=>{const s=C.stopList({stations:[{station_no:'27',latitude:32.75,longtitude:129.87}]});eq(s.find(x=>x.no==='27').longitude,129.87);});
    test('緯度経度の不正値は採用しない',()=>eq(C.stopList({stations:[{station_no:'27',latitude:999,longtitude:129}]}).find(x=>x.no==='27').latitude,undefined));
    test('datas がオブジェクト・同一位置に複数台',()=>eq(C.validateData(data([train(),train({train_no:101})]).location_data).length,2));
    test('datas 配列はエラー',()=>throws(()=>C.validateData({time:new Date(NOW).toISOString(),datas:[]})));
    test('trains 欠落はエラー',()=>throws(()=>C.validateData({time:new Date(NOW).toISOString(),datas:{a:{}}})));
    test('更新時刻欠落はエラー',()=>throws(()=>C.validateData({datas:{}})));
    test('車両0台でも上下段維持',()=>eq(build([]).rows.map(r=>r.arrivals.length),[0,0]));
    test('方向に arrow を使わない',()=>eq(rows([train()])[0].direction,'lower'));
    test('停留場間の位置判定',()=>eq(C.position(['A','B','C'],'B','C'),3));
    test('停車位置判定',()=>eq(C.position(['A','B','C'],'B','B'),2));
    test('全角表記を正規化',()=>eq(C.position(['市役所（３系）'],'市役所(3系)','市役所(3系)'),0));
    test('重複・曖昧な停車位置は不明',()=>eq(C.position(['A','B','A'],'A','A'),null));
    test('現在地不明は勝手に到着にしない',()=>eq(rows([train({station_name_former:'',station_name_latter:''})])[0].time,'20:50'));
    test('現在地と時刻の両方不明なら除外',()=>eq(rows([train({station_name_former:'',station_name_latter:'',arriving_estimate:path('26 27 28 35')})]).length,0));
    test('到着の判定',()=>eq(rows([train({station_name_former:'長崎駅前',station_name_latter:'長崎駅前'})])[0].time,'到着'));
    test('通過済み車両を除外',()=>eq(rows([train({station_name_former:'長崎駅前',station_name_latter:'五島町'})]).length,0));
    test('経路と逆方向の車両を除外',()=>eq(rows([train({station_name_former:'長崎駅前',station_name_latter:'八千代町'})]).length,0));
    test('過去時刻・接近確認済みは残す',()=>eq(rows([train({arriving_estimate:path('25 26 27 28 35',{'27':'20:40'})})])[0].time,'--:--'));
    test('過去時刻・位置不明なら除外',()=>eq(rows([train({station_name_former:'',station_name_latter:'',arriving_estimate:path('25 26 27 28 35',{'27':'20:40'})})]).length,0));
    test('始発停車中・予想なしは折返',()=>eq(rows([train({station_name_former:'赤迫',station_name_latter:'赤迫',station_no:'11',arriving_estimate:path('11 12 13 27 35')})],'11')[0].time,'折返'));
    test('始発から走り出した車両は折返にしない',()=>eq(rows([train({station_name_former:'赤迫',station_name_latter:'住吉',station_no:'11',arriving_estimate:path('11 12 13 27 35')})],'27')[0].time,'--:--'));
    test('途中停留場で停車中は到着',()=>eq(rows([train({station_name_former:'長崎駅前',station_name_latter:'長崎駅前',arriving_estimate:path('25 26 27 28 35')})])[0].time,'到着'));
    test('終点到着方向',()=>eq(rows([train({station_name_former:'崇福寺',station_name_latter:'崇福寺'})],'35')[0].direction,'lower'));
    test('回送を除外',()=>eq(rows([train({destination_name_ja:'回送'})]).length,0));
    test('試運転を除外',()=>eq(rows([train({destination_name_ja:'試運転'})]).length,0));
    test('2号系統入庫は系統番号なし表示',()=>eq(rows([train({course:2,station_name_former:'長崎駅前',station_name_latter:'八千代町',destination_name_ja:'浦上車庫',arriving_estimate:path('31 30 29 28 27 26 17',{'26':'20:50'})})],'26')[0].course,0));
    test('2号系統出庫は系統番号なし表示',()=>eq(rows([train({course:2,destination_name_ja:'蛍茶屋',arriving_estimate:path('17 26 27 28 31 32 36 37 38 39 40 41 43',{'27':'20:50'})})])[0].course,0));
    test('通常の2号系統は番号を維持',()=>eq(rows([train({course:2,destination_name_ja:'蛍茶屋',arriving_estimate:path('11 26 27 28 31 32 36 37 38 39 40 41 43',{'27':'20:50'})})])[0].course,2));
    test('系統なしを2号系統と推定しない',()=>eq(rows([train({course:null})])[0].course,0));
    test('低床フラグを維持',()=>yes(rows([train({low_floor_flg:true})])[0].lowFloor));
    test('同一方向同一車号を重複表示しない',()=>eq(rows([train(),train()]).length,1));
    test('片方向最大3台',()=>eq(rows([1,2,3,4].map(n=>train({train_no:n}))).length,3));
    test('系統フィルターは最大3台の抽出前',()=>{const t=[1,2,3].map(n=>train({train_no:n}));t.push(train({train_no:4,course:3,arriving_estimate:path('25 26 27 44 45 39 43',{'27':'20:51'}),destination_name_ja:'蛍茶屋'}));eq(rows(t,'27',{routes:[3]}).map(x=>x.trainNo),['4']);});
    test('全系統OFFはエラー',()=>throws(()=>build([],'27',{routes:[]})));
    test('両方向OFFはエラー',()=>throws(()=>build([],'27',{directions:[]})));
    test('下段のみなら1段目に集約',()=>eq(build([train()],'27',{directions:['lower']}).rows.map(r=>r.direction),['lower']));
    test('同一線路では予想時刻より接近順',()=>{const a=train({train_no:1,station_name_former:'八千代町',station_name_latter:'長崎駅前',arriving_estimate:path('25 26 27 28 35',{'27':'20:56'})});const b=train({train_no:2,station_name_former:'スタジアムシティサウス',station_name_latter:'八千代町',arriving_estimate:path('25 26 27 28 35',{'27':'20:48'})});eq(rows([b,a]).map(x=>x.trainNo),['1','2']);});
    test('市役所統合で両系統を合算',()=>{const a=train({train_no:1,course:3,destination_name_ja:'蛍茶屋',station_name_former:'桜町',station_name_latter:'桜町',arriving_estimate:path('27 44 45 39 40 41 43',{'45':'20:48'})});const b=train({train_no:2,course:5,destination_name_ja:'蛍茶屋',station_name_former:'めがね橋',station_name_latter:'めがね橋',arriving_estimate:path('31 32 36 37 38 39 40 41 43',{'38':'20:47'})});eq(rows([a,b],C.MERGED).map(x=>x.trainNo),['2','1']);eq(rows([a,b],'38').map(x=>x.trainNo),['2']);eq(rows([a,b],'45').map(x=>x.trainNo),['1']);});
    test('昭和町通は上段のみ',()=>eq(build([],'13A').rows.map(r=>r.direction),['upper']));
    test('4号系統の崇福寺側は方向反転',()=>{const a=train({course:4,destination_name_ja:'蛍茶屋',station_name_former:'崇福寺',station_name_latter:'思案橋',arriving_estimate:path('35 34 33 32 36 37 38 39 43',{'34':'20:50'})});eq(rows([a],'34')[0].direction,'upper');});
    test('日付またぎの翌日時刻',()=>eq(C.parseClock('00:05',Date.parse('2026-12-19T14:58:00Z')),Date.parse('2026-12-19T15:05:00Z')));
    test('日付またぎの前日時刻',()=>eq(C.parseClock('23:59',Date.parse('2026-12-19T15:05:00Z')),Date.parse('2026-12-19T14:59:00Z')));
    test('無効時刻はnull',()=>eq(C.parseClock('24:01',NOW),null));
    test('10分超の古いデータを識別',()=>yes(build([],'27',{now:NOW+11*60000}).stale));
    if(snapshot){
      const src=snapshot.data??snapshot, at=Date.parse(snapshot.captured_at??src.location_data.time);
      test('保存データ: 全車両読み取り',()=>yes(C.validateData(src.location_data).length>=0));
      test('保存データ: 全40停留場に適用',()=>{for(const s of C.stopList(src.master)){const r=C.build(src,s.no,{now:at});yes(r.rows.every(x=>x.arrivals.length<=3));yes(r.rows.every(x=>new Set(x.arrivals.map(a=>a.trainNo)).size===x.arrivals.length));}});
      if(src.location_data.time==='2026-12-19T11:44:30.115Z'){
        test('保存データ: 18台・39座標',()=>{eq(C.validateData(src.location_data).length,18);eq(C.stopList(src.master).filter(x=>Number.isFinite(x.latitude)).length,39);});
        test('保存データ: 長崎駅前の上段3台',()=>eq(C.build(src,'27',{now:at}).rows[0].arrivals.map(a=>[a.trainNo,a.time,a.course,a.destination]),[['213','到着',3,'赤迫'],['373','20:51',1,'赤迫'],['211','20:54',1,'赤迫']]));
        test('保存データ: 長崎駅前の下段3台',()=>eq(C.build(src,'27',{now:at}).rows[1].arrivals.map(a=>[a.trainNo,a.time,a.course,a.destination]),[['1506','到着',3,'蛍茶屋'],['1305','20:50',1,'崇福寺'],['302','20:58',3,'蛍茶屋']]));
      }
    }
    return results;
  }
  if(typeof module==='object'&&module.exports)module.exports=run;
  else root.runSignageCoreTests=run;
})(typeof globalThis==='undefined'?this:globalThis);
