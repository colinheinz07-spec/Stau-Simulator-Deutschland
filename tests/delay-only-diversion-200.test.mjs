import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
function scenario(ref){
  const w={};
  for(const file of ["traffic-reference","offline-traffic"])
    new Function("window",readFileSync("web/"+file+".js","utf8"))(w);
  const s=w.createLegacyTrafficScenario({roads:[
    ["a","mainline",ref,3,[[50,7],[50,7.06]],"",1],
    ["b","mainline",ref,3,[[50,7.06],[50,7.12]],"",2],
    ["c","mainline",ref,3,[[50,7.12],[50,7.18]],"",3],
    ["out","ramp",ref,1,[[50,7.06],[50.005,7.06]],"AS 1 · Abfahrt",4],
    ["out2","ramp",ref,1,[[50,7.12],[50.005,7.12]],"AS 2 · Abfahrt",5]
  ]});
  s.setSimulationStart(Date.parse("2026-11-13T14:00:00Z"));
  s.setDemandPercent(200);s.warmStart();
  return s;
}
test("one delay-only willingness curve for local and motorway alternatives",()=>{
  const s=scenario("A3");
  for(const [delay,share] of [[0,0],[44.99,0],[45,.2],[60,.25],[105,.4],[180,.65],[240,.85],[285,1],[1260,1]]){
    assert.ok(Math.abs(s.diversionShare(delay)-share)<1e-9);
    assert.equal(s.wideDiversionShare(delay),s.diversionShare(delay));
  }
});
test("200 percent demand: downstream exit starts first and spillback activates the preceding exit",()=>{
  const s=scenario("A3");
  s.setEvent({id:"x",kind:"accident",edgeId:"c",offsetM:3000,lengthM:100,
    closedLanes:[0,1,2],speedKmh:0,shoulder:"normal",hasShoulder:false});
  let firstLast=-1,firstEarly=-1,earlyFlow=0,lastFlow=0;
  for(let i=0;i<45;i++){
    s.advance(12);
    const early=s.edgeActivity("out"),last=s.edgeActivity("out2");
    const leg=s.localRoutingDecisionDelay("a",s.edgeActivity("a").lengthM);
    if(leg<45)assert.equal(early.diversionDemandFraction,0);
    if(firstLast<0&&last.diversionDemandFraction>0)firstLast=i;
    if(firstEarly<0&&early.diversionDemandFraction>0)firstEarly=i;
    if(early.diversionDemandFraction>0)earlyFlow=Math.max(earlyFlow,early.departedVph);
    if(last.diversionDemandFraction>0)lastFlow=Math.max(lastFlow,last.departedVph);
    assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
  }
  assert.ok(firstLast>=0&&firstEarly>firstLast,"later exit must activate first");
  assert.ok(s.edgeActivity("out").diversionDemandFraction>0);
  assert.ok(s.edgeActivity("out2").diversionDemandFraction>0);
  assert.ok(earlyFlow>0);
  assert.ok(lastFlow>0);
});

test("unchanged willingness cannot repeatedly select the same waiting cohort",()=>{
  const s=scenario("A3");
  assert.equal(s.additionalDiversionShare(.25,.25),0);
  assert.equal(s.additionalDiversionShare(.25,.20),0);
  const extra=s.additionalDiversionShare(.25,.30);
  assert.ok(Math.abs(.25+.75*extra-.30)<1e-9);
  assert.equal(s.additionalDiversionShare(.25,1),1);
});
test("after reopening both exit decisions recover and vehicles remain conserved",()=>{
  const s=scenario("A3");
  s.setEvent({id:"x",kind:"accident",edgeId:"c",offsetM:3000,lengthM:100,
    closedLanes:[0,1,2],speedKmh:0,shoulder:"normal",hasShoulder:false});
  for(let i=0;i<45;i++)s.advance(12);
  assert.ok(s.edgeActivity("out").diversionDemandFraction>0);
  assert.ok(s.edgeActivity("out2").diversionDemandFraction>0);
  s.removeEvent("x");s.setDemandPercent(25);
  for(let i=0;i<120;i++){
    s.advance(12);
    assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
  }
  assert.equal(s.edgeActivity("out").diversionDemandFraction,0);
  assert.equal(s.edgeActivity("out2").diversionDemandFraction,0);
  assert.equal(s.jamSummaries().length,0);
});
test("real Heumar to Königsforst closure recognizes A59 and A560 in the Frankfurt direction",()=>{
  const w={};
  for(const file of ["traffic-reference","legacy-geometry","offline-traffic"])
    new Function("window",readFileSync("web/"+file+".js","utf8"))(w);
  const s=w.createLegacyTrafficScenario(w.STAU_LEGACY_GEOMETRY);
  s.setSimulationStart(Date.parse("2026-11-28T14:00:00Z"));s.setDemandPercent(200);s.warmStart();
  const e=s.setEvent({id:"heumar",edgeId:"A3-318531283",offsetM:150,kind:"closure",lengthM:100,
    closedLanes:[0,1,2],speedKmh:0,shoulder:"normal",hasShoulder:false});
  assert.ok(e.closureFrom.includes("Heumar")&&e.closureTo.includes("Königsforst"));
  for(let i=0;i<12;i++)s.step(5,i===11);
  assert.ok(s.validatedMotorwayBypasses("heumar").some(x=>x.motorways.join(",")==="A59,A560,A3"));
  assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
});

test("screened vehicle stock follows through traffic and is released after recovery",()=>{
  const s=scenario("A3");
  assert.equal(s.remainingDiversionShare(75,[[.25,75]],.25),0);
  assert.ok(Math.abs(s.remainingDiversionShare(75,[[.25,75]],.30)-5/75)<1e-9);
  assert.equal(s.remainingDiversionShare(100,[[.25,50]],.25),.125);
  assert.equal(s.remainingDiversionShare(75,[[.25,75]],1),1);
  s.setEvent({id:"x",kind:"accident",edgeId:"c",offsetM:3000,lengthM:100,
    closedLanes:[0,1,2],speedKmh:0,shoulder:"normal",hasShoulder:false});
  let recorded=0;
  for(let i=0;i<40;i++){
    s.advance(12);
    for(const id of ["a","b","c"]){
      const a=s.edgeActivity(id);
      assert.ok(a.screenedVehicles<=a.vehicles+1e-6);
      recorded=Math.max(recorded,a.screenedVehicles);
    }
    assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
  }
  assert.ok(recorded>0);
  s.removeEvent("x");s.setDemandPercent(25);
  for(let i=0;i<120;i++)s.advance(12);
  for(const id of ["a","b","c"])assert.equal(s.edgeActivity(id).screenedVehicles,0);
  assert.equal(s.jamSummaries().length,0);
  assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
});
