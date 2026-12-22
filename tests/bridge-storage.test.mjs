import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const window={};
for(const file of ['traffic-reference','offline-traffic'])
  new Function('window',readFileSync('web/'+file+'.js','utf8'))(window);

function run(closed,fragments){
  const road=(id,x,y)=>[id,'mainline','A3',3,[[50+x/111195,7],[50+y/111195,7]],'',10+x];
  const roads=[road('up',0,3000),
    ...Array.from({length:fragments},(_,i)=>road('bridge'+i,3000+5*i,3005+5*i)),
    road('down',3000+fragments*5,5000),road('works',5000,7100)];
  const sim=window.createLegacyTrafficScenario({roads});
  sim.setSimulationStart(Date.parse('2026-11-13T13:00:00Z'));
  sim.setDemandPercent(150);sim.warmStart();sim.advance(120);
  const storage=roads.reduce((sum,[id])=>sum+sim.edgeActivity(id).storageVehicles,0);
  assert.equal(sim.jamSummaries().length,0);
  assert.ok(sim.edgeActivity('down',100).sectionVph>5000);
  sim.setEvent({id:'i',kind:'roadworks',edgeId:'works',offsetM:100,lengthM:150,
    closedLanes:Array.from({length:closed},(_,i)=>i),speedKmh:closed===3?0:60,
    shoulder:'normal',hasShoulder:false});
  let arrival,release,head;
  const speeds=[];
  for(let t=0;t<45*12;t++){
    sim.step(5,t%6===5);
    if(arrival===undefined&&sim.edgeActivity('up',2900).sectionSpeedKmh<25)arrival=t*5;
    if(t>300)speeds.push(sim.edgeActivity('down',1100).sectionSpeedKmh);
  }
  assert.ok(Number.isFinite(arrival));
  if(closed===2){
    const mean=speeds.reduce((a,b)=>a+b)/speeds.length;
    assert.ok(mean>3&&mean<5,String(mean));
    assert.ok(Math.max(...speeds)-Math.min(...speeds)>.5);
    assert.ok(sim.edgeActivity('works').departedVph>1100);
    if(fragments)assert.ok(sim.visualBands('bridge0').some(b=>b.color==='standstill'));
  }
  if(closed===3)assert.ok(Math.max(...speeds)<.1&&sim.edgeActivity('works').departedVph<1);
  sim.removeEvent('i');sim.setDemandPercent(25);
  for(let t=0;t<20*12;t++){
    sim.step(5,t%6===5);
    if(release===undefined&&sim.edgeActivity('up',2900).sectionSpeedKmh>25)release=t*5;
    if(head===undefined&&sim.edgeActivity('down',1850).sectionSpeedKmh>10)head=t*5;
  }
  assert.ok(Number.isFinite(release)&&head<60&&head<release,'the head moves before the tail');
  assert.ok(Math.abs(sim.totals().conservationResidual)<1e-6);
  return {storage,arrival,release,head};
}
for(const closed of [1,2,3]){
  test('same carriageway with five-metre OSM bridge splits, closed lanes '+closed,()=>{
    const reference=run(closed,0);
    for(const n of [1,6]){
      const split=run(closed,n);
      assert.ok(Math.abs(split.storage-reference.storage)<.01,'no additional queue storage');
      for(const field of ['arrival','release']){
        assert.ok(Math.abs(split[field]-reference[field])<=(n===1?10:20),
          JSON.stringify({field,reference,split}));
      }
    }
  });
}
