import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const source=await readFile("web/offline-traffic.js","utf8");
test("mandatory escape's residual flow debits ordinary turn commitments without deleting physical stock",()=>{
  const a=source.indexOf("  function debitTurnWaiting(");
  const b=source.indexOf("  // Only the extra voluntary",a);
  assert.ok(a>=0&&b>a);
  const {debitTurnWaiting,debitFlexibleTurn}=runInNewContext(source.slice(a,b)+"\n({debitTurnWaiting,debitFlexibleTurn})");
  const edge={stock:[10],turnStock:[new Map([[1,4],[2,6]])],
    voluntaryWaiting:[new Map([[2,{amount:3,through:1}]])]};
  debitTurnWaiting(edge,0,1,3);
  debitFlexibleTurn(edge,0,1,4,3,0);
  assert.ok(Math.abs([...edge.turnStock[0].values()].reduce((a,b)=>a+b,0)-3)<1e-9);
  assert.equal(edge.voluntaryWaiting[0].get(2).amount,1.5);
  assert.equal(edge.stock[0],10,"physical inventory is updated independently by CTM delta");
  const mixed={stock:[10],turnStock:[new Map([[1,2],[2,3]])],voluntaryWaiting:[null]};
  debitFlexibleTurn(mixed,0,1,4,0,0);
  assert.equal([...mixed.turnStock[0].values()].reduce((a,b)=>a+b,0),5);
  debitFlexibleTurn(mixed,0,1,4,4,0);
  assert.equal([...mixed.turnStock[0].values()].reduce((a,b)=>a+b,0),2);
});

test("A3 Lohmar/Bonn-Siegburg combined closures preserve turn inventory",async()=>{
  const window={};
  for(const file of ["legacy-geometry","event-schedule","traffic-reference","offline-traffic"])
    runInNewContext(await readFile("web/"+file+".js","utf8"),{window,Date,Intl,console});
  const rows=window.STAU_LEGACY_GEOMETRY.roads,sim=window.createLegacyTrafficScenario(window.STAU_LEGACY_GEOMETRY);
  sim.setSimulationStart(Date.parse("2026-11-30T06:00:00+01:00"));
  sim.setDemandPercent(150);
  sim.warmStart();
  const ids=["A3-37570673","A3-546688024","A3-547624606","A3-1036896865","A3-28519406","A3-266009538"];
  for(const [i,id] of ids.entries()){
    const r=rows.find(r=>r[0]===id);
    assert.ok(r,id);
    sim.setEvent({id:"turn-regression-"+i,edgeId:id,kind:"closure",offsetM:0,lengthM:1,closedLanes:Array.from({length:r[3]},(_,i)=>i),speedKmh:0});
  }
  for(let i=0;i<24;i++){
    sim.step(5,i%12===11);
    assert.ok(Math.abs(sim.totals().conservationResidual)<1e-6);
    const a=sim.edgeActivity("A3-114714623");
    assert.ok(a.turnCommitments.reduce((n,r)=>n+r.vehicles,0)<=a.vehicles+1e-6);
  }
  assert.equal(sim.totals().simSeconds,120);
});