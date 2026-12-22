import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

async function scenario(closures){
  const window={};
  for(const file of ['traffic-reference','legacy-geometry','offline-traffic'])
    new Function('window',await readFile(`web/${file}.js`,'utf8'))(window);
  const s=window.createLegacyTrafficScenario(window.STAU_LEGACY_GEOMETRY);
  s.setSimulationStart(Date.parse('2026-11-22T14:45:00Z'));
  for(const [id,edgeId,offsetM,lanes] of closures)
    s.setEvent({id,edgeId,offsetM,kind:'closure',lengthM:200,closedLanes:Array.from({length:lanes},(_,i)=>i),speedKmh:0,shoulder:'normal',hasShoulder:false});
  s.warmStart();
  return s;
}

test('Sunday near Cologne: four closures must not divert at earlier open motorway exits',async()=>{
  const s=await scenario([
    ['heumar','A3-132624375',3,4],['south','A3-232272183',100,3],
    ['north','A3-35484178',100,3],['diez','A3-326086102',10,3]
  ]);
  const exits=['extra-heumar-132622476','extra-heumar-132622449'];
  const sources=['extra-heumar-132622453','extra-heumar-132622452'];
  assert.equal(s.movementBlocked('extra-a59-koeln','extra-a559-gremberg'),false,'Porz escape remains legal');
  for(let i=0;i<15;i++){
    s.advance(12);
    for(const id of exits)assert.equal(s.edgeActivity(id).diversionDemandFraction,0,'no early forced departure at Flughafen');
    for(const id of sources)assert.equal(s.edgeActivity(id).localSourceDetourFraction,0,'ordinary local entry is still legal');
    assert.ok(s.jamSummaries().every(g=>!['A4','A59'].includes(s.queueRoadInfo(g).ref)||g.lengthM<350||g.delayMin<1),
      'open A4/A59 routes must not acquire a phantom queue from remote closure plans');
    assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
  }
  assert.ok(s.edgeActivity('extra-a559-gremberg',50).sectionVph>100,'actual traffic continues via the later open motorway arm');
  assert.ok(s.closureBands('extra-a59-koeln').length,'the genuine blocked suffix remains closed');
});

test('simultaneous Heumar north/south closures preserve normal Poll and Flughafen departures until the real alternative is reached',async()=>{
  const s=await scenario([
    ['heumar-north','A3-132614491',20,3],['heumar-south','A3-318531283',150,3],
    ['dernbach-south','A3-232272183',100,3],['dernbach-north','A3-35484178',100,3]
  ]);
  const poll='extra-koelnsued-link-132610092',airport='extra-heumar-132622476';
  const gate=Math.min(...s.closureBands('extra-a4-olpe').map(b=>b.fromM));
  assert.ok(Math.abs(gate-15626.576)<1,'real closure begins at Gremberg, not Poll');
  for(let i=0;i<15;i++){
    s.advance(12);
    assert.equal(s.edgeActivity(poll).diversionDemandFraction,0,'ordinary local Poll traffic only, never a compulsory early exit');
    assert.equal(s.edgeActivity(airport).diversionDemandFraction,0,'ordinary local Flughafen traffic only');
    assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
  }
  assert.ok(s.edgeActivity('extra-a4-olpe',gate-120).sectionVph>100,'actual vehicles reach the true last legal motorway fork');
  assert.equal(s.edgeActivity('extra-a4-olpe',gate+250).sectionVph,0,'no traffic crosses the closed mainline gate');
});

test('real A3 accident: Diez drains a connected queue and ignores a separate downstream delay',async()=>{
  const s=await scenario([]);
  s.setSimulationStart(Date.parse('2026-11-13T13:00:00Z'));s.setDemandPercent(140);s.warmStart();
  s.setEvent({id:'incident',edgeId:'A3-35484178',offsetM:100,kind:'accident',lengthM:200,
    closedLanes:[0,1],speedKmh:50,shoulder:'normal',hasShoulder:false});
  const fork='A3-326086101',exit='extra-heumar-1382318961',at=s.edgeActivity(fork).lengthM;
  assert.ok(s.detourDestinations('incident').some(name=>name.includes('Ransbach-Baumbach')));
  let observed=0,clear=0,previous=0;
  for(let i=0;i<60;i++){
    s.advance(12);
    const a=s.edgeActivity(exit),delay=s.localRoutingDecisionDelay(fork,at);
    if(delay<45){
      assert.equal(a.diversionDemandFraction,0);
      if(s.routingDelayAhead(fork,at)>45)clear++;
    }
    if(previous>50&&delay>50&&s.routingDelayToNextExit(fork,at)<30){
      observed++;
      assert.ok(a.diversionDemandFraction>0,"Diez must stay active during spillback");
      assert.ok(a.enteredVph>300&&a.departedVph>250,"vehicles actually use the exit ramp");
    }
    previous=delay;
    assert.equal(s.edgeActivity('extra-heumar-1382318661').diversionDemandFraction,0,'opposite carriageway is not affected');
    assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
  }
  assert.ok(observed>=3,'a short leg within the longer queue');
  assert.ok(clear>0,'a separate distant queue must also be exercised');
});

