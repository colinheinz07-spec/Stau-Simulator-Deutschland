import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

async function setup(){
  const window={};
  for(const file of ["traffic-reference","offline-traffic"])runInNewContext(await readFile("web/"+file+".js","utf8"),{window,Date,Intl,console});
  const sim=window.createLegacyTrafficScenario({roads:[
    ["a","mainline","A3",3,[[50,7],[50,7.035]],"",1],
    ["b","mainline","A3",3,[[50,7.035],[50,7.07]],"",2],
    ["c","mainline","A3",3,[[50,7.07],[50,7.14]],"",3],
    ["out","ramp","A3",1,[[50,7.035],[50.005,7.035]],"AS 1 · Abfahrt",4],
    ["out2","ramp","A3",1,[[50,7.07],[50.005,7.07]],"AS 2 · Abfahrt",5]
  ]});
  sim.setSimulationStart(Date.parse("2026-12-01T08:00:00+01:00"));
  return sim;
}
test("two-hour lane-loss queue retains realistic discharge, finite growth and complete recovery",async()=>{
  const sim=await setup();
  sim.setDemandPercent(150);sim.warmStart();
  sim.setEvent({id:"x",kind:"accident",edgeId:"c",offsetM:3500,lengthM:100,closedLanes:[0,1],speedKmh:40,shoulder:"normal",hasShoulder:false});
  let maxDelay=0,firstDark=null;
  const approaches=[["a","out"],["b","out2"]];
  for(let i=0;i<120;i++){
    sim.advance(12);
    assert.ok(Math.abs(sim.totals().conservationResidual)<1e-6);
    maxDelay=Math.max(maxDelay,...sim.jamSummaries().map(g=>g.routingDelayMin));
    // The local exit hierarchy is intentionally more restrictive than the
    // old whole-queue willingness. Do not send vehicles off at a short leg
    // merely to keep the total delay below an arbitrary 75-minute ceiling.
    for(const [road,exit] of approaches){
      const leg=sim.localRoutingDecisionDelay(road,sim.edgeActivity(road).lengthM);
      assert.ok(sim.edgeActivity(exit).diversionDemandFraction<=sim.diversionShare(leg)+.005);
    }
    const dark=["a","b","c"].reduce((n,id)=>n+sim.visualBands(id).filter(b=>b.color==="standstill").reduce((m,b)=>m+b.toM-b.fromM,0),0);
    if(dark>500&&firstDark===null)firstDark=i+1;
  }
  assert.ok(firstDark>=3);
  assert.ok(Number.isFinite(maxDelay)&&maxDelay<120,`finite two-hour moving queue: ${maxDelay} min`);
  assert.ok(sim.edgeActivity("c").departedVph>1150);
  sim.removeEvent("x");sim.setDemandPercent(25);
  for(let i=0;i<120;i++){
    sim.advance(12);
    assert.ok(Math.abs(sim.totals().conservationResidual)<1e-6);
  }
  assert.equal(sim.jamSummaries().length,0);
});
test("physical full-width blockage retains zero discharge and a finite marked delay",async()=>{
  const sim=await setup();
  sim.setDemandPercent(200);sim.warmStart();
  sim.setEvent({id:"x",kind:"accident",edgeId:"c",offsetM:3500,lengthM:100,closedLanes:[0,1,2],speedKmh:0,shoulder:"normal",hasShoulder:false});
  for(let i=0;i<120;i++){
    sim.advance(12);
    assert.ok(Math.abs(sim.totals().conservationResidual)<1e-6);
  }
  assert.ok(sim.edgeActivity("c").departedVph<1);
  const groups=sim.jamSummaries();
  assert.ok(groups.length>0&&groups.every(g=>Number.isFinite(g.delayMin)&&g.delayMin>=0));
  assert.ok(groups.some(g=>g.delayEstimated&&g.delayMin>0));
  for(const g of groups.filter(g=>g.standstill)){
    // Free travel on this corridor is negligible; a fully stopped queue
    // uses approximately 66.7 minutes per kilometre, without real discharge.
    assert.ok(g.delayMin>=g.lengthM*.06/.9-g.lengthM*.06/80-.01);
    assert.ok(g.delayMin<=g.lengthM*.06/.9+.01);
  }
  sim.removeEvent("x");sim.setDemandPercent(25);
  for(let i=0;i<120;i++)sim.advance(12);
  assert.equal(sim.jamSummaries().length,0);
});
test("dark red distinguishes crawling from actual standstill in dashboard",async()=>{
  const window={},document={getElementById:()=>null,addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[]};
  runInNewContext(await readFile("web/mobile-controls.js","utf8"),{window,document});
  const view=(meanKmh,standstill)=>window.StauDashboard.describeJam({meanKmh,standstill,lengthM:1000,delayMin:10});
  assert.equal(view(5,false).severity,"standstill");
  assert.equal(view(5,false).state,"Stau / Kriechverkehr");
  assert.equal(view(0,true).state,"Stillstand");
  assert.equal(view(20,false).severity,"jam");
});
