import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

async function engine(real=false){
  const window={};
  for(const file of ["traffic-reference",...(real?["legacy-geometry"]:[]),"offline-traffic"])
    runInNewContext(await readFile(`web/${file}.js`,"utf8"),{window,Date,Intl,console});
  return window;
}
function close(sim,id,edgeId){
  return sim.setEvent({id,edgeId,offsetM:100,kind:"closure",lengthM:200,
    closedLanes:[0,1,2],speedKmh:0,shoulder:"normal",hasShoulder:false});
}

test("Dernbach–Montabaur full closure in both directions offers distinct A61 alternatives",async()=>{
  const w=await engine(true),s=w.createLegacyTrafficScenario(w.STAU_LEGACY_GEOMETRY);
  const south=close(s,"south","A3-232272183"),north=close(s,"north","A3-35484178");
  assert.match(south.closureFrom,/Dernbach/);assert.match(south.closureTo,/Montabaur/);
  assert.match(north.closureFrom,/Montabaur/);assert.match(north.closureTo,/Dernbach/);
  assert.equal(s.wideDetourRoutes("south")[0]?.id,"a61-sued");
  assert.equal(s.wideDetourRoutes("north")[0]?.id,"a61-nord");
  assert.notEqual(s.wideDetourRoutes("south")[0].targetEdgeId,s.wideDetourRoutes("north")[0].targetEdgeId);
  assert.equal(s.wideDiversionShare(44.99),0);
  assert.ok(s.wideDiversionShare(45)>0);
  assert.ok(s.wideDiversionShare(60)>0);
  assert.equal(s.wideDiversionShare(120),s.diversionShare(120));
  assert.equal(s.wideDiversionShare(285),1);
  assert.ok(s.wideDiversionShare(360)>s.wideDiversionShare(240));
  assert.equal(s.wideDiversionShare(600),1);
});

test("24-hour closure: covered exits keep draining and a wide detour conserves vehicles",async()=>{
  const w=await engine(),s=w.createLegacyTrafficScenario({roads:[
    ["approach","mainline","A3",3,[[50,7],[50,7.80],[50,7.825],[50,7.85],[50,7.875],[50,7.90]],"",1],
    ["closed","mainline","A3",3,[[50,7.90],[50,7.92]],"",2],
    ["after","mainline","A3",3,[[50,7.92],[50,7.93],[50,7.96]],"",3],
    ["early","ramp","A3",1,[[50,7.825],[50.006,7.825]],"AS 1 · Abfahrt",4],
    ["middle","ramp","A3",1,[[50,7.85],[50.006,7.85]],"AS 2 · Abfahrt",5],
    ["last","ramp","A3",1,[[50,7.875],[50.006,7.875]],"AS 3 · Abfahrt",6],
    ["return","ramp","A3",1,[[50.006,7.93],[50,7.93]],"AS 4 · Auffahrt",7]
  ],wideCorridors:[{id:"wide",ref:"A3",label:"Alternative motorway",reentryId:"return",
    targetId:"after",via:[[50.1,7.3]],capacityVph:1800}]});
  s.setSimulationStart(Date.parse("2026-11-13T15:00:00Z"));
  s.setDemandPercent(180);s.warmStart();
  close(s,"full","closed");
  assert.equal(s.wideDetourRoutes("full")[0]?.id,"wide");
  let drainingMinutes=0,maxDelay=0;
  for(let i=0;i<1440;i++){
    const offset=s.edgeActivity("approach").lengthM* .825/.90;
    // The published decision belongs to the previous sampled state.
    const previousLeg=s.localRoutingDecisionDelay("approach",offset);
    s.advance(12);
    maxDelay=Math.max(maxDelay,s.routingDelayAhead("approach",0,Infinity));
    const leg=s.localRoutingDecisionDelay("approach",offset);
    if(previousLeg<45&&leg<45)assert.equal(s.edgeActivity("early").diversionDemandFraction,0);
    if(s.edgeActivity("last").departedVph>100)drainingMinutes++;
  }
  assert.ok(drainingMinutes>0,"the last lawful exit actually drains while the wide detour stays active");
  assert.ok(maxDelay>480,"extreme scenario actually reaches a projected delay of over eight hours: "+maxDelay);
  const a=s.wideDetourAccounting()[0];
  assert.ok(a.assigned>1000&&a.returned>100,"actual diversion and return, not just a route label");
  assert.ok(Math.abs(a.assigned-a.returned-a.outside)<1e-6);
  assert.ok(s.edgeActivity("closed").enteredVph<1);
  assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
});

