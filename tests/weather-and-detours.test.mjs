import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('Schneefall senkt Geschwindigkeit und Kapazität bei gleicher Nachfrage',()=>{
 const w={};
 for(const file of ['traffic-reference','offline-traffic'])
   new Function('window',readFileSync('web/'+file+'.js','utf8'))(w);
 const s=w.createLegacyTrafficScenario({roads:[['a','mainline','A3',3,[[50.5,7.8],[50.4,7.83]],'',1]]});
 s.setSimulationStart(Date.parse('2026-11-19T15:30:00+01:00'));
 s.warmStart();s.advance(12);
 const dry=s.edgeActivity('a');
 s.setWeather('heavySnow');s.advance(120);
 const snow=s.edgeActivity('a');
 assert.ok(snow.operatingCapacityVph<dry.operatingCapacityVph*.8&&snow.operatingCapacityVph>dry.operatingCapacityVph*.6);
 assert.ok(snow.sectionSpeedKmh<=45&&dry.sectionSpeedKmh>80);
 assert.ok(s.totals().conservationResidual<1e-6);
 s.setWeather('dry');s.advance(120);
 assert.ok(s.edgeActivity('a').sectionSpeedKmh>45);
});

test('A66 – gesperrter Abschnitt führt über eine andere Anschlussstelle zurück',()=>{
 const w={};
 for(const file of ['data/bast-profiles','traffic-reference','legacy-geometry','offline-traffic'])
   new Function('window',readFileSync('web/'+file+'.js','utf8'))(w);
 const d=w.STAU_LEGACY_GEOMETRY,s=w.createLegacyTrafficScenario(d);
 s.setSimulationStart(Date.parse('2026-12-26T18:00:00+01:00'));
 s.warmStart();
 const edgeId='A66-102343520',lanes=d.roads.find(r=>r[0]===edgeId)[3];
 s.setEvent({id:'c',edgeId,offsetM:200,kind:'closure',lengthM:100,
   closedLanes:Array.from({length:lanes},(_,i)=>i),speedKmh:0,shoulder:'normal',hasShoulder:false});
 s.advance(48);
 const t=s.totals();
 assert.ok(t.detourFlows.some(([label,n])=>/Kriftel .* → .*Zeilsheim/.test(label)&&n>0));
 assert.ok(!t.detourFlows.some(([label])=>label.startsWith("A66 AS 14 Frankfurt-Zeilsheim →")));
 for(const [label] of t.detourFlows){
   const [exit,entry]=label.split(' → ');
   assert.notEqual(exit,entry);
 }
 assert.ok(Math.abs(t.detourFlows.reduce((sum,row)=>sum+row[1],0)-t.vehiclesOnDetours)<1e-6);
 assert.ok(Math.abs(t.conservationResidual)<1e-6);
});

test('Schneefront auf 23 km – zäher Verkehr, lokaler Rückstau und freie Erholung',()=>{
 const w={};
 for(const file of ['traffic-reference','offline-traffic'])
   new Function('window',readFileSync('web/'+file+'.js','utf8'))(w);
 const s=w.createLegacyTrafficScenario({roads:[
   ['a','mainline','A3',3,[[50.5,7.8],[50.4,7.83]],'',1],
   ['b','mainline','A3',2,[[50.4,7.83],[50.3,7.87]],'',2]
 ]});
 s.setSimulationStart(Date.parse('2026-11-19T15:30:00+01:00'));
 s.setDemandPercent(70);s.warmStart();s.advance(12);
 s.setWeather('heavySnow');s.advance(12);
 assert.ok(s.edgeActivity('a').sectionSpeedKmh>60);
 for(let i=1;i<30;i++)s.advance(12);
 const bands=['a','b'].flatMap(id=>s.visualBands(id));
 const metres=color=>bands.filter(b=>b.color===color).reduce((sum,b)=>sum+b.toM-b.fromM,0);
 assert.ok(metres('slow')>10000);
 assert.ok(metres('jam')>1000);
 assert.ok(metres('standstill')<1000);
 assert.ok(bands.every(b=>b.color!=='standstill'||b.worstKmh<=10));
 s.setWeather('dry');
 for(let i=0;i<30;i++)s.advance(12);
 assert.ok(s.edgeActivity('a').sectionSpeedKmh>80);
 assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
});