async function a3Corridor(){
  const window={};
  for(const name of ['traffic-reference','legacy-geometry','offline-traffic'])
    new Function('window',await readFile('web/'+name+'.js','utf8'))(window);
  const data=window.STAU_LEGACY_GEOMETRY;
  // Real OSM corridor including AS 40, 41 and the Limburg exits. Keep
  // both directions, on-ramps, local capacities and the actual gate.
  data.roads=data.roads.filter(r=>r[2]==='A3'&&r[4][0][0]>50.1&&r[4][0][0]<50.62&&r[4][0][1]>7.45);
  return window.createLegacyTrafficScenario(data);
}

test('A3 roadworks: a free first leg does not switch Diez off while the downstream queue still reaches Montabaur',async()=>{
  const s=await a3Corridor();
  s.setSimulationStart(Date.parse('2026-12-23T17:40:00+01:00'));
  s.setDemandPercent(120);s.warmStart();
  s.setEvent({id:'works',edgeId:'A3-35484178',offsetM:100,lengthM:200,kind:'roadworks',
    closedLanes:[0,1],speedKmh:60,shoulder:'normal',hasShoulder:false});
  const fork='A3-326086101',at=s.edgeActivity(fork).lengthM;
  const exit='extra-heumar-1382318961';
  let joined=false,clearLeg=0;
  for(let minute=1;minute<=110;minute++){
    s.advance(12);
    const diez=s.edgeActivity(exit);
    if(s.physicalApproachDelay(fork,at)>60&&diez.diversionDemandFraction>0)joined=true;
    if(joined&&s.routingDelayToNextExit(fork,at)===0&&s.routingDelayAhead(fork,at)>70){
      clearLeg++;
      assert.ok(s.localRoutingDecisionDelay(fork,at)>70,'still waiting beyond Montabaur at '+minute);
      assert.ok(diez.diversionDemandFraction>.25&&diez.enteredVph>450&&diez.departedVph>450,
        'no interrupted diversion during a discharge wave at '+minute);
    }
    assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
  }
  assert.ok(clearLeg>5,'exercise several minutes of free flow between the exits');
  s.removeEvent('works');
  s.advance(24);
  assert.ok(s.routingDelayAhead(fork,at)<45);
  assert.equal(s.edgeActivity(exit).diversionDemandFraction,0);
  assert.ok(s.edgeActivity('A3-224110315').sectionSpeedKmh>25,'queue head moving after reopening');
  assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
});

test('A3 northbound closure after Montabaur: Diez keeps serving as queues join and the preceding exit activates',async()=>{
  const s=await a3Corridor();
  s.setSimulationStart(Date.parse('2026-12-24T05:30:00+01:00'));
  s.setDemandPercent(180);s.warmStart();
  const gate=s.setEvent({id:'sperre',edgeId:'A3-35484178',offsetM:100,lengthM:200,kind:'closure',
    closedLanes:[0,1,2],speedKmh:0,shoulder:'normal',hasShoulder:false});
  assert.match(gate.closureFrom,/Montabaur/);assert.match(gate.closureTo,/Dernbach/);
  const fork='A3-326086101',at=s.edgeActivity(fork).lengthM;
  let firstDiez,firstLimburg,persistent=0;
  for(let minute=1;minute<=150;minute++){
    s.advance(12);
    const diez=s.edgeActivity('extra-heumar-1382318961');
    const limburg=s.edgeActivity('extra-heumar-4007900');
    const delay=s.localRoutingDecisionDelay(fork,at);
    if(diez.diversionDemandFraction>0)firstDiez??=minute;
    if(limburg.diversionDemandFraction>0)firstLimburg??=minute;
    if(firstLimburg&&delay>60){
      assert.ok(diez.diversionDemandFraction>0&&diez.enteredVph>250&&diez.departedVph>300,
        'flow at AS 41, minute '+minute+' with '+delay+' minutes remaining');
      persistent++;
    }
    assert.equal(s.edgeActivity('extra-heumar-5201206').diversionDemandFraction,1);
    assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
  }
  assert.ok(firstDiez>0&&firstLimburg>firstDiez&&persistent>=25);
});
