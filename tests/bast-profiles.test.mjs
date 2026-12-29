import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createTrafficScenario} from '../web/simulation-controller.js';
import {sampleNetwork} from './fixture.mjs';

const w={};
for(const script of ["data/bast-profiles","traffic-reference","legacy-geometry","offline-traffic"]){
  const source=readFileSync('web/'+script+'.js','utf8');
  new Function("window",source)(w);
}
const traffic=w.StauTrafficReference,stations=w.StauBastStations;
const instant=Date.parse("2026-11-19T16:30:00+01:00");
const road=(ref,point,end)=>traffic.referenceForRoad(["test","mainline",ref,3,[point,end]]);
function atStation(id,sign=1){
  const s=stations.find(s=>s.id===id);
  const delta={N:[.025,0],S:[-.025,0],W:[0,-.025],O:[0,.025]}[s.first];
  return road("A"+s.road,[s.lat,s.lon],[s.lat+sign*delta[0],s.lon+sign*delta[1]]);
}

test("Nationaler Katalog mit getrennten Wochengängen und geprüften Jahreswerten",()=>{
  assert.equal(traffic.stationCount,1063);
  assert.equal(new Set(stations.map(s=>s.road)).size,100);
  assert.equal(traffic.weeklyCount,947);
  assert.equal(stations.filter(s=>s.year===2025).length,953);
  assert.equal(new Set(stations.map(s=>s.id)).size,stations.length);
  for(const s of stations){
    assert.ok(s.dtv>s.dtv1&&s.dtv1>0);
    if(!s.hours)continue;
    assert.equal(s.hours.length,336);
    assert.ok(s.hours.every(n=>Number.isInteger(n)&&n>=0));
    if(s.month)assert.ok(Math.abs(s.month.reduce((a,b)=>a+b,0)-12000)<=6);
  }
  for(const [id,dtv] of [[7778,106916],[7779,86559],[7130,48121],[7131,70327],[7132,55437],[7133,29244]]){
    const p=atStation(id);
    assert.equal(p.section.dtv,dtv);
    assert.equal(p.section.method,"station");
    assert.equal(p.section.stations[0].id,id);
  }
  assert.equal(atStation(7131).section.heavyEstimated,true);
});

test("Dernbach – Richtungen ergeben zusammen den DTV, Stunden bleiben richtungsabhängig",()=>{
  const north=atStation(7778),south=atStation(7778,-1);
  assert.equal(north.section.directional,53004);
  assert.equal(south.section.directional,53912);
  assert.equal(north.section.heavy,18722/106916);
  const rate=p=>traffic.sectionRate(p,instant);
  assert.notEqual(rate(north),rate(south));
  for(const profile of [north,south]){
    const {parts,directional}=profile.section;
    const week=parts[0].week.hours;
    assert.ok(Math.abs(week.reduce((a,b)=>a+b,0)/7-1)<1e-10);
    assert.ok(Math.abs(rate(profile)-week[4*24+16]*directional*parts[0].month[10]/1000)<.01);
    const night=Date.parse("2026-11-19T02:30:00+01:00");
    assert.ok(traffic.sectionRate(profile,night)<rate(profile)/3);
    assert.ok(traffic.sectionRate(profile,night,"ramp")<=traffic.sectionRate(profile,night));
    assert.ok(traffic.sectionRate(profile,instant-60000)>rate(profile)*.95);
  }
  assert.ok(traffic.laneCapacity(north.section,3)<traffic.laneCapacity(atStation(7133).section,3));
  assert.equal(traffic.laneCapacity(north.section,3),traffic.laneCapacity({...north.section,dtv:12000},3));
});

test("Nur passende Autobahn, begrenzte Interpolation und gekennzeichnete Schätzungen",()=>{
  const between=road('A 48',[50.420,7.605],[50.440,7.66]);
  assert.equal(between.section.method,"interpolated");
  assert.ok(between.section.dtv>48121&&between.section.dtv<70327);
  const unknown=road('A999',[50.45367,7.77734],[50.46,7.8]);
  assert.equal(unknown.section.method,"estimate");
  assert.deepEqual(unknown.section.stations,[]);
  assert.match(traffic.describeReference(traffic.referenceInfo(unknown,instant)),/Schätzung/);
  assert.ok(traffic.sectionRate(unknown,instant)>0);
  assert.equal(road('B9',[50.45,7.77],[50.46,7.77]).peakVph,0);
  for(const ref of [1,2,3,4,5,7,8,9,24,48,61,73,81,100,555]){
    const site=stations.find(s=>s.road===ref);
    assert.ok(site,"A"+ref);
    const p=atStation(site.id);
    assert.equal(p.section.dtv,site.dtv);
    assert.ok(traffic.sectionRate(p,instant)>0);
  }
});

