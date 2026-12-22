import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

function scenario(){
  const window={};
  for(const name of ['traffic-reference','offline-traffic'])
    new Function('window',readFileSync('web/'+name+'.js','utf8'))(window);
  const sim=window.createLegacyTrafficScenario({roads:[
    ['approach','mainline','A3',3,[[50,7],[50,7.03],[50,7.08],[50,7.14],[50,7.145]],'',1],
    ['blocked','mainline','A3',3,[[50,7.145],[50,7.18]],'',2],
    ['after','mainline','A3',3,[[50,7.18],[50,7.19],[50,7.22]],'',3],
    ['early','ramp','A3',1,[[50,7.03],[50.006,7.03]],'AS 1 · Abfahrt',4],
    ['middle','ramp','A3',1,[[50,7.08],[50.006,7.08]],'AS 2 · Abfahrt',5],
    ['last','ramp','A3',1,[[50,7.14],[50.006,7.14]],'AS 3 · Abfahrt',6],
    ['return','ramp','A3',1,[[50.006,7.19],[50,7.19]],'AS 4 · Auffahrt',7]
  ]});
  sim.setSimulationStart(Date.parse('2026-11-13T15:00:00Z'));
  sim.setDemandPercent(160);
  sim.warmStart();
  sim.setEvent({id:'closure',edgeId:'blocked',kind:'closure',offsetM:0,lengthM:100,
    closedLanes:[0,1,2],speedKmh:0,shoulder:'normal',hasShoulder:false});
  return sim;
}

test('nationwide voluntary routing starts at 45 minutes and grows progressively',()=>{
  const s=scenario();
  for(const [delay,expected] of [[0,0],[44.99,0],[45,.20],[60,.25],[90,.35],
    [120,.45],[180,.65],[240,.85],[285,1],[300,1]])
    assert.ok(Math.abs(s.diversionShare(delay)-expected)<1e-9, String(delay));
  assert.equal(s.wideDiversionShare(44.99),0);
  assert.equal(s.wideDiversionShare(60),s.diversionShare(60));
});

test('closure activates the nearer exit first and releases both choices as their remaining delay clears',()=>{
  const s=scenario();
  let earlyActive=false,middleFirst=false,earlyReleased=false,retreat=0;
  // Force a real recovery WITHOUT reopening the mandatory last exit.
  // Keep a small stream of new drivers so a zero share means a choice,
  // not that the last arrivals have already left the network.
  for(let minute=0;minute<600;minute++){
    if(minute===100)s.setDemandPercent(10);
    s.advance(12);
    const early=s.edgeActivity('early'),middle=s.edgeActivity('middle'),last=s.edgeActivity('last');
    assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
    for(const id of ['approach','blocked','after','early','middle','last','return'])
      assert.ok(Math.abs(s.edgeActivity(id).balanceResidualLastStep)<1e-6,id);
    assert.equal(last.diversionDemandFraction,1);
    assert.ok(s.edgeActivity('blocked').enteredVph<1);
    if(middle.diversionDemandFraction>0&&early.diversionDemandFraction===0&&!earlyActive)middleFirst=true;
    if(early.diversionDemandFraction>0)earlyActive=true;
    const length=s.edgeActivity('approach').lengthM;
    const remaining=s.routingDelayAhead('approach',length*.03/.145);
    if(earlyActive&&remaining>60&&s.routingDelayToNextExit('approach',length*.03/.145)<3){
      assert.ok(early.diversionDemandFraction>.19&&middle.diversionDemandFraction>.19);
      retreat++;
    }
    if(earlyActive&&remaining<40&&early.diversionDemandFraction===0&&middle.diversionDemandFraction===0)
      earlyReleased=true;
    for(const [activity,offset] of [[early,length*.03/.145],[middle,length*.08/.145]]){
      const leg=s.localRoutingDecisionDelay('approach',offset);
      assert.ok(activity.diversionDemandFraction<=s.diversionShare(leg)+.005);
    }
    assert.ok(last.departedVph<=last.localDischargeLimitVph+10);
    if(earlyReleased)break;
  }
  assert.ok(middleFirst&&earlyActive&&retreat>5&&earlyReleased,
    'the earlier exit is activated only as its approach becomes congested and released again');
});

test('24-hour closure and recovery conserve global and section inventories',()=>{
  const s=scenario();
  for(let minute=0;minute<1440;minute++){
    if(minute===720){s.removeEvent('closure');s.setDemandPercent(25);}
    s.advance(12);
    assert.ok(Math.abs(s.totals().conservationResidual)<1e-6,String(minute));
    for(const id of ['approach','blocked','after','early','middle','last','return'])
      assert.ok(Math.abs(s.edgeActivity(id).balanceResidualLastStep)<1e-6,id);
  }
  assert.equal(s.totals().simSeconds,86400);
  assert.equal(s.jamSummaries().length,0);
  assert.ok(s.totals().returnedVehicles>0);
});

test('next signed AS at the start of a following OSM Way is a real local decision',()=>{
  const window={};
  for(const name of ['traffic-reference','offline-traffic'])
    new Function('window',readFileSync('web/'+name+'.js','utf8'))(window);
  const sim=window.createLegacyTrafficScenario({roads:[
    ['a','mainline','A3',3,[[50,7],[50,7.01],[50,7.02]],'',1],
    ['b','mainline','A3',3,[[50,7.02],[50,7.04]],'',2],
    ['c','mainline','A3',3,[[50,7.04],[50,7.06]],'',3],
    ['out','ramp','A3',1,[[50,7.01],[50.006,7.01]],'AS 1 · Abfahrt',4],
    ['in','ramp','A3',1,[[50.006,7.02],[50,7.02]],'AS 2 · Auffahrt',5]
  ]});
  assert.equal(sim.routingDelayToNextExit('a',sim.edgeActivity('a').lengthM/2),0,
    'a free downstream entrance at a Way boundary must not appear to be infinitely far away');
});
