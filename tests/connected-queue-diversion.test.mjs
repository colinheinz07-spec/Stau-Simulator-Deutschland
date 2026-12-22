import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
test("a through queue crossing a later exit keeps both exit decisions active",()=>{
  const window={};
  for(const path of ["web/traffic-reference.js","web/offline-traffic.js"])
    runInNewContext(readFileSync(path,"utf8"),{window});
  const s=window.createLegacyTrafficScenario({roads:[
    ["a","mainline","A3",3,[[50,7],[50,7.02]],"",1],
    ["b","mainline","A3",3,[[50,7.02],[50,7.04]],"",2],
    ["c","mainline","A3",3,[[50,7.04],[50,7.10]],"",3],
    ["out","ramp","A3",1,[[50,7.02],[50.005,7.02]],"AS 1 · Abfahrt",4],
    ["out2","ramp","A3",1,[[50,7.04],[50.005,7.04]],"AS 2 · Abfahrt",5]
  ]});
  s.setSimulationStart(Date.parse("2026-11-13T14:00:00Z"));
  s.setDemandPercent(150);s.warmStart();
  s.setEvent({id:"x",kind:"accident",edgeId:"c",offsetM:3000,lengthM:100,closedLanes:[0,1,2],speedKmh:0,shoulder:"normal",hasShoulder:false});
  for(let i=0;i<30;i++)s.advance(12);
  const offset=s.edgeActivity("a").lengthM;
  const connected=s.physicalApproachDelay("a",offset);
  assert.ok(connected>45);
  assert.ok(Math.abs(s.localRoutingDecisionDelay("a",offset)-connected)<.1,
    "overlapping local and connected losses are counted once");
  assert.ok(s.routingDelayToNextExit("a",s.edgeActivity("a").lengthM-.1)<45);
  assert.ok(s.edgeActivity("out").diversionDemandFraction>0);
  assert.ok(s.edgeActivity("out").departedVph>300);
  assert.ok(s.edgeActivity("out2").diversionDemandFraction>0);
  assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
});

test('the same downstream queue still counts after its tail retreats, until live delay falls below 45 minutes',()=>{
  const window={};
  for(const path of ["web/traffic-reference.js","web/offline-traffic.js"])
    new Function("window",readFileSync(path,"utf8"))(window);
  const s=window.createLegacyTrafficScenario({roads:[
    ['a','mainline','A3',3,[[50,7],[50,7.035]],'',1],
    ['b','mainline','A3',3,[[50,7.035],[50,7.08]],'',2],
    ['c','mainline','A3',3,[[50,7.08],[50,7.235]],'',3],
    ['d','mainline','A3',3,[[50,7.235],[50,7.265]],'',4],
    ['early','ramp','A3',1,[[50,7.035],[50.005,7.035]],'AS 1 · Abfahrt',5],
    ['late','ramp','A3',1,[[50,7.08],[50.005,7.08]],'AS 2 · Abfahrt',6]
  ]});
  s.setSimulationStart(Date.parse('2026-11-13T14:00:00Z'));
  s.setDemandPercent(65);s.warmStart();
  s.setEvent({id:'i',kind:'roadworks',edgeId:'c',offsetM:5500,lengthM:100,
    closedLanes:[0,1],speedKmh:60,shoulder:'normal',hasShoulder:false});
  const at=s.edgeActivity("a").lengthM;
  let distant=0,joined=false,retreat=0,recovered=0;
  for(let minute=1;minute<=120;minute++){
    if(minute===65)s.setDemandPercent(8);
    s.advance(12);
    const exit=s.edgeActivity("early"),ahead=s.routingDelayAhead("a",at);
    // Inspect the actual ramp, without sampling the decision function to
    // maintain its history. The restriction stays active for the whole run.
    if(!joined&&s.physicalApproachDelay("a",at)>60)joined=true;
    if(!joined&&ahead>50){
      assert.equal(exit.diversionDemandFraction,0);distant++;
    }
    if(joined&&ahead>48&&s.jamSummaries().some(g=>g.startEdgeId==='c'&&g.startOffsetM>900)){
      assert.ok(exit.diversionDemandFraction>.19&&exit.enteredVph>90,'retreat at '+minute);
      retreat++;
    }
    if(joined&&ahead<43){
      assert.equal(exit.diversionDemandFraction,0);recovered++;
    }
    assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
  }
  assert.ok(distant>=5&&retreat>=5&&recovered>=5,'all three phases must be exercised');
});
