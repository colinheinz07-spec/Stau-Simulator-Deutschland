import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('A1 Eifel und Frankfurter Kreuz – freie Abflüsse bei normaler Nachfrage',()=>{
  const w={};
  for(const name of ['data/bast-profiles','traffic-reference','legacy-geometry','offline-traffic'])
    new Function('window',readFileSync('web/'+name+'.js','utf8'))(w);
  const data=w.STAU_LEGACY_GEOMETRY;
  const roads=data.roads.filter(r=>{
    const [lat,lon]=r[4][0];
    return r[2]==='A1'&&lat<50.77||
      lon>8.51&&lon<8.75&&lat<50.12&&lat>49.98&&['A3','A5'].includes(r[2]);
  });
  const s=w.createLegacyTrafficScenario({...data,roads});
  s.setSimulationStart(Date.parse('2026-12-29T14:57:00+01:00'));
  s.warmStart();
  for(let minute=1;minute<=75;minute++){
    s.advance(12);
    if(minute%15)continue;
    assert.ok(Math.abs(s.totals().conservationResidual)<1e-6);
    for(const id of ['A1-296687354','A3-3993621','OSM-link-23286294','OSM-link-4488572']){
      const a=s.edgeActivity(id);
      assert.ok(a.sectionVph>100&&a.sectionSpeedKmh>45,id+' Minute '+minute);
    }
  }
  const a=s.edgeActivity('A1-61235313');
  assert.equal(s.edgeActivity('A1-296687354').reference.directional,11651);
  assert.ok(Math.abs(a.sectionVph/a.reference.hourlyVph-1)<.25);
  assert.ok(s.edgeActivity('A3-3993621').sectionVph>4000);
});
