import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Standardkarte verbindet die neuen Außenäste in beiden Richtungen',()=>{
  const w={};
  for(const file of ['data/bast-profiles','traffic-reference','legacy-geometry','offline-traffic'])
    new Function('window',readFileSync('web/'+file+'.js','utf8'))(w);
  const data=w.STAU_LEGACY_GEOMETRY,s=w.createLegacyTrafficScenario(data);
  const routes=[
    ['A1-346365339','A1-10261295','A1'],
    ['A1-27826361','A1-31661429','A1'],
    ['A3-1262110156','A3-323878105','A3'],
    ['A3-323878113','A3-1262110153','A3'],
    ['A1-346365339','A553-36770355','A1,A553'],
    ['A553-48181057','A1-31661429','A553,A1'],
    ['A61-1033002421','A61-55751508','A61'],
    ['A61-30169400','A61-1033002416','A61'],
    ['A66-26517239','A66-25119823','A66'],
    ['A66-171856014','A66-26517242','A66'],
    ['A66-26517239','A3-1262110153','A66,A3'],
    ['A3-1262110156','A66-26517242','A3,A66'],
    ['A3-1262110156','A4-28577893','A3,A4'],
    ['A4-25623985','A3-1262110153','A4,A3'],
    ['A3-1262110156','A542-327576810','A3,A542'],
    ['A542-327576807','A3-323878105','A542,A3'],
    ['A3-1262110156','A661-42937217','A3,A661'],
    ['A661-43893037','A3-1262110153','A661,A3'],
    ['A66-3995698','A5-4492208','A66,A5'],
    ['A66-23658583','A5-4492208','A66,A648,A5'],
    ['A5-1412370655','A66-23658569','A5,A648,A66']
  ];
  for(const [a,b,refs] of routes){
    const path=s.directedPathInfo(a,b);
    assert.equal(path?.motorways.join(','),refs,a+' → '+b);
    if(refs.includes('A553'))assert.ok(path.minutes<30,'direkte Überleitung Bliesheim');
  }
  for(const name of ['Wermelskirchen','Blankenheim','AD Langenfeld','AK Offenbacher Kreuz',
    'Brühl-Nord','Rheinböllen','Overath','Wiesbaden-Erbenheim','AK Nordwestkreuz Frankfurt']){
    assert.ok(data.junctions.some(j=>j[2]===name),name);
    assert.ok(data.roads.some(r=>r[1]==='ramp'&&r[5].includes(name)&&s.reachable(r[0])),name);
  }
  const merheim=data.roads.find(r=>r[6]===132624458);
  assert.equal(merheim[2],'A4');
  assert.match(merheim[5],/Köln-Merheim/);
  assert.ok(s.reachable(merheim[0]));
  for(const id of ['A3-194765093','A3-332121766','A61-824372859','A1-315791980','A553-235108899']){
    assert.equal(s.edgeActivity(id).source,false,'keine doppelte Einspeisung auf '+id);
  }
});
