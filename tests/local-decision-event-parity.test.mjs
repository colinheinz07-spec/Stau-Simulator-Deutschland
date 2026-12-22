import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const window={};
for(const name of ['traffic-reference','offline-traffic'])
  new Function('window',readFileSync('web/'+name+'.js','utf8'))(window);

function scenario(kind,ref='A3'){
  const sim=window.createLegacyTrafficScenario({roads:[
    ['a','mainline',ref,3,[[50,7],[50,7.06]],'',1],
    ['b','mainline',ref,3,[[50,7.06],[50,7.12]],'',2],
    ['c','mainline',ref,3,[[50,7.12],[50,7.18]],'',3],
    ['d','mainline',ref,3,[[50,7.18],[50,7.22]],'',4],
    ['early','ramp',ref,1,[[50,7.06],[50.005,7.06]],'AS 1 · Abfahrt',5],
    ['last','ramp',ref,1,[[50,7.12],[50.005,7.12]],'AS 2 · Abfahrt',6],
    ['return','ramp',ref,1,[[50.005,7.18],[50,7.18]],'AS 3 · Auffahrt',7]
  ]});
  sim.setSimulationStart(Date.parse('2026-11-13T14:00:00Z'));
  sim.setDemandPercent(200);sim.warmStart();
  sim.setEvent({id:'incident',kind,edgeId:'c',offsetM:3000,lengthM:100,
    closedLanes:[0,1,2],speedKmh:0,shoulder:'normal',hasShoulder:false});
  return sim;
}
function check(sim,mandatory=false){
  let remoteHeavy=false,localActive=false,lastActive=false,seenShort=false;
  const samples=[];
  for(let i=0;i<55;i++){
    sim.advance(12);
    const offset=sim.edgeActivity('a').lengthM;
    const leg=sim.localRoutingDecisionDelay('a',offset);
    const connected=sim.physicalApproachDelay('a',offset);
    const next=sim.routingDelayToNextExit('a',offset);
    if(next>6&&next<12)seenShort=true;
    const early=sim.edgeActivity('early').diversionDemandFraction;
    const late=sim.edgeActivity('last').diversionDemandFraction;
    if(leg<45){
      assert.equal(early,0,`premature voluntary exit: ${leg} min locally, ${connected} min connected`);
      if(sim.routingDelayAhead('a',offset)>=45&&connected<45)remoteHeavy=true;
    }
    assert.ok(early<=sim.diversionShare(leg)+.005,`local ${leg} min: ${early}`);
    if(early>0)localActive=true;
    if(late>0)lastActive=true;
    if(mandatory)assert.equal(late,1,'last physically reachable exit is compulsory');
    assert.ok(Math.abs(sim.totals().conservationResidual)<1e-6);
    samples.push([leg,early,late]);
  }
  assert.ok(localActive&&lastActive,'local delay eventually justifies a voluntary earlier exit');
  if(!mandatory)assert.ok(remoteHeavy,'exercise remote congestion exceeding 45 minutes while the next AS is still reachable');
  assert.ok(seenShort,'exercise a short local queue around eight minutes');
  return samples;
}
test('roadworks, accident and breakdown use identical local decisions for identical physical restriction',()=>{
  const results=['accident','roadworks','breakdown'].map(kind=>check(scenario(kind)));
  assert.deepEqual(results[1],results[0]);
  assert.deepEqual(results[2],results[0]);
});
test('full closure mandates only its last legal exit; the earlier decision still obeys 45 minutes',()=>{
  check(scenario('closure'),true);
});