test("A3 Lohmar closure has genuine A59 motorway bypasses in both directions",async()=>{
  const w=await engine(true),s=w.createLegacyTrafficScenario(w.STAU_LEGACY_GEOMETRY);
  s.setSimulationStart(Date.parse("2026-11-26T05:00:00Z"));s.warmStart();
  close(s,"north","A3-1037505867");close(s,"south","A3-288093690");
  for(let i=0;i<12;i++)s.step(5,i===11);
  assert.ok(s.validatedMotorwayBypasses("north").some(x=>x.motorways.join(",")==="A560,A59,A3"));
  assert.ok(s.validatedMotorwayBypasses("south").some(x=>x.motorways.join(",")==="A59,A560,A3"));
  assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
});

test("A five-hour remote delay cannot consume a free motorway origin",async()=>{
  const w=await engine(),s=w.createLegacyTrafficScenario({roads:[
    ["origin","mainline","A3",3,[[50,7],[50,7.04],[50,7.1]],"",21],
    ["approach","mainline","A3",3,[[50,7.1],[50,8.80],[50,8.825],[50,8.85],[50,8.875],[50,8.90]],"",1],
    ["closed","mainline","A3",3,[[50,8.90],[50,8.92]],"",2],
    ["after","mainline","A3",3,[[50,8.92],[50,8.93],[50,8.96]],"",3],
    ["near","ramp","A3",1,[[50,7.04],[50.006,7.04]],"AS 0 · Abfahrt",9],
    ["early","ramp","A3",1,[[50,8.825],[50.006,8.825]],"AS 1 · Abfahrt",4],
    ["middle","ramp","A3",1,[[50,8.85],[50.006,8.85]],"AS 2 · Abfahrt",5],
    ["last","ramp","A3",1,[[50,8.875],[50.006,8.875]],"AS 3 · Abfahrt",6],
    ["return","ramp","A3",1,[[50.006,8.93],[50,8.93]],"AS 4 · Auffahrt",7]
  ],wideCorridors:[{id:"wide",ref:"A3",label:"Alternative motorway",reentryId:"return",
    targetId:"after",via:[[50.1,8.1]],capacityVph:1800}]});
  s.setSimulationStart(Date.parse("2026-11-13T15:00:00Z"));
  s.setDemandPercent(65);s.warmStart();
  s.setEvent({id:"full",edgeId:"closed",kind:"accident",offsetM:400,lengthM:200,closedLanes:[0,1,2],speedKmh:0});
  assert.equal(s.wideDetourRoutes("full")[0]?.id,"wide");
  let remote=false,spillback=false;
  for(let i=0;i<120;i++){
    s.advance(12);
    const total=s.routingDelayAhead("origin",0,Infinity);
    const local=s.localRoutingDecisionDelay("origin",0);
    const source=s.edgeActivity("origin");
    if(total>=300&&local<45){
      remote=true;
      assert.equal(source.localSourceDetourFraction,0);
      assert.ok(source.enteredVph>1500);
    }
    if(total>=300&&local>=45&&local<120&&source.localSourceDetourFraction>0){
      assert.ok(source.localSourceDetourFraction<.5);
      spillback=true;
    }
  }
  assert.ok(remote&&spillback,"test both a free approach and actual spillback");
  assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
});
