import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

function scenario(ref='A4',withExits=true){
  const w={};
  for(const name of ['traffic-reference','offline-traffic'])
    new Function('window',readFileSync('web/'+name+'.js','utf8'))(w);
  const roads=[
    ['a','mainline',ref,3,[[50,7],[50,7.02]],'',1],
    ['b','mainline',ref,3,[[50,7.02],[50,7.04]],'',2],
    ['c','mainline',ref,3,[[50,7.04],[50,7.10]],'',3]
  ];
  if(withExits)roads.push(
    ['out','ramp',ref,1,[[50,7.02],[50.005,7.02]],'AS 1 · Abfahrt',4],
    ['out2','ramp',ref,1,[[50,7.04],[50.005,7.04]],'AS 2 · Abfahrt',5]
  );
  const s=w.createLegacyTrafficScenario({roads});
  s.setSimulationStart(Date.parse('2026-11-28T14:00:00Z'));
  s.setDemandPercent(withExits?200:100);
  s.warmStart();
  s.setEvent({id:'x',kind:'accident',edgeId:'c',offsetM:3000,lengthM:100,
    closedLanes:[0,1,2],speedKmh:0,shoulder:'normal',hasShoulder:false});
  return s;
}

for(const ref of ['A3','A4','A1'])test(ref+': upstream exit activation does not switch off the later exit',()=>{
  const s=scenario(ref);
  let firstEarly=-1,firstLate=-1;
  for(let i=0;i<40;i++){
    s.advance(12);
    const a=s.edgeActivity('out').diversionDemandFraction;
    const b=s.edgeActivity('out2').diversionDemandFraction;
    if(a>0&&firstEarly<0)firstEarly=i;
    if(b>0&&firstLate<0)firstLate=i;
    if(i>=19&&i%5===4){
      assert.ok(a>=.20, 'upstream escape remains active');
      assert.ok(b>=.20, 'later escape retains its own decision');
    }
    assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
  }
  assert.ok(firstLate>=0&&firstEarly>firstLate);
  assert.equal(s.diversionShare(30),0);
  assert.equal(s.diversionShare(480),1);
  s.removeEvent('x');s.setDemandPercent(25);
  for(let i=0;i<120;i++){s.advance(12);assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);}
  assert.equal(s.jamSummaries().length,0);
  assert.equal(s.edgeActivity('out').diversionDemandFraction,0);
  assert.equal(s.edgeActivity('out2').diversionDemandFraction,0);
});

test('unrestricted three-lane motorway restores discharge after incident removal',()=>{
  const s=scenario('A4',false);
  for(let i=0;i<30;i++)s.advance(12);
  assert.ok(s.jamSummaries().length>0);
  s.removeEvent('x');s.setDemandPercent(25);
  for(let i=0;i<6;i++)s.advance(12);
  const e=s.edgeActivity('c',3200);
  assert.ok(e.operatingCapacityVph>=.96*e.capacityVph-1e-6);
  assert.ok(e.sectionVph>=4700);
  for(let i=0;i<60;i++){s.advance(12);assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);}
  assert.equal(s.jamSummaries().length,0);
});
