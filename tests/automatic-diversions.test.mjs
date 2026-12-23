import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

function model(real=false){
  const window={};
  const math=Object.create(Math);
  math.random=()=>0;
  for(const name of ['traffic-reference',...(real?['legacy-geometry']:[]),'offline-traffic'])
    new Function('window','globalThis',readFileSync('web/'+name+'.js','utf8'))(window,Object.assign(Object.create(globalThis),{Math:math}));
  const s=window.createLegacyTrafficScenario(window.STAU_LEGACY_GEOMETRY??{roads:[
    ['road','mainline','A3',3,[[50,7],[50,7.1]],'',1]
  ]});
  s.setSimulationStart(Date.parse('2026-11-13T14:00:00Z'));
  s.warmStart();
  return s;
}

test('random events use simulated minutes, release lanes and expire even when generation stops',()=>{
  const s=model();
  s.configureRandomEvents({frequency:'real',severity:'major',weather:false});
  s.advance(11);
  assert.equal(s.listEvents().length,0);
  s.advance(1);
  const e=s.listEvents()[0];
  assert.ok(e.automatic);
  assert.equal(e.closedLanes.length,3);
  s.configureRandomEvents({frequency:'off'});
  s.advance(60);
  assert.equal(s.listEvents()[0].phase,'Absicherung und Bergung');
  for(let i=0;i<4;i++)s.advance(120);
  assert.equal(s.listEvents()[0].closedLanes.length,2);
  s.advance(120);
  assert.equal(s.listEvents().length,0);
  assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
});

test('A3 north closure preserves independent Montabaur entries and both local Höhr exits',()=>{
  const s=model(true);
  s.setEvent({id:'closure',kind:'closure',edgeId:'A3-25993915',offsetM:100,lengthM:200,
    closedLanes:[0,1,2],speedKmh:0,shoulder:'normal',hasShoulder:false});
  for(let i=0;i<15;i++)s.advance(12);
  for(const id of ['23208523','1391773490','535229028'])
    assert.equal(s.edgeActivity('extra-heumar-'+id).localSourceDetourFraction,0);
  for(const id of ['25149856','26923440']){
    const entry=s.detourRouteAccounting().find(x=>x.terminalEdgeId==='extra-heumar-'+id);
    assert.ok(entry?.arrived>0,JSON.stringify(entry));
    assert.ok(Math.abs(entry.residual)<1e-6);
  }
  assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
});
