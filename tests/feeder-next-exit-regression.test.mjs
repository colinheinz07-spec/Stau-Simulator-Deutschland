import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const window={};
for(const name of ['traffic-reference','offline-traffic'])
  new Function('window',readFileSync(`web/${name}.js`,'utf8'))(window);
function scenario(kind){
  const sim=window.createLegacyTrafficScenario({roads:[
    ['feed','mainline','A560',3,[[50,7],[50,7.025],[50,7.05]],'',1],
    ['early','ramp','A560',1,[[50,7.025],[50.005,7.025]],'A560 AS 1 · Abfahrt',2],
    ['connector','ramp','A560',2,[[50,7.05],[50.003,7.06]],'AK Test · Überleitung A3',3],
    ['onward','mainline','A3',3,[[50.003,7.06],[50.003,7.075],[50.003,7.09]],'',4],
    ['next','ramp','A3',1,[[50.003,7.075],[50.008,7.075]],'A3 AS 2 · Abfahrt',5],
    ['queue','mainline','A3',3,[[50.003,7.09],[50.003,7.23]],'',6],
    ['incident','mainline','A3',3,[[50.003,7.23],[50.003,7.24]],'',7],
    ['after','mainline','A3',3,[[50.003,7.24],[50.003,7.25],[50.003,7.28]],'',8],
    ['return','ramp','A3',1,[[50.008,7.25],[50.003,7.25]],'A3 AS 3 · Auffahrt',9]
  ]});
  sim.setSimulationStart(Date.parse('2026-11-13T14:00:00Z'));sim.setDemandPercent(200);sim.warmStart();
  sim.setEvent({id:'incident',kind,edgeId:'incident',offsetM:200,lengthM:100,closedLanes:[0,1,2],speedKmh:0,hasShoulder:false,shoulder:'normal'});
  return sim;
}
test('the next AS across a motorway transfer bounds voluntary feeder choices for every incident type',()=>{
  for(const kind of ['accident','roadworks','breakdown','closure']){
    const sim=scenario(kind),fork=sim.edgeActivity('feed').lengthM/2;
    let contrast=0,nextActive=false,earlyActive=false;
    for(let i=0;i<80;i++){
      sim.advance(12);
      const total=sim.routingDelayToDestination('feed',fork,'incident');
      const next=sim.routingDelayToNextExitOnRoute('feed',fork,'incident');
      const early=sim.edgeActivity('early').diversionDemandFraction;
      if(total>=45&&Number.isFinite(next)&&next<45){contrast++;assert.equal(early,0,`${kind}: remote ${total}, next AS ${next}`);}
      if(early>0){assert.ok(Number.isFinite(next)&&next>=45,`${kind}: upstream diversion needs actual 45-minute leg`);earlyActive=true;}
      const late=sim.edgeActivity('next').diversionDemandFraction;
      if(late>0)nextActive=true;
      if(kind==='closure')assert.equal(late,1,'last lawful exit is compulsory for the formal closure');
      assert.ok(Math.abs(sim.totals().conservationResidual)<1e-6);
    }
    assert.ok(contrast>3,`${kind}: exercise a remote jam with a short next-exit approach`);
    assert.ok(nextActive,`${kind}: actual onward AS must divert as the queue grows`);
    assert.ok(earlyActive,`${kind}: continue into genuine spillback above 45 minutes on the feeder route`);
  }
});
