import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Standardkarte verbindet die neuen Außenäste in beiden Richtungen',()=>{
  const w={};
  for(const file of ['data/bast-profiles','traffic-reference','legacy-geometry','offline-traffic'])
    new Function('window',readFileSync('web/'+file+'.js','utf8'))(w);
  const data=w.STAU_LEGACY_GEOMETRY,s=w.createLegacyTrafficScenario(data);
  const routes=[
    ['A1-346365339','A1-10261295','A1'],
    ['A1-27826361','A1-31661429','A1'],
    ['A3-1262110156','A3-323878105','A3'],
    ['A3-323878113','A3-1262110153','A3'],
    ['A1-346365339','A553-36770355','A1,A553'],
    ['A553-48181057','A1-31661429','A553,A1'],
    ['A61-1033002421','A61-55751508','A61'],
    ['A61-30169400','A61-1033002416','A61'],
    ['A66-26517239','A66-25119823','A66'],
    ['A66-171856014','A66-26517242','A66'],
    ['A66-26517239','A3-1262110153','A66,A3'],
    ['A3-1262110156','A66-26517242','A3,A66'],
    ['A3-1262110156','A4-28577893','A3,A4'],
    ['A4-25623985','A3-1262110153','A4,A3'],
    ['A3-1262110156','A542-327576810','A3,A542'],
    ['A542-327576807','A3-323878105','A542,A3'],
    ['A3-1262110156','A661-42937217','A3,A661'],
    ['A661-43893037','A3-1262110153','A661,A3'],
    ['A66-3995698','A5-4492208','A66,A5'],
    ['A66-23658583','A5-4492208','A66,A648,A5'],
    ['A5-1412370655','A66-23658569','A5,A648,A66']
  ];
  for(const [a,b,refs] of routes){
    const path=s.directedPathInfo(a,b);
    assert.equal(path?.motorways.join(','),refs,a+' → '+b);
    if(refs.includes('A553'))assert.ok(path.minutes<30,'direkte Überleitung Bliesheim');
  }
  for(const name of ['Wermelskirchen','Blankenheim','AD Langenfeld','AK Offenbacher Kreuz',
    'Brühl-Nord','Rheinböllen','Overath','Wiesbaden-Erbenheim','AK Nordwestkreuz Frankfurt']){
    assert.ok(data.junctions.some(j=>j[2]===name),name);
    assert.ok(data.roads.some(r=>r[1]==='ramp'&&r[5].includes(name)&&s.reachable(r[0])),name);
  }
  const merheim=data.roads.find(r=>r[6]===132624458);
  assert.equal(merheim[2],'A4');
  assert.match(merheim[5],/Köln-Merheim/);
  assert.ok(s.reachable(merheim[0]));
  for(const id of ['A3-194765093','A3-332121766','A61-824372859','A1-315791980','A553-235108899']){
    assert.equal(s.edgeActivity(id).source,false,'keine doppelte Einspeisung auf '+id);
  }
});

test('Mönchhof – Kelsterbach nutzt Raunheim statt Niedernhausen und keine Rastplätze',()=>{
  const w={};
  for(const file of ['data/bast-profiles','traffic-reference','legacy-geometry','offline-traffic'])
    new Function('window',readFileSync('web/'+file+'.js','utf8'))(w);
  const d=w.STAU_LEGACY_GEOMETRY,s=w.createLegacyTrafficScenario(d);
  for(const way of [4644373,319057518,8029953,383109244,29298467,32793353,457985843,512285581,753635707,21361532]){
    const r=d.roads.find(row=>row[6]===way);
    assert.ok(r&&!s.hasEdge(r[0]),String(way));
  }
  s.setSimulationStart(Date.parse('2026-12-26T18:00:00+01:00'));
  s.warmStart();
  s.setEvent({id:'c',edgeId:'A3-23598758',offsetM:200,kind:'closure',lengthM:100,
    closedLanes:[0,1,2],speedKmh:0,shoulder:'normal',hasShoulder:false});
  for(let i=0;i<4;i++)s.advance(12);
  const t=s.totals();
  assert.ok(t.detourFlows.some(([label,n])=>label.startsWith('A3 AS 48 Raunheim → A3 AS 50')&&n>0));
  assert.ok(!t.detourFlows.some(([label])=>label.includes('Niedernhausen')));
  assert.equal(s.edgeActivity('extra-heumar-5200066').diversionDemandFraction,0);
  assert.ok(Math.abs(t.conservationResidual)<1e-6);
});