test("Gesamte Standardkarte – Quellen, lange Abschnitte, Baustelle, Sperrung und Bilanz",()=>{
  const data=w.STAU_LEGACY_GEOMETRY,model=w.createLegacyTrafficScenario(data);
  model.setSimulationStart(instant);
  const main=data.roads.filter(r=>r[1]==="mainline"&&model.hasEdge(r[0]));
  const sources=model.sourceProfiles();
  assert.equal(sources.length,424);
  const city=['A4-132624438','extra-heumar-132530906'];
  assert.equal(city.reduce((n,id)=>n+model.edgeActivity(id).sourcePeakVph,0),2300);
  for(const id of ['extra-heumar-132530906','extra-heumar-132624380','extra-heumar-202731874'])
    assert.ok(model.reachable(id),id);
  assert.equal(sources.filter(s=>s.kind==="mainline").length,31);
  assert.ok(sources.every(s=>s.reference?.dtv>0&&s.peakVph>0&&Number.isFinite(s.peakVph)));
  assert.equal(main.length,3394);
  assert.equal(new Set(main.map(r=>r[2])).size,21);
  let estimated=0;
  const refs=new Map(stations.map(s=>[s.id,"A"+s.road]));
  for(const [id,,ref] of main){
    const a=model.edgeActivity(id);
    assert.ok(a.reachable&&a.reference?.dtv>0&&a.capacityVph>0,id);
    assert.ok(a.reference.stations.every(s=>refs.get(s.id)===ref),id);
    if(a.reference.method==="estimate")estimated++;
  }
  assert.equal(estimated,19);
  assert.notEqual(model.edgeActivity("extra-a4-olpe").reference.dtv,
    model.edgeActivity("extra-a4-olpe",13000).reference.dtv);
  model.warmStart();
  const id="A3-310863190",capacity=model.edgeActivity(id).capacityVph;
  assert.ok(model.totals().vehiclesOnNetwork>0);
  model.setDemandPercent(0);
  model.setEvent({id:'work',edgeId:id,kind:'roadworks',offsetM:0,lengthM:100,
    closedLanes:[0,1],speedKmh:60,shoulder:'normal',hasShoulder:false});
  model.advance(2);
  assert.equal(model.totals().generatedVehicles,0);
  const work=model.edgeActivity(id);
  assert.equal(work.capacityVph,capacity);
  assert.ok(work.operatingCapacityVph>1000&&work.operatingCapacityVph<capacity/3);
  model.removeEvent('work');
  model.setDemandPercent(100);
  model.setMode(id,'closure');
  model.advance(3);
  assert.equal(model.edgeActivity(id).operatingCapacityVph,0);
  assert.ok(model.totals().generatedVehicles>0);
  assert.ok(Math.abs(model.totals().conservationResidual)<1e-6);
  model.reset(true);
  assert.equal(model.edgeActivity(id).operatingCapacityVph,capacity);
});

test("Kachelansicht nutzt BASt auch bei alten OSM-Kapazitäten, ohne die Kacheln zu verändern",t=>{
  globalThis.StauTrafficReference=traffic;
  t.after(()=>delete globalThis.StauTrafficReference);
  const graph=sampleNetwork(),edge=graph.edges[0];
  edge.lengthM=1200;
  edge.geometry=[[50.45367,7.77734],[50.466,7.765]];
  const scenario=createTrafficScenario(graph);
  scenario.setSimulationStart(instant);
  assert.equal(scenario.sourceCount(),1);
  assert.equal(scenario.referenceInfo(edge.id).dtv,106916);
  assert.equal(edge.capacityPerLaneVph,2100);
  const capacity=traffic.laneCapacity(atStation(7778).section,3)*3;
  assert.equal(scenario.nominalCapacityVph(edge.id),capacity);
  assert.equal(scenario.operatingCapacityVph(edge.id),capacity);
  const stats=scenario.advance(30);
  assert.ok(Math.abs(stats.generatedVehicles*60-traffic.sectionRate(atStation(7778),instant))<.1);
  assert.ok(Math.abs(stats.conservationResidual)<1e-6);
});