test('Wiesbadener Kreuz – freie Anfahrt bis zur A66 bleibt bei Baustelle und Sperrung nutzbar',()=>{
  const w={};
  for(const file of ['data/bast-profiles','traffic-reference','legacy-geometry','offline-traffic'])
    new Function('window',readFileSync('web/'+file+'.js','utf8'))(w);
  const data=w.STAU_LEGACY_GEOMETRY;
  data.roads=data.roads.filter(r=>r[4][0][1]>8.25);
  const edgeId='A3-41773457',lanes=data.roads.find(r=>r[0]===edgeId)[3];
  for(const kind of ['closure','roadworks']){
    const s=w.createLegacyTrafficScenario(data);
    s.setSimulationStart(Date.parse('2026-12-26T18:00:00+01:00'));
    s.warmStart();
    s.setEvent({id:'c',edgeId,offsetM:200,kind,lengthM:100,
      closedLanes:kind==='closure'?Array.from({length:lanes},(_,i)=>i):[0,1],
      speedKmh:kind==='closure'?0:20,shoulder:'normal',hasShoulder:false});
    for(let i=0;i<(kind==='closure'?12:45);i++)s.advance(12);
    const {detourFlows,conservationResidual}=s.totals();
    assert.ok(Math.abs(conservationResidual)<1e-6);
    assert.ok(detourFlows.some(([path,n])=>/Wallau.*Niedernhausen/.test(path)&&n>0),JSON.stringify(detourFlows));
    assert.ok(!detourFlows.some(([path])=>/Frankfurt-Süd|Neu-Isenburg|Offenbach/.test(path)),JSON.stringify(detourFlows));
  }
});

test('Raunheim Richtung Köln – A5, A648 und A66 vor einer weiträumigen Ortsumleitung',()=>{
  const w={};
  for(const file of ['data/bast-profiles','traffic-reference','legacy-geometry','offline-traffic'])
    new Function('window',readFileSync('web/'+file+'.js','utf8'))(w);
  const data=w.STAU_LEGACY_GEOMETRY;
  data.roads=data.roads.filter(r=>r[4][0][1]>8.25);
  const s=w.createLegacyTrafficScenario(data),edgeId='A3-25163632';
  s.setSimulationStart(Date.parse('2026-12-26T18:00:00+01:00'));
  s.warmStart();
  s.setEvent({id:'c',edgeId,offsetM:200,kind:'closure',lengthM:100,
    closedLanes:Array.from({length:data.roads.find(r=>r[0]===edgeId)[3]},(_,i)=>i),
    speedKmh:0,shoulder:'normal',hasShoulder:false});
  s.advance(12);
  const path=s.validatedMotorwayBypasses('c').find(p=>p.motorways.join(',')==='A5,A648,A66,A3');
  assert.ok(path);
  assert.ok(s.detourRouteAccounting().some(r=>r.terminalEdgeId===path.targetEdgeId&&r.assigned>0&&Math.abs(r.residual)<1e-6));
  assert.ok(!s.totals().detourFlows.some(([label])=>/Frankfurt-Süd|Offenbach/.test(label)));
});

test('Langer Unfall vor Niedernhausen – keine geschätzte Überlandroute ab Frankfurt-Süd oder Offenbach',()=>{
  const w={};
  for(const file of ['data/bast-profiles','traffic-reference','legacy-geometry','offline-traffic'])
    new Function('window',readFileSync('web/'+file+'.js','utf8'))(w);
  const data=w.STAU_LEGACY_GEOMETRY;
  data.roads=data.roads.filter(r=>r[4][0][1]>8.25);
  const s=w.createLegacyTrafficScenario(data);
  s.setSimulationStart(Date.parse('2026-12-30T12:17:00+01:00'));
  s.warmStart();
  s.setEvent({id:'c',edgeId:'A3-25214529',offsetM:20,kind:'accident',lengthM:100,
    closedLanes:[0,1,2],speedKmh:0,shoulder:'normal',hasShoulder:false});
  let wallau=false;
  for(let minute=1;minute<=160;minute++){
    s.advance(12);
    if(minute%5)continue;
    const {detourFlows,conservationResidual}=s.totals();
    assert.ok(Math.abs(conservationResidual)<1e-6);
    for(const [route,n] of detourFlows){
      if(/Wallau.*Niedernhausen/.test(route)&&n>1)wallau=true;
      if(/(Frankfurt-Süd|Offenbach).*→ A3 .*?(Idstein|Niedernhausen)/.test(route))
        assert.ok(n<1e-6,minute+' min '+route+' '+n);
    }
  }
  assert.ok(wallau);
});
